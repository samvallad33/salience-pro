import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequestGet } from '../functions/api/pro/config';
import { onRequestPost as validatePost } from '../functions/api/pro/validate';
import { getTestKeyPair, mintTestLease } from './pro-test-keys';

const organization = 'fda84e25-7b55-4d67-916d-60ead04ff61f';
const benefit = '32a8eda4-56cf-4a94-8228-792d324a519e';
const env = {
  POLAR_ORGANIZATION_ID: organization,
  POLAR_BENEFIT_ID: benefit,
  POLAR_CHECKOUT_URL: 'https://buy.polar.sh/polar_cl_example',
  POLAR_WEB_PRO_READY: 'true',
  PRO_LEASE_PRIVATE_JWK: '{"kty":"EC"}',
};

vi.mock('../src/lib/web/pro-lease', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/lib/web/pro-lease')>();
  return {
    ...actual,
    verifyProLease: async (token: string | undefined | null, opts?: Parameters<typeof actual.verifyProLease>[1]) => {
      const { publicJwk } = await getTestKeyPair();
      return actual.verifyProLease(token, { ...opts, publicJwk: opts?.publicJwk ?? publicJwk });
    },
  };
});

beforeEach(() => vi.resetModules());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Polar web configuration', () => {
  it('times out stalled configuration and permits a later retry', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const billing = await import('../src/lib/web/billing');
    const attempt = billing.billingConfig();
    const rejected = expect(attempt).rejects.toThrow('Pro could not be reached');
    await vi.advanceTimersByTimeAsync(3001);
    await rejected;
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ available: false })));
    expect(await billing.billingConfig()).toMatchObject({ available: false });
  });

  it('stays closed with missing product details, missing lease secret, or without the launch switch', async () => {
    expect((await onRequestGet({ env: {} }).json()).available).toBe(false);
    expect((await onRequestGet({ env: { ...env, PRO_LEASE_PRIVATE_JWK: '' } }).json()).available).toBe(false);
    expect((await onRequestGet({ env: { ...env, POLAR_WEB_PRO_READY: 'false' } }).json()).checkout).toBeNull();
  });

  it('permits existing Polar licenses while new checkout remains closed', async () => {
    const config = await onRequestGet({ env: { ...env, POLAR_WEB_PRO_READY: 'false' } }).json();
    expect(config).toMatchObject({ available: false, activationAvailable: true, checkout: null });
    expect((await onRequestGet({ env: {} }).json()).activationAvailable).toBe(false);
    const leaseToken = await mintTestLease({ key: 'SALIENCE-TEST-KEY', org: organization, ben: benefit });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(config))
        .mockResolvedValueOnce(Response.json({ displayKey: '****-TEST', checkedAt: Date.now(), expiresAtMs: null, leaseToken }))
    );
    expect((await (await import('../src/lib/web/billing')).validateLicense('SALIENCE-TEST-KEY')).key).toBe('SALIENCE-TEST-KEY');
  });

  it('rejects external and mixed-environment checkout URLs', async () => {
    for (const url of [
      'https://evil.test',
      'https://buy.polar.sh.evil.test',
      'javascript:alert(1)',
      'https://sandbox.polar.sh/checkout/test',
      'https://user:pass@buy.polar.sh/x',
    ]) {
      expect((await onRequestGet({ env: { ...env, POLAR_CHECKOUT_URL: url } }).json()).available).toBe(false);
    }
    expect((await onRequestGet({ env }).json()).available).toBe(true);
  });
});

describe('Server-side Polar validation & ECDSA P-256 lease minting', () => {
  async function runServerValidate(polarBody: unknown, polarStatus = 200) {
    const { privateJwkJson } = await getTestKeyPair();
    const polarFetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () =>
      Response.json(polarBody, { status: polarStatus })
    );
    vi.stubGlobal('fetch', polarFetch);
    const req = new Request('https://stara.test/api/pro/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://stara.test', 'Sec-Fetch-Site': 'same-origin' },
      body: JSON.stringify({ key: 'SALIENCE-TEST-KEY' }),
    });
    const res = await validatePost({
      request: req,
      env: { ...env, PRO_LEASE_PRIVATE_JWK: privateJwkJson },
    });
    return { res, polarFetch };
  }

  it('accepts only a granted key for the exact organization and Pro benefit and mints a verified ECDSA lease', async () => {
    const { res, polarFetch } = await runServerValidate({
      status: 'granted',
      organization_id: organization,
      benefit_id: benefit,
      display_key: '****-TEST',
      expires_at: null,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { displayKey: string; leaseToken: string };
    expect(body.displayKey).toBe('****-TEST');
    expect(body.leaseToken).toContain('.');
    expect(polarFetch.mock.calls[0][0]).toBe('https://api.polar.sh/v1/customer-portal/license-keys/validate');
    expect(JSON.parse(String(polarFetch.mock.calls[0][1]?.body))).toEqual({
      key: 'SALIENCE-TEST-KEY',
      organization_id: organization,
      benefit_id: benefit,
    });
  });

  it.each([
    { status: 'revoked' },
    { benefit_id: organization },
    { organization_id: benefit },
    { expires_at: '2020-01-01T00:00:00Z' },
    { expires_at: 'bad-date' },
  ])('refuses an invalid entitlement (%j)', async override => {
    const { res } = await runServerValidate({
      status: 'granted',
      organization_id: organization,
      benefit_id: benefit,
      display_key: '****-TEST',
      expires_at: null,
      ...override,
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'pro_refused' });
  });

  it('rejects unsigned or forged lease tokens returned to billing.validateLicense', async () => {
    const config = await onRequestGet({ env }).json();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(config))
        .mockResolvedValueOnce(
          Response.json({
            displayKey: '****-FAKE',
            checkedAt: Date.now(),
            expiresAtMs: null,
            leaseToken: 'eyJ2IjoxfQ.' + 'A'.repeat(86),
          })
        )
    );
    await expect((await import('../src/lib/web/billing')).validateLicense('SALIENCE-TEST-KEY')).rejects.toMatchObject({
      code: 'pro_refused',
    });
  });
});
