// Dedicated Web Worker for Stara Hardware-Split On-Device Neural Voice:
// - desktop-ultra -> Kokoro-82M v1.0 (int8 ONNX, WebGPU + WASM SIMD fallback, af_heart / af_bella)
// - mobile-tbdr   -> KittenTTS Nano v0.8 (int8 ONNX ~25 MB, single-thread WASM for iOS Jetsam safety)
// 100% on-device synthesis, zero server retention, cached in CacheStorage for instant offline replay.

import { unzipSync } from 'fflate';

export type NeuralTierId = 'kokoro-82m-q8' | 'kitten-nano-q8';

export interface WorkerSynthesizeReq {
  type: 'synthesize';
  id: number;
  tier: NeuralTierId;
  text: string;
  voice: string;
  speed: number;
  preferWebGpu?: boolean;
}

export interface WorkerWarmupReq {
  type: 'warmup';
  id: number;
  tier: NeuralTierId;
  preferWebGpu?: boolean;
}

export type WorkerReq = WorkerSynthesizeReq | WorkerWarmupReq;

const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const KITTEN_BASE_URL = 'https://huggingface.co/KittenML/kitten-tts-nano-0.8-int8/resolve/main';
const KITTEN_CACHE_NAME = 'stara-kitten-nano-v08';

interface KittenConfig {
  model_file?: string;
  voices?: string;
  sample_rate?: number;
  voice_aliases?: Record<string, string>;
}

interface ParsedNpy {
  data: Float32Array;
  shape: number[];
}

function parseNpyFloat32(bytes: Uint8Array): ParsedNpy {
  // NumPy .npy binary header: \x93NUMPY + major(1) + minor(1) + headerLen(2 or 4 LE) + ASCII dict
  if (bytes.byteLength < 12 || bytes[0] !== 0x93 || bytes[1] !== 0x4e) {
    const raw = new Float32Array(bytes.byteLength >> 2);
    new Uint8Array(raw.buffer).set(bytes.subarray(0, raw.byteLength));
    return { data: raw, shape: [raw.length] };
  }
  const major = bytes[6];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLen = major >= 2 ? view.getUint32(8, true) : view.getUint16(8, true);
  const dataOffset = (major >= 2 ? 12 : 10) + headerLen;
  const headerTxt = new TextDecoder().decode(bytes.subarray(major >= 2 ? 12 : 10, dataOffset));
  const shapeMatch = headerTxt.match(/'shape'\s*:\s*\(([^)]*)\)/);
  const shape = shapeMatch
    ? shapeMatch[1]
        .split(',')
        .map(s => parseInt(s.trim(), 10))
        .filter(n => Number.isFinite(n) && n > 0)
    : [];
  const floatCount = (bytes.byteLength - dataOffset) >> 2;
  const out = new Float32Array(floatCount);
  new Uint8Array(out.buffer).set(bytes.subarray(dataOffset, dataOffset + floatCount * 4));
  return { data: out, shape: shape.length ? shape : [floatCount] };
}

async function fetchCachedBytes(
  url: string,
  cacheName: string,
  onByteProgress?: (loaded: number, total: number) => void
): Promise<Uint8Array> {
  let cache: Cache | null = null;
  if (typeof caches !== 'undefined') {
    try {
      cache = await caches.open(cacheName);
      const hit = await cache.match(url);
      if (hit) {
        const buf = await hit.arrayBuffer();
        onByteProgress?.(buf.byteLength, buf.byteLength);
        return new Uint8Array(buf);
      }
    } catch {
      cache = null;
    }
  }

  const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!res.ok) {
    throw new Error(`Model fetch ${res.status} for ${url}`);
  }
  const total = Number(res.headers.get('content-length')) || 25_000_000;
  let out: Uint8Array;

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        onByteProgress?.(loaded, Math.max(total, loaded));
      }
    }
    out = new Uint8Array(loaded);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
  } else {
    const ab = await res.arrayBuffer();
    out = new Uint8Array(ab);
    onByteProgress?.(out.byteLength, out.byteLength);
  }

  if (cache && out.byteLength > 0) {
    try {
      const copy = new Uint8Array(new ArrayBuffer(out.byteLength));
      copy.set(out);
      await cache.put(
        url,
        new Response(copy.buffer, {
          headers: { 'content-type': 'application/octet-stream' },
        })
      );
    } catch {
      /* quota exceeded — keep running in-memory */
    }
  }
  return out;
}

let kokoroPromise: Promise<import('kokoro-js').KokoroTTS> | null = null;

async function ensureKokoro(
  preferWebGpu: boolean,
  onProgress: (pct: number, detail: string) => void
): Promise<import('kokoro-js').KokoroTTS> {
  if (kokoroPromise) return kokoroPromise;
  kokoroPromise = (async () => {
    const { KokoroTTS, env } = await import('kokoro-js');
    env.wasmPaths = '/onnx/';

    const progressCb = (info: { status?: string; progress?: number; file?: string }) => {
      if (typeof info?.progress === 'number') {
        onProgress(Math.round(info.progress), info.file ?? 'Kokoro-82M');
      }
    };

    const canWebGpu =
      preferWebGpu && typeof navigator !== 'undefined' && 'gpu' in navigator;

    if (canWebGpu) {
      try {
        return await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
          dtype: 'q8',
          device: 'webgpu',
          progress_callback: progressCb,
        });
      } catch {
        // Fallback cleanly to SIMD WASM if adapter rejects FP16/shader pipelines
      }
    }

    return await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: progressCb,
    });
  })().catch(err => {
    kokoroPromise = null;
    throw err;
  });
  return kokoroPromise;
}

interface KittenRuntime {
  session: import('onnxruntime-web/wasm').InferenceSession;
  voices: Map<string, ParsedNpy>;
  aliases: Record<string, string>;
  sampleRate: number;
  tokenizer: (ipa: string, opts?: { truncation?: boolean }) => { input_ids: { data: BigInt64Array | Int32Array } };
  phonemizeFn: (text: string, lang?: string) => Promise<string[]>;
}

let kittenPromise: Promise<KittenRuntime> | null = null;

async function ensureKittenNano(
  onProgress: (pct: number, detail: string) => void
): Promise<KittenRuntime> {
  if (kittenPromise) return kittenPromise;
  kittenPromise = (async () => {
    onProgress(4, 'KittenTTS Nano config');
    const cfgBytes = await fetchCachedBytes(`${KITTEN_BASE_URL}/config.json`, KITTEN_CACHE_NAME);
    const cfg = JSON.parse(new TextDecoder().decode(cfgBytes)) as KittenConfig;
    const modelFile = cfg.model_file || 'kitten_tts_nano_v0_8.onnx';
    const voicesFile = cfg.voices || 'voices.npz';

    const [ort, { AutoTokenizer, env: hfEnv }, { phonemize }] = await Promise.all([
      import('onnxruntime-web/wasm'),
      import('@huggingface/transformers'),
      import('phonemizer'),
    ]);

    ort.env.wasm.wasmPaths = '/onnx/';
    // Keep mobile TBDR single-threaded so iOS WebKit stays well under Jetsam RAM limits!
    ort.env.wasm.numThreads = 1;
    if (hfEnv.backends?.onnx?.wasm) {
      hfEnv.backends.onnx.wasm.wasmPaths = '/onnx/';
    }

    const modelBytes = await fetchCachedBytes(
      `${KITTEN_BASE_URL}/${modelFile}`,
      KITTEN_CACHE_NAME,
      (loaded, total) => {
        const pct = Math.min(84, Math.round(8 + (loaded / Math.max(1, total)) * 76));
        onProgress(pct, 'KittenTTS Nano 25MB');
      }
    );

    const voicesZipBytes = await fetchCachedBytes(
      `${KITTEN_BASE_URL}/${voicesFile}`,
      KITTEN_CACHE_NAME,
      (loaded, total) => {
        const pct = Math.min(94, Math.round(84 + (loaded / Math.max(1, total)) * 10));
        onProgress(pct, 'KittenTTS voices');
      }
    );

    const unzipped = unzipSync(voicesZipBytes);
    const voices = new Map<string, ParsedNpy>();
    for (const [entryName, raw] of Object.entries(unzipped)) {
      const key = entryName.replace(/\.npy$/i, '');
      voices.set(key, parseNpyFloat32(raw));
    }

    const [session, tokenizer] = await Promise.all([
      ort.InferenceSession.create(modelBytes, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      }),
      AutoTokenizer.from_pretrained(KOKORO_MODEL_ID),
    ]);

    onProgress(100, 'KittenTTS Nano ready');
    return {
      session,
      voices,
      aliases: cfg.voice_aliases ?? {},
      sampleRate: cfg.sample_rate ?? 24000,
      tokenizer: tokenizer as unknown as KittenRuntime['tokenizer'],
      phonemizeFn: phonemize,
    };
  })().catch(err => {
    kittenPromise = null;
    throw err;
  });
  return kittenPromise;
}

function selectKittenStyleVector(rt: KittenRuntime, voiceName: string, tokenCount: number): Float32Array {
  const mappedKey = rt.aliases[voiceName] ?? voiceName;
  const parsed =
    rt.voices.get(mappedKey) ??
    rt.voices.get('expr-voice-2-f') ??
    rt.voices.values().next().value;
  if (!parsed) {
    return new Float32Array(256);
  }
  const dim = parsed.shape[parsed.shape.length - 1] || 256;
  if (parsed.data.length <= dim) {
    const vec = new Float32Array(dim);
    vec.set(parsed.data.subarray(0, dim));
    return vec;
  }
  const rows = Math.floor(parsed.data.length / dim);
  const rowIdx = Math.min(Math.max(tokenCount - 2, 0), rows - 1);
  return parsed.data.slice(rowIdx * dim, (rowIdx + 1) * dim);
}

function trimEdgeSilence(pcm: Float32Array, sampleRate: number): Float32Array {
  const threshold = 0.0025;
  const pad = Math.floor(sampleRate * 0.035);
  let start = 0;
  while (start < pcm.length && Math.abs(pcm[start]) < threshold) start++;
  let end = pcm.length - 1;
  while (end > start && Math.abs(pcm[end]) < threshold) end--;
  start = Math.max(0, start - pad);
  end = Math.min(pcm.length, end + pad);
  return end > start ? pcm.slice(start, end) : pcm;
}

async function synthesizeKitten(
  rt: KittenRuntime,
  text: string,
  voice: string,
  speed: number
): Promise<{ pcm: Float32Array; sampleRate: number }> {
  const ort = await import('onnxruntime-web/wasm');
  const ipaLines = await rt.phonemizeFn(text, 'en-us');
  const ipa = ipaLines
    .join(' ')
    .replace(/r/g, 'ɹ')
    .trim();

  const encoded = rt.tokenizer(ipa, { truncation: true });
  const rawIds = encoded.input_ids.data;
  const ids = new BigInt64Array(rawIds.length);
  for (let i = 0; i < rawIds.length; i++) {
    ids[i] = BigInt(rawIds[i]);
  }

  const styleVec = selectKittenStyleVector(rt, voice, ids.length);
  const feeds: Record<string, import('onnxruntime-web/wasm').Tensor> = {};
  for (const inputName of rt.session.inputNames) {
    if (inputName.includes('input') || inputName === 'tokens') {
      feeds[inputName] = new ort.Tensor('int64', ids, [1, ids.length]);
    } else if (inputName.includes('style')) {
      feeds[inputName] = new ort.Tensor('float32', styleVec, [1, styleVec.length]);
    } else if (inputName.includes('speed')) {
      feeds[inputName] = new ort.Tensor('float32', new Float32Array([speed]), [1]);
    }
  }

  const outputs = await rt.session.run(feeds);
  const firstOut = outputs[rt.session.outputNames[0]];
  const rawAudio = firstOut.data as Float32Array;
  const pcm = trimEdgeSilence(new Float32Array(rawAudio), rt.sampleRate);
  return { pcm, sampleRate: rt.sampleRate };
}

interface WorkerPostTarget {
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
  const workerSelf = self as unknown as WorkerPostTarget;
  self.addEventListener('message', async (ev: MessageEvent<WorkerReq>) => {
    const msg = ev.data;
    if (!msg) return;

    const sendProgress = (pct: number, detail: string) => {
      workerSelf.postMessage({ type: 'progress', id: msg.id, tier: msg.tier, progress: pct, detail });
    };

    try {
      if (msg.type === 'warmup') {
        if (msg.tier === 'kokoro-82m-q8') {
          await ensureKokoro(!!msg.preferWebGpu, sendProgress);
        } else {
          await ensureKittenNano(sendProgress);
        }
        workerSelf.postMessage({ type: 'warmed', id: msg.id, tier: msg.tier });
        return;
      }

      if (msg.type === 'synthesize') {
        if (msg.tier === 'kokoro-82m-q8') {
          const tts = await ensureKokoro(!!msg.preferWebGpu, sendProgress);
          const validVoice = (msg.voice in tts.voices ? msg.voice : 'af_heart') as keyof typeof tts.voices;
          const raw = await tts.generate(msg.text, {
            voice: validVoice,
            speed: msg.speed,
          });
          const pcm = new Float32Array(raw.audio);
          const sampleRate = raw.sampling_rate || 24000;
          workerSelf.postMessage(
            { type: 'audio', id: msg.id, tier: msg.tier, pcm, sampleRate },
            [pcm.buffer]
          );
        } else {
          const rt = await ensureKittenNano(sendProgress);
          const { pcm, sampleRate } = await synthesizeKitten(rt, msg.text, msg.voice, msg.speed);
          workerSelf.postMessage(
            { type: 'audio', id: msg.id, tier: msg.tier, pcm, sampleRate },
            [pcm.buffer]
          );
        }
      }
    } catch (err) {
      self.postMessage({
        type: 'error',
        id: msg.id,
        tier: msg.tier,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}
