// Server-side Polar license validation & ECDSA P-256 signed Pro lease minting.
// Clients cannot forge or self-sign Pro leases: Polar is queried from Cloudflare Edge
// and leases are signed with PRO_LEASE_PRIVATE_JWK (secret never exposed to browsers).
import { OFFLINE_LEASE_MS, sha256Hex, signProLease } from '../../../src/lib/web/pro-lease';

interface DB {
  prepare(query: string): { bind(...args: unknown[]): { first<T>(): Promise<T | null> } };
}
interface Env {
  LIMITS?: DB;
  POLAR_ORGANIZATION_ID?: string;
  POLAR_BENEFIT_ID?: string;
  POLAR_ENVIRONMENT?: string;
  PRO_LEASE_PRIVATE_JWK?: string;
}
type Context = { request: Request; env: Env };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
  Vary: 'Origin',
  'X-Robots-Tag': 'noindex, nofollow',
};
const err = (message: string, status: number, code?: string) =>
  Response.json({ error: message, ...(code ? { code } : {}) }, { status, headers });

export async function onRequestPost({ request, env }: Context) {
  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite && secFetchSite !== 'same-origin') {
    return err('Please open Stara directly to activate Pro.', 403);
  }
  const origin = request.headers.get('origin');
  const expectedOrigin = new URL(request.url).origin;
  if (!origin || origin !== expectedOrigin) {
    return err('Please open Stara directly to activate Pro.', 403);
  }

  const sandbox = env.POLAR_ENVIRONMENT === 'sandbox';
  const organization = uuid.test(env.POLAR_ORGANIZATION_ID ?? '') ? env.POLAR_ORGANIZATION_ID! : null;
  const benefit = uuid.test(env.POLAR_BENEFIT_ID ?? '') ? env.POLAR_BENEFIT_ID! : null;
  if (!organization || !benefit) {
    return err('Web Pro activation is not available yet. Your Free memories stay yours.', 503);
  }
  if (!env.PRO_LEASE_PRIVATE_JWK) {
    return err('Pro verification is being configured. Please try again shortly.', 503);
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return err('Invalid activation request.', 400);
  }
  if (raw.length > 512) return err('Invalid license key format.', 400);

  let body: { key?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return err('Invalid activation request.', 400);
  }
  const key = typeof body?.key === 'string' ? body.key.trim() : '';
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
    return err('Copy your Salience Pro license key from your Polar purchase.', 400);
  }

  // Rate-limit validation attempts per IP per day to prevent brute-forcing license keys.
  if (env.LIMITS) {
    try {
      const day = new Date().toISOString().slice(0, 10);
      const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
      const ipHash = await sha256Hex(`validate:${day}:${ip}`);
      const slot = await env.LIMITS.prepare(
        'INSERT INTO request_limits (key, count) VALUES (?1, 1) ON CONFLICT(key) DO UPDATE SET count = count + 1 WHERE count < ?2 RETURNING count'
      )
        .bind(`validate:${day}:${ipHash}`, 30)
        .first<{ count: number }>();
      if (!slot) {
        return err('Too many license check attempts today. Please try again later.', 429);
      }
    } catch {
      return err('License verification storage is temporarily unavailable. Please try again shortly.', 503);
    }
  }

  const polarApi = sandbox ? 'https://sandbox-api.polar.sh' : 'https://api.polar.sh';
  let response: Response;
  try {
    response = await fetch(`${polarApi}/v1/customer-portal/license-keys/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, organization_id: organization, benefit_id: benefit }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return err('Polar could not check the key right now. Please try again.', 502);
  }

  if ([400, 404, 422].includes(response.status)) {
    return err('That Pro key is not active. Check the key on your Polar purchase.', 403, 'pro_refused');
  }
  if (!response.ok) {
    return err('Polar could not check the key right now. Please try again.', 502);
  }

  let value: Record<string, unknown>;
  try {
    value = (await response.json()) as Record<string, unknown>;
  } catch {
    return err('Polar returned an unreadable response. Please try again.', 502);
  }

  const now = Date.now();
  const expires = value.expires_at == null ? null : Date.parse(String(value.expires_at));
  if (
    value.status !== 'granted' ||
    value.organization_id !== organization ||
    value.benefit_id !== benefit ||
    (expires !== null && (!Number.isFinite(expires) || expires <= now))
  ) {
    return err('This is not an active Salience Pro key for this product.', 403, 'pro_refused');
  }

  const displayKey = typeof value.display_key === 'string' ? value.display_key : `••••${key.slice(-4)}`;
  const sub = await sha256Hex(key);
  const exp = expires === null ? now + OFFLINE_LEASE_MS : Math.min(now + OFFLINE_LEASE_MS, expires);

  try {
    const leaseToken = await signProLease(
      { v: 1, org: organization, ben: benefit, sub, dk: displayKey, iat: now, exp, subExp: expires },
      env.PRO_LEASE_PRIVATE_JWK
    );
    return Response.json(
      { displayKey, checkedAt: now, expiresAtMs: expires, leaseToken },
      { headers }
    );
  } catch {
    return err('Could not issue a verified Pro lease. Please try again.', 500);
  }
}
