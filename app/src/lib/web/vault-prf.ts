// WebAuthn Level 3 PRF Hardware-Enclave Vault (0.00 MB added).
// Evaluates deterministic hmac-secret inside FaceID / TouchID / Windows Hello TPM,
// deriving an AES-256-GCM CryptoKey for the Star Universe OPFS/IndexedDB store.
// Tested & hardened for Apple iOS Safari (WebKit) + Google Chrome (Desktop & Android).

const CRED_KEY = 'stara.vault.prf.credId';
const PRF_SALT = new TextEncoder().encode('stara-vestige-enclave-vault-v2-salt-2026');

let cachedAesKey: CryptoKey | null = null;

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function fromB64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function isIpLiteral(host: string): boolean {
  if (!host) return true;
  // IPv4 or bracketed/unbracketed IPv6 literals are invalid WebAuthn rp.id values.
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(':');
}

function resolveRp(): PublicKeyCredentialRpEntity {
  const host = typeof location !== 'undefined' ? location.hostname : '';
  if (!host || isIpLiteral(host)) {
    return { name: 'Stara · Vestige Sovereign Vault' };
  }
  return { name: 'Stara · Vestige Sovereign Vault', id: host };
}

/** Normalize ArrayBuffer OR ArrayBufferView (Uint8Array) returned by Safari/WebKit or Chrome. */
export function normalizePrfOutput(secret: unknown): ArrayBuffer | null {
  if (!secret) return null;
  if (secret instanceof ArrayBuffer) {
    return secret.byteLength > 0 ? secret : null;
  }
  if (ArrayBuffer.isView(secret) && secret.byteLength > 0) {
    return secret.buffer.slice(secret.byteOffset, secret.byteOffset + secret.byteLength) as ArrayBuffer;
  }
  return null;
}

export function isBiometricVaultSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials?.create === 'function' &&
    typeof navigator.credentials?.get === 'function' &&
    typeof window.PublicKeyCredential === 'function' &&
    Boolean(globalThis.crypto?.subtle) &&
    (typeof window.isSecureContext === 'undefined' || window.isSecureContext)
  );
}

export function isBiometricVaultEnrolled(): boolean {
  try {
    return Boolean(localStorage.getItem(CRED_KEY));
  } catch {
    return false;
  }
}

export function isBiometricVaultUnlocked(): boolean {
  return cachedAesKey !== null;
}

async function deriveAesKeyFromPrf(prfOutput: ArrayBuffer): Promise<CryptoKey> {
  const hkdfBase = await crypto.subtle.importKey('raw', prfOutput, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: PRF_SALT,
      info: new TextEncoder().encode('stara-aes-256-gcm-universe')
    },
    hkdfBase,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function enrollBiometricVault(userName = 'Stara Owner'): Promise<boolean> {
  if (!isBiometricVaultSupported()) {
    throw new Error('Hardware biometric vault (WebAuthn PRF) requires HTTPS or localhost in Safari/Chrome.');
  }
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));

  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: resolveRp(),
      user: { id: userId, name: userName, displayName: userName },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256 (Secure Enclave / Apple Passwords)
        { type: 'public-key', alg: -257 } // RS256 (Windows Hello / TPM)
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'required',
        requireResidentKey: true,
        userVerification: 'required'
      },
      extensions: {
        // Chrome 147+ single-ceremony PRF-on-create & Safari 26.3 / iOS 18.4+
        prf: { eval: { first: PRF_SALT } }
      } as AuthenticationExtensionsClientInputs
    }
  })) as PublicKeyCredential | null;

  if (!cred) {
    throw new Error('Biometric enrollment was cancelled.');
  }

  try {
    localStorage.setItem(CRED_KEY, toB64(new Uint8Array(cred.rawId)));
  } catch {
    throw new Error('Could not save biometric credential ID (private browsing may block localStorage).');
  }

  const ext = cred.getClientExtensionResults() as {
    prf?: { enabled?: boolean; results?: { first?: BufferSource } };
  };
  const prfBuf = normalizePrfOutput(ext.prf?.results?.first);
  if (prfBuf) {
    cachedAesKey = await deriveAesKeyFromPrf(prfBuf);
    return true;
  }
  // If single-ceremony eval wasn't returned on create (e.g. older iOS / Safari), run immediate assertion.
  // Roll back the stored credential ID if assertion fails or is cancelled so WAL writes never get locked out.
  try {
    const unlocked = await unlockBiometricVault();
    if (!unlocked) removeBiometricVault();
    return unlocked;
  } catch (err) {
    removeBiometricVault();
    throw err;
  }
}

export async function unlockBiometricVault(): Promise<boolean> {
  if (!isBiometricVaultSupported()) return false;
  let rawCred: string | null = null;
  try {
    rawCred = localStorage.getItem(CRED_KEY);
  } catch {
    return false;
  }
  if (!rawCred) return false;

  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const credIdBytes = fromB64(rawCred);
  const rp = resolveRp();
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge,
      ...(rp.id ? { rpId: rp.id } : {}),
      allowCredentials: [{ type: 'public-key', id: credIdBytes as BufferSource }],
      userVerification: 'required',
      extensions: {
        prf: { eval: { first: PRF_SALT } }
      } as AuthenticationExtensionsClientInputs
    }
  })) as PublicKeyCredential | null;

  if (!assertion) return false;
  const ext = assertion.getClientExtensionResults() as {
    prf?: { results?: { first?: BufferSource } };
  };
  const secret = normalizePrfOutput(ext.prf?.results?.first);
  if (!secret) {
    throw new Error('This authenticator did not return a WebAuthn PRF secret.');
  }
  cachedAesKey = await deriveAesKeyFromPrf(secret);
  return true;
}

export async function encryptVaultBytes(plain: Uint8Array): Promise<Uint8Array> {
  if (!cachedAesKey) {
    if (isBiometricVaultEnrolled()) {
      throw new Error('Biometric vault is locked; refusing to write unencrypted bytes.');
    }
    return plain;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cachedAesKey, plain as BufferSource)
  );
  const out = new Uint8Array(4 + 12 + cipher.byteLength);
  out.set([0x53, 0x56, 0x30, 0x32], 0); // "SV02"
  out.set(iv, 4);
  out.set(cipher, 16);
  return out;
}

export async function decryptVaultBytes(payload: Uint8Array): Promise<Uint8Array> {
  if (
    payload.byteLength < 16 ||
    payload[0] !== 0x53 ||
    payload[1] !== 0x56 ||
    payload[2] !== 0x30 ||
    payload[3] !== 0x32
  ) {
    return payload;
  }
  if (!cachedAesKey) {
    await unlockBiometricVault();
  }
  if (!cachedAesKey) {
    throw new Error('Biometric unlock required to read encrypted Star Universe.');
  }
  const iv = payload.slice(4, 16);
  const cipher = payload.slice(16);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, cachedAesKey, cipher);
  return new Uint8Array(plain);
}

export function lockBiometricVault(): void {
  cachedAesKey = null;
}

export function removeBiometricVault(): void {
  cachedAesKey = null;
  try {
    localStorage.removeItem(CRED_KEY);
  } catch {}
}
