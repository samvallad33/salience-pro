// Dedicated Web Worker for OPFS Synchronous WAL, rkyv Arena Snapshot, and Voice Pack Persistence.
// Uses FileSystemSyncAccessHandle for 4KB-aligned synchronous binary reads/writes.
// Strictly serialized via a FIFO promise queue so concurrent messages never collide on
// exclusive sync handles (prevents NoModificationAllowedError on iOS Safari & Chrome).

const scope = self as unknown as {
  onmessage: ((ev: MessageEvent) => void) | null;
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
};

const DIR = 'stara-universe-v2';
const WAL_FILE = 'stara-universe.wal';
const ARENA_FILE = 'stara-universe.arena';
const VOICE_PACK_FILE = 'kitten-tts-2-pico-q8.bin';

type SyncHandle = {
  getSize: () => number;
  read: (buf: Uint8Array, opts?: { at?: number }) => number;
  write: (buf: Uint8Array, opts?: { at?: number }) => number;
  flush: () => void;
  truncate: (newSize: number) => void;
  close: () => void;
};

async function getDir() {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(DIR, { create: true });
}

async function openSync(name: string): Promise<SyncHandle> {
  const dir = await getDir();
  const handle = await dir.getFileHandle(name, { create: true });
  const factory = (handle as FileSystemFileHandle & { createSyncAccessHandle?: () => Promise<SyncHandle> })
    .createSyncAccessHandle;
  if (!factory) {
    throw new Error('OPFS createSyncAccessHandle unavailable');
  }
  return factory.call(handle);
}

let queue: Promise<void> = Promise.resolve();

async function handleMessage(data: { id: number; action: string; payload?: Uint8Array }): Promise<void> {
  const { id, action } = data;
  try {
    if (action === 'append_wal') {
      const sync = await openSync(WAL_FILE);
      try {
        const bytes = data.payload as Uint8Array;
        const frame = new Uint8Array(4 + bytes.byteLength);
        new DataView(frame.buffer).setUint32(0, bytes.byteLength, true);
        frame.set(bytes, 4);
        const at = sync.getSize();
        sync.write(frame, { at });
        sync.flush();
        scope.postMessage({ id, ok: true, size: at + frame.byteLength });
      } finally {
        sync.close();
      }
      return;
    }

    if (action === 'write_arena' || action === 'write_voice_pack') {
      const fileName = action === 'write_voice_pack' ? VOICE_PACK_FILE : ARENA_FILE;
      const sync = await openSync(fileName);
      try {
        const bytes = data.payload as Uint8Array;
        sync.truncate(0);
        if (bytes.byteLength > 0) {
          sync.write(bytes, { at: 0 });
        }
        sync.flush();
        scope.postMessage({ id, ok: true, size: bytes.byteLength });
      } finally {
        sync.close();
      }
      return;
    }

    if (action === 'read_arena' || action === 'read_wal' || action === 'read_voice_pack') {
      const fileName =
        action === 'read_wal'
          ? WAL_FILE
          : action === 'read_voice_pack'
            ? VOICE_PACK_FILE
            : ARENA_FILE;
      const sync = await openSync(fileName);
      try {
        const size = sync.getSize();
        const buf = new Uint8Array(size);
        if (size > 0) sync.read(buf, { at: 0 });
        scope.postMessage({ id, ok: true, bytes: buf }, [buf.buffer]);
      } finally {
        sync.close();
      }
      return;
    }

    if (action === 'clear_wal') {
      const sync = await openSync(WAL_FILE);
      try {
        sync.truncate(0);
        sync.flush();
        scope.postMessage({ id, ok: true });
      } finally {
        sync.close();
      }
      return;
    }

    scope.postMessage({ id, ok: false, error: 'Unknown OPFS WAL action' });
  } catch (err) {
    scope.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
}

scope.onmessage = ({ data }) => {
  queue = queue.then(() => handleMessage(data as { id: number; action: string; payload?: Uint8Array })).catch(() => {});
};
