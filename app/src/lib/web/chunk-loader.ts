// Stara chunk-stitched local model loader.
// Bypasses 25 MiB single-file CDN/Pages limit by streaming pre-split 20 MiB binary chunks
// and assembling them directly into browser OPFS for zero-network subsequent boots.

const DIRECTORY = 'stara-local-models';
const MODEL_KEY = 'stara-350m-v1.1.gguf';

let inFlightDownload: Promise<Blob> | null = null;
const progressCallbacks = new Set<(loaded: number, total: number) => void>();

export async function getCachedStaraModel(): Promise<File | null> {
  try {
    if (!navigator.storage?.getDirectory) return null;
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle(DIRECTORY, { create: true });
    const handle = await folder.getFileHandle(MODEL_KEY);
    const file = await handle.getFile();
    if (file.size === 219902208) return file;
    return null;
  } catch (error) {
    console.debug('Cached Stara model check:', error);
    return null;
  }
}

export async function prefetchStaraModel(): Promise<void> {
  try {
    const cached = await getCachedStaraModel();
    if (cached) return;
    void downloadAndCacheStaraModel().catch(err => {
      console.debug('Background Stara model prefetch:', err);
    });
  } catch (error) {
    console.debug('Prefetch check error:', error);
  }
}

export async function downloadAndCacheStaraModel(
  onProgress?: (loaded: number, total: number) => void,
  signal?: AbortSignal
): Promise<Blob> {
  const cached = await getCachedStaraModel();
  if (cached) {
    onProgress?.(cached.size, cached.size);
    return cached;
  }

  if (onProgress) progressCallbacks.add(onProgress);

  if (inFlightDownload) {
    try {
      return await inFlightDownload;
    } finally {
      if (onProgress) progressCallbacks.delete(onProgress);
    }
  }

  inFlightDownload = (async () => {
    const chunkCount = 11;
    const totalBytes = 219902208;
    const chunks: ArrayBuffer[] = [];
    let loaded = 0;

    for (let i = 0; i < chunkCount; i++) {
      if (signal?.aborted) throw new Error('Download cancelled.');
      const chunkName = `chunk_${String(i).padStart(2, '0')}.bin`;
      const res = await fetch(`/models/stara-350m/${chunkName}`, { signal });
      if (!res.ok) throw new Error(`Could not load model chunk ${i + 1}/${chunkCount} (${res.status})`);
      const buf = await res.arrayBuffer();
      chunks.push(buf);
      loaded += buf.byteLength;
      for (const cb of progressCallbacks) {
        cb(loaded, totalBytes);
      }
    }

    const blob = new Blob(chunks, { type: 'application/octet-stream' });

    // Save to OPFS in background so next time it is 100% offline
    try {
      if (navigator.storage?.getDirectory) {
        const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle(DIRECTORY, { create: true });
        const handle = await folder.getFileHandle(MODEL_KEY, { create: true });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
      }
    } catch (err) {
      console.warn('OPFS model persistence skipped:', err);
    }

    return blob;
  })();

  try {
    return await inFlightDownload;
  } finally {
    inFlightDownload = null;
    if (onProgress) progressCallbacks.delete(onProgress);
  }
}
