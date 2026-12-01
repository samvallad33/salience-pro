// Event-Locked "Time Capsule Stars" (#5)
// Encrypts sealed messages from past-you locally using WebCrypto AES-GCM-256.
// Remains locked as a dormant sapphire star orbiting Stara's Heart until either:
//   - a future calendar date arrives, OR
//   - Strata deterministically detects a matching causal state / entity / exact token trigger.
// Zero cloud upload, zero server storage, 100% client-side decryption on ignition.

export type CapsuleUnlockMode = 'trigger' | 'date';

export type SealedCapsule = {
  id: string;
  label: string;
  unlockMode: CapsuleUnlockMode;
  unlockDate?: string;
  triggerTokens: string[];
  triggerEntity?: string;
  createdAt: string;
  iv: string;
  ciphertext: string;
  status: 'sealed' | 'unlocked';
  unlockedAt?: string;
  unlockedBy?: string;
};

export type DecryptedCapsule = SealedCapsule & {
  title: string;
  message: string;
};

const CAPSULES_KEY = 'stara.time_capsules.v1';
const MASTER_KEY = 'stara.time_capsules.aes.v1';

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let cachedAesKey: CryptoKey | null = null;

async function getMasterAesKey(): Promise<CryptoKey> {
  if (cachedAesKey) return cachedAesKey;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(MASTER_KEY) : null;
    if (raw) {
      const jwk = JSON.parse(raw) as JsonWebKey;
      cachedAesKey = await crypto.subtle.importKey('jwk', jwk, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
      return cachedAesKey;
    }
  } catch {
    // Generate fresh device key below.
  }
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  try {
    if (typeof localStorage !== 'undefined') {
      const jwk = await crypto.subtle.exportKey('jwk', key);
      localStorage.setItem(MASTER_KEY, JSON.stringify(jwk));
    }
  } catch {
    // Memory-only key fallback.
  }
  cachedAesKey = key;
  return key;
}

export function normalizeTriggerTokens(raw: string): string[] {
  return [...new Set(
    raw
      .toLowerCase()
      .split(/[\s,;]+/)
      .map(w => w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
      .filter(w => w.length >= 2)
  )].slice(0, 8);
}

export function listTimeCapsules(): SealedCapsule[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CAPSULES_KEY) : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveTimeCapsules(list: SealedCapsule[]) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CAPSULES_KEY, JSON.stringify(list));
    }
  } catch {
    // Storage unavailable.
  }
}

function parseCapsuleDateMs(raw: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d) {
      return dt.getTime();
    }
    return NaN;
  }
  return Date.parse(raw);
}

export async function sealTimeCapsule(input: {
  title: string;
  message: string;
  unlockMode: CapsuleUnlockMode;
  unlockDate?: string;
  triggerPhrase?: string;
  triggerEntity?: string;
}): Promise<SealedCapsule> {
  const title = input.title.trim().slice(0, 80) || 'From your past self';
  const message = input.message.trim().slice(0, 2000);
  if (!message) throw new Error('Write a note to seal inside this star.');

  const triggerTokens = input.unlockMode === 'trigger' ? normalizeTriggerTokens(input.triggerPhrase ?? '') : [];
  const triggerEntity = input.triggerEntity?.trim().toLowerCase() || undefined;
  if (input.unlockMode === 'trigger' && !triggerTokens.length && !triggerEntity) {
    throw new Error('Add at least one trigger word or entity so Strata knows when to wake this star.');
  }
  const unlockMs = input.unlockMode === 'date' && input.unlockDate ? parseCapsuleDateMs(input.unlockDate) : NaN;
  if (input.unlockMode === 'date' && !Number.isFinite(unlockMs)) {
    throw new Error('Choose a valid future unlock date.');
  }

  const key = await getMasterAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify({ title, message }));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);

  const randHex = [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('');
  const capsule: SealedCapsule = {
    id: `cap-${randHex}`,
    label: input.unlockMode === 'date'
      ? `Opens ${new Date(unlockMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
      : `Wakes on: ${triggerEntity ? triggerEntity.replace(/^[^:]+:/, '') : triggerTokens.join(' + ')}`,
    unlockMode: input.unlockMode,
    ...(input.unlockMode === 'date' ? { unlockDate: input.unlockDate } : {}),
    triggerTokens,
    ...(triggerEntity ? { triggerEntity } : {}),
    createdAt: new Date().toISOString(),
    iv: toBase64Url(iv),
    ciphertext: toBase64Url(new Uint8Array(cipherBuf)),
    status: 'sealed',
  };

  const list = [capsule, ...listTimeCapsules()].slice(0, 40);
  saveTimeCapsules(list);
  return capsule;
}

export async function decryptTimeCapsule(capsule: SealedCapsule): Promise<DecryptedCapsule> {
  const key = await getMasterAesKey();
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64Url(capsule.iv) },
    key,
    fromBase64Url(capsule.ciphertext)
  );
  const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as { title?: string; message?: string };
  return {
    ...capsule,
    title: parsed.title || 'From your past self',
    message: parsed.message || '',
  };
}

export function deleteTimeCapsule(id: string): SealedCapsule[] {
  const next = listTimeCapsules().filter(c => c.id !== id);
  saveTimeCapsules(next);
  return next;
}

function tokenSetOf(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(w => w.length >= 2)
  );
}

/**
 * Deterministic Strata trigger evaluation for all sealed Time Capsule Stars.
 * Runs locally on every chat turn (and on boot for calendar-locked stars).
 */
export async function evaluateTimeCapsules(ctx: {
  message?: string;
  recalledEntities?: string[];
  recalledContents?: string[];
  nowMs?: number;
}): Promise<DecryptedCapsule[]> {
  const list = listTimeCapsules();
  if (!list.length) return [];

  const nowMs = ctx.nowMs ?? Date.now();
  const combinedText = [ctx.message ?? '', ...(ctx.recalledContents ?? [])].join(' ');
  const tokens = tokenSetOf(combinedText);
  const entities = new Set((ctx.recalledEntities ?? []).map(e => e.toLowerCase()));
  const unlocked: DecryptedCapsule[] = [];
  let changed = false;

  for (let i = 0; i < list.length; i++) {
    const cap = list[i];
    if (cap.status !== 'sealed') continue;

    let hitReason: string | null = null;
    if (cap.unlockMode === 'date' && cap.unlockDate) {
      const targetMs = parseCapsuleDateMs(cap.unlockDate);
      if (Number.isFinite(targetMs) && nowMs >= targetMs) {
        hitReason = `Calendar gate reached (${new Date(targetMs).toLocaleDateString()})`;
      }
    } else if (cap.unlockMode === 'trigger') {
      const entityMatched = Boolean(
        cap.triggerEntity &&
        (entities.has(cap.triggerEntity) ||
          entities.has(`person:${cap.triggerEntity}`) ||
          tokens.has(cap.triggerEntity.replace(/^[^:]+:/, '')))
      );
      const tokensMatched =
        cap.triggerTokens.length > 0 &&
        cap.triggerTokens.every(tok => tokens.has(tok) || [...tokens].some(t => t.startsWith(tok) && tok.length >= 4));
      if (entityMatched && (cap.triggerTokens.length === 0 || tokensMatched)) {
        hitReason = `Causal entity trigger matched (${cap.triggerEntity})`;
      } else if (!cap.triggerEntity && tokensMatched) {
        hitReason = `Deterministic state trigger matched (${cap.triggerTokens.join(' + ')})`;
      }
    }

    if (hitReason) {
      try {
        const updated: SealedCapsule = {
          ...cap,
          status: 'unlocked',
          unlockedAt: new Date(nowMs).toISOString(),
          unlockedBy: hitReason,
        };
        const dec = await decryptTimeCapsule(updated);
        list[i] = updated;
        unlocked.push(dec);
        changed = true;
      } catch {
        // Key mismatch on a different browser profile: keep sealed safely.
      }
    }
  }

  if (changed) saveTimeCapsules(list);
  return unlocked;
}
