// 60fps WebGPU / WebGL2 RSB Cinema video capture via canvas.captureStream + MediaRecorder.
// Shares natively to Instagram/TikTok/iMessage on supported phones or downloads cleanly on desktop.

export function captureSupported(): boolean {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return false;
  return typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
}

function pickMimeType(): { mimeType: string; ext: string } {
  const candidates: [string, string][] = [
    ['video/mp4;codecs=avc1', 'mp4'],
    ['video/mp4', 'mp4'],
    ['video/webm;codecs=vp9', 'webm'],
    ['video/webm;codecs=vp8', 'webm'],
    ['video/webm', 'webm'],
  ];
  for (const [mimeType, ext] of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mimeType)) {
      return { mimeType, ext };
    }
  }
  return { mimeType: '', ext: 'webm' };
}

export async function captureCinemaClip(
  canvas: HTMLCanvasElement,
  durationMs = 4600,
  baseName = 'stara-moment'
): Promise<{ blob: Blob; shared: boolean }> {
  if (!captureSupported()) {
    throw new Error('Video capture is not supported in this browser.');
  }
  const stream = canvas.captureStream(60);
  const { mimeType, ext } = pickMimeType();
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 }) : new MediaRecorder(stream);
  const chunks: BlobPart[] = [];

  const done = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onerror = () => reject(new Error('Could not record the memory cinema clip.'));
    recorder.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
    };
  });

  recorder.start(200);
  setTimeout(() => {
    if (recorder.state !== 'inactive') recorder.stop();
  }, Math.max(1200, durationMs));

  const blob = await done;
  const filename = `${baseName}.${ext}`;
  const file = new File([blob], filename, { type: blob.type || 'video/webm' });

  const nav = navigator as Navigator & {
    canShare?: (data: { files?: File[] }) => boolean;
    share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
  };
  if (typeof nav.canShare === 'function' && typeof nav.share === 'function' && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: 'Stara — Memory Ignition' });
      return { blob, shared: true };
    } catch {
      // User dismissed native share sheet; fall back to clean file download.
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return { blob, shared: false };
}
