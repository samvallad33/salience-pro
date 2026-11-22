// Test-only ephemeral ECDSA P-256 keypair generator (never imported by production code).
import { signProLease, sha256Hex, OFFLINE_LEASE_MS } from '../src/lib/web/pro-lease';

export type EphemeralKeyPair = {
  privateJwkJson: string;
  publicJwk: JsonWebKey;
};

let cached: Promise<EphemeralKeyPair> | undefined;

export function getTestKeyPair(): Promise<EphemeralKeyPair> {
  return (cached ??= (async () => {
    const kp = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    );
    const priv = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const pub = await crypto.subtle.exportKey('jwk', kp.publicKey);
    return {
      privateJwkJson: JSON.stringify(priv),
      publicJwk: { kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y, ext: true },
    };
  })());
}

export async function mintTestLease(opts: {
  key: string;
  org: string;
  ben: string;
  dk?: string;
  iat?: number;
  exp?: number;
  subExp?: number | null;
}) {
  const { privateJwkJson } = await getTestKeyPair();
  const now = opts.iat ?? Date.now();
  const sub = await sha256Hex(opts.key.trim());
  const subExp = opts.subExp ?? null;
  const exp = opts.exp ?? (subExp === null ? now + OFFLINE_LEASE_MS : Math.min(now + OFFLINE_LEASE_MS, subExp));
  return signProLease(
    {
      v: 1,
      org: opts.org,
      ben: opts.ben,
      sub,
      dk: opts.dk ?? '****-TEST',
      iat: now,
      exp,
      subExp,
    },
    privateJwkJson
  );
}
