// Cryptographic ECDSA P-256 Pro lease verification (WebCrypto standard, 0 dependencies).
// Private key lives ONLY in Cloudflare Pages secret PRO_LEASE_PRIVATE_JWK;
// this file contains ONLY the public verification key.

export const PRO_LEASE_PUBLIC_JWK: Readonly<JsonWebKey> = Object.freeze({
  kty: 'EC',
  crv: 'P-256',
  x: '9kZJ3BlMEyZH0MsMMnfRkXkbi88rrs3rAuqylz7mgns',
  y: 'q6ub6kUkl6osG6IJPFxicvVADb843sEMHQsJwP3tOnQ',
  ext: true,
});

export const OFFLINE_LEASE_MS = 7 * 24 * 60 * 60 * 1000;
export const RECHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
export const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

export type ProLeaseClaims = {
  v: 1;
  org: string;
  ben: string;
  sub: string;
  dk: string;
  iat: number;
  exp: number;
  subExp: number | null;
};

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(str)) return null;
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

const cachedVerifyKeys = new WeakMap<JsonWebKey, Promise<CryptoKey>>();

function getVerifyKey(publicJwk?: JsonWebKey): Promise<CryptoKey> {
  const target = publicJwk ?? PRO_LEASE_PUBLIC_JWK;
  let promise = cachedVerifyKeys.get(target);
  if (!promise) {
    promise = crypto.subtle.importKey(
      'jwk',
      target,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    cachedVerifyKeys.set(target, promise);
  }
  return promise;
}

/** Mint a signed ECDSA P-256 Pro lease token (server-side / test-only; requires private JWK). */
export async function signProLease(claims: ProLeaseClaims, privateJwkJson: string): Promise<string> {
  const jwk = JSON.parse(privateJwkJson) as JsonWebKey;
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(claims)));
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(payloadB64)
  );
  return `${payloadB64}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

export async function verifyProLease(
  token: string | undefined | null,
  opts?: {
    expectedKey?: string;
    expectedOrg?: string | null;
    expectedBen?: string | null;
    publicJwk?: JsonWebKey;
    now?: number;
  }
): Promise<ProLeaseClaims | null> {
  if (typeof token !== 'string' || token.length < 32 || token.length > 2048) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || token.indexOf('.', dot + 1) !== -1) return null;
  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  const sigBytes = fromBase64Url(sigB64);
  const payloadBytes = fromBase64Url(payloadB64);
  if (!sigBytes || !payloadBytes || sigBytes.byteLength !== 64) return null;

  try {
    const key = await getVerifyKey(opts?.publicJwk);
    const validSig = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      sigBytes as BufferSource,
      new TextEncoder().encode(payloadB64)
    );
    if (!validSig) return null;

    const claims = JSON.parse(new TextDecoder().decode(payloadBytes)) as Partial<ProLeaseClaims>;
    if (
      !claims ||
      typeof claims !== 'object' ||
      claims.v !== 1 ||
      typeof claims.org !== 'string' ||
      !claims.org ||
      typeof claims.ben !== 'string' ||
      !claims.ben ||
      typeof claims.sub !== 'string' ||
      !/^[a-f0-9]{64}$/.test(claims.sub) ||
      typeof claims.dk !== 'string' ||
      typeof claims.iat !== 'number' ||
      !Number.isFinite(claims.iat) ||
      typeof claims.exp !== 'number' ||
      !Number.isFinite(claims.exp) ||
      (claims.subExp !== null && (typeof claims.subExp !== 'number' || !Number.isFinite(claims.subExp)))
    ) {
      return null;
    }

    const now = opts?.now ?? Date.now();
    // Anti-clock-skew & anti-tamper bounds: reject future-dated tokens or extended leases.
    if (claims.iat > now + MAX_FUTURE_SKEW_MS) return null;
    if (claims.exp > claims.iat + OFFLINE_LEASE_MS + 1000) return null;
    if (now >= claims.exp) return null;
    if (now - claims.iat >= OFFLINE_LEASE_MS) return null;
    if (claims.subExp !== null && now >= claims.subExp) return null;

    if (opts?.expectedOrg && claims.org !== opts.expectedOrg) return null;
    if (opts?.expectedBen && claims.ben !== opts.expectedBen) return null;
    if (opts?.expectedKey) {
      const digest = await sha256Hex(opts.expectedKey.trim());
      if (digest !== claims.sub) return null;
    }

    return claims as ProLeaseClaims;
  } catch {
    return null;
  }
}
