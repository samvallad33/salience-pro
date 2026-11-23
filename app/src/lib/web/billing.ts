import { withDeadline } from './deadline';
import { verifyProLease } from './pro-lease';

export type BillingConfig = {
  available: boolean;
  activationAvailable?: boolean;
  organization: string | null;
  benefit: string | null;
  checkout: string | null;
  portal: string | null;
  api: string;
  sandbox: boolean;
};

export type WebLicense = {
  key: string;
  checkedAt: number;
  displayKey: string;
  expiresAtMs: number | null;
  leaseToken: string;
};

let config: Promise<BillingConfig> | undefined;

export function billingConfig() {
  return (config ??= withDeadline(
    async signal => {
      const r = await fetch('/api/pro/config', { cache: 'no-store', signal });
      if (!r.ok) throw new Error('Pro could not be loaded. Please try again.');
      return (await r.json()) as BillingConfig;
    },
    3000,
    'Pro could not be reached. Your saved memories stay yours.'
  ).catch(e => {
    config = undefined;
    throw e;
  }));
}

export async function validateLicense(key: string): Promise<WebLicense> {
  key = key.trim();
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
    throw new Error('Copy your Salience Pro license key from your Polar purchase.');
  }
  const c = await billingConfig();
  if (!(c.activationAvailable ?? c.available) || !c.organization || !c.benefit) {
    throw new Error('Pro activation could not be reached right now. Please try again in a moment.');
  }
  // Server-side Polar verification: Cloudflare Edge checks Polar and mints an ECDSA P-256 signed lease.
  const response = await fetch('/api/pro/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key }),
    signal: AbortSignal.timeout(15000),
  });
  const value = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
    displayKey?: string;
    checkedAt?: number;
    expiresAtMs?: number | null;
    leaseToken?: string;
  };
  if (response.status === 400 || response.status === 403 || value.code === 'pro_refused') {
    throw Object.assign(
      new Error(value.error || 'That Pro key is not active. Check the key on your Polar purchase.'),
      { code: 'pro_refused' }
    );
  }
  if (!response.ok || typeof value.leaseToken !== 'string') {
    throw new Error(value.error || 'Polar could not check the key right now. Please try again.');
  }
  // Cryptographically verify the server-minted ECDSA P-256 lease before accepting it.
  const claims = await verifyProLease(value.leaseToken, {
    expectedKey: key,
    expectedOrg: c.organization,
    expectedBen: c.benefit,
  });
  if (!claims) {
    throw Object.assign(new Error('Pro activation proof could not be verified. Please try again.'), {
      code: 'pro_refused',
    });
  }
  return {
    key,
    checkedAt: claims.iat,
    displayKey: claims.dk || `••••${key.slice(-4)}`,
    expiresAtMs: claims.subExp,
    leaseToken: value.leaseToken,
  };
}

export async function openBilling(which: 'checkout' | 'portal') {
  const c = await billingConfig();
  const value = c[which];
  if (!(which === 'checkout' ? c.available : c.activationAvailable ?? c.available) || !value) {
    throw new Error('Polar checkout could not be reached right now. Please try again in a moment.');
  }
  const url = new URL(value);
  const hosts = c.sandbox ? ['sandbox.polar.sh', 'sandbox-api.polar.sh'] : ['polar.sh', 'buy.polar.sh'];
  if (url.protocol !== 'https:' || !hosts.includes(url.hostname) || url.username || url.password || url.port) {
    throw new Error('This Polar page could not be verified.');
  }
  location.assign(url.href);
  return true;
}
