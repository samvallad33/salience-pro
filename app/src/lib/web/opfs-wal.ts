// Client bridge for the OPFS Synchronous WAL, rkyv Arena, and Voice Pack Web Worker.
// Hardened for iOS Safari (WebKit) & Chrome: strictly serialized worker ops, timeout guard,
// and never silently writes plaintext when the FaceID/TouchID hardware vault is enrolled & locked.
import {
  decryptVaultBytes,
  encryptVaultBytes,
  isBiometricVaultEnrolled,
  isBiometricVaultUnlocked
} from './vault-prf';

let worker: Worker | null = null;
let seq = 1;
const pending = new Map<
  number,
  { resolve: (v: any) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
>();

const WORKER_TIMEOUT_MS = 8000;

export function opfsWalSupported(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.storage?.getDirectory)
  );
}

function rejectAll(reason: string): void {
  for (const [, entry] of pending) {
    clearTimeout(entry.timer);
    entry.reject(new Error(reason));
  }
  pending.clear();
  if (worker) {
    try {
      worker.terminate();
    } catch {}
    worker = null;
  }
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./memory-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const entry = pending.get(data.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(data.id);
      if (data.ok) entry.resolve(data);
      else entry.reject(new Error(data.error || 'OPFS WAL error'));
    };
    worker.onerror = () => {
      rejectAll('OPFS worker error');
    };
  }
  return worker;
}

function callWorker(action: string, payload?: Uint8Array): Promise<any> {
  if (!opfsWalSupported()) return Promise.resolve({ ok: false });
  const id = seq++;
  const w = getWorker();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`OPFS WAL timeout (${action})`));
    }, WORKER_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    if (payload) {
      const copy = new Uint8Array(payload);
      w.postMessage({ id, action, payload: copy }, [copy.buffer]);
    } else {
      w.postMessage({ id, action });
    }
  });
}

export async function appendTurnWal(turnJson: string): Promise<void> {
  if (!opfsWalSupported()) return;
  // Never silently write plaintext if the hardware vault is enrolled but currently locked.
  if (isBiometricVaultEnrolled() && !isBiometricVaultUnlocked()) return;
  try {
    let bytes: Uint8Array = new TextEncoder().encode(turnJson);
    if (isBiometricVaultEnrolled()) {
      bytes = await encryptVaultBytes(bytes);
    }
    await callWorker('append_wal', bytes);
  } catch {
    // Graceful no-op in browsers/modes without FileSystemSyncAccessHandle
  }
}

export async function saveArenaBinary(arenaBytes: Uint8Array): Promise<void> {
  if (!opfsWalSupported()) return;
  if (isBiometricVaultEnrolled() && !isBiometricVaultUnlocked()) return;
  try {
    const out = isBiometricVaultEnrolled() ? await encryptVaultBytes(arenaBytes) : arenaBytes;
    await callWorker('write_arena', out);
  } catch {
    // Graceful no-op when OPFS sync handle is unavailable
  }
}

export async function loadArenaBinary(): Promise<Uint8Array | null> {
  if (!opfsWalSupported()) return null;
  if (isBiometricVaultEnrolled() && !isBiometricVaultUnlocked()) return null;
  try {
    const res = await callWorker('read_arena');
    if (!res?.bytes || res.bytes.byteLength === 0) return null;
    return await decryptVaultBytes(res.bytes);
  } catch {
    return null;
  }
}

export async function saveVoicePackBinary(bytes: Uint8Array): Promise<boolean> {
  if (!opfsWalSupported()) return false;
  try {
    const res = await callWorker('write_voice_pack', bytes);
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function loadVoicePackBinary(): Promise<Uint8Array | null> {
  if (!opfsWalSupported()) return null;
  try {
    const res = await callWorker('read_voice_pack');
    if (!res?.bytes || res.bytes.byteLength === 0) return null;
    return res.bytes as Uint8Array;
  } catch {
    return null;
  }
}
