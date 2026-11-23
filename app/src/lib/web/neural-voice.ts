// Stara Hardware-Split On-Device Neural Voice + RSB Emotion Cadence + Audio-Reactive Heart.
// Desktop (`desktop-ultra`): Kokoro-82M v1.0 int8 ONNX (~86 MB, WebGPU + WASM fallback, af_heart / af_bella)
// Mobile  (`mobile-tbdr`)  : KittenTTS Nano v0.8 int8 ONNX (~25 MB, iOS/Android Jetsam-safe WASM, Bella / Luna)
// Optional Stateless Pro Endpoint: Orpheus 3B / Chatterbox / Workers AI OpenAI-compatible /v1/audio/speech.

import type { RsbSceneMode } from '../mind/rsb-director';
import { mind } from '../mind/bus';
import { unlockSpeechOnGesture } from './speech-pico';
import type { NeuralTierId } from './neural-tts-worker';

export interface VoiceHardwareProbe {
  userAgent?: string;
  deviceMemoryGb?: number;
  maxTouchPoints?: number;
  coarsePointer?: boolean;
  hasWebGpu?: boolean;
}

export interface NeuralVoiceSpec {
  hardwareClass: 'desktop-ultra' | 'mobile-tbdr';
  tier: NeuralTierId;
  modelLabel: string;
  approxMb: number;
  preferWebGpu: boolean;
}

export interface RsbVoiceCadence {
  mode: RsbSceneMode;
  speed: number;
  kokoroVoice: 'af_heart' | 'af_bella';
  kittenVoice: 'Bella' | 'Luna';
  warmLowpassHz: number;
  pitchFallback: number;
}

export interface VoiceEnvelope {
  rms: number;
  treble: number;
}

const ENDPOINT_KEY = 'stara.voice.endpoint';
const ENDPOINT_MODEL_KEY = 'stara.voice.endpoint.model';
const WARMED_TIER_KEY = 'stara.voice.neural.warmed';

/**
 * Hardware-split neural TTS tier selector matching `graphics-tier.ts`:
 * - Mobile / iOS / Android / <= 4 GB RAM -> KittenTTS Nano v0.8 (~25 MB int8 ONNX)
 * - Desktop / >= 8 GB or non-mobile -> Kokoro-82M v1.0 (~86 MB int8 ONNX, WebGPU + WASM)
 */
export function selectNeuralVoiceSpec(probe?: VoiceHardwareProbe): NeuralVoiceSpec {
  const ua =
    probe?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  const mem =
    probe?.deviceMemoryGb ??
    (typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined);
  const touch =
    probe?.maxTouchPoints ??
    (typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0);
  const coarse =
    probe?.coarsePointer ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false);
  const hasWebGpu =
    probe?.hasWebGpu ??
    (typeof navigator !== 'undefined' && 'gpu' in navigator);

  const isMobileUa = /iPhone|iPad|iPod|Android|Mobile/i.test(ua);
  const isIpadDesktopMode = /Macintosh/i.test(ua) && touch > 1;
  const isLowMem = typeof mem === 'number' && mem > 0 && mem <= 4;

  if (isMobileUa || isIpadDesktopMode || (coarse && touch > 0) || isLowMem) {
    return {
      hardwareClass: 'mobile-tbdr',
      tier: 'kitten-nano-q8',
      modelLabel: 'KittenTTS Nano v0.8 (int8 · 25 MB)',
      approxMb: 25,
      preferWebGpu: false,
    };
  }

  return {
    hardwareClass: 'desktop-ultra',
    tier: 'kokoro-82m-q8',
    modelLabel: 'Kokoro-82M v1.0 (int8 · WebGPU/WASM)',
    approxMb: 86,
    preferWebGpu: hasWebGpu,
  };
}

/**
 * RSB Emotion-Modulated Cadence:
 * Adjusts speaking rate, speaker timbre (`af_heart` vs `af_bella` / `Bella` vs `Luna`),
 * and BiquadFilter warmth per structural RSB scene BEFORE Stara speaks.
 */
export function cadenceForRsbScene(mode: RsbSceneMode = 'embrace'): RsbVoiceCadence {
  switch (mode) {
    case 'embrace':
      return {
        mode: 'embrace',
        speed: 0.92,
        kokoroVoice: 'af_heart',
        kittenVoice: 'Bella',
        warmLowpassHz: 6600,
        pitchFallback: 0.98,
      };
    case 'alert':
      return {
        mode: 'alert',
        speed: 1.03,
        kokoroVoice: 'af_bella',
        kittenVoice: 'Luna',
        warmLowpassHz: 11500,
        pitchFallback: 1.0,
      };
    case 'timebridge':
      return {
        mode: 'timebridge',
        speed: 0.94,
        kokoroVoice: 'af_heart',
        kittenVoice: 'Bella',
        warmLowpassHz: 7200,
        pitchFallback: 0.99,
      };
    case 'eureka':
      return {
        mode: 'eureka',
        speed: 1.05,
        kokoroVoice: 'af_heart',
        kittenVoice: 'Luna',
        warmLowpassHz: 12500,
        pitchFallback: 1.04,
      };
    case 'constellation':
    default:
      return {
        mode: 'constellation',
        speed: 0.98,
        kokoroVoice: 'af_heart',
        kittenVoice: 'Bella',
        warmLowpassHz: 9400,
        pitchFallback: 1.01,
      };
  }
}

/**
 * Computes normalized [0..1] vocal energy (RMS) and breath/sibilance shimmer (treble)
 * from WebAudio AnalyserNode buffers to drive `mind.engine.setVoiceEnvelope(rms, treble)`.
 */
export function extractVoiceEnvelope(
  timeDomain: Float32Array,
  freqBins?: Uint8Array
): VoiceEnvelope {
  if (!timeDomain.length) return { rms: 0, treble: 0 };

  let sumSq = 0;
  for (let i = 0; i < timeDomain.length; i++) {
    const s = timeDomain[i];
    sumSq += s * s;
  }
  const rawRms = Math.sqrt(sumSq / timeDomain.length);
  // Speech PCM typically sits around 0.04–0.24 RMS; map smoothly into [0..1] with noise gate
  const gatedRms = rawRms < 0.006 ? 0 : (rawRms - 0.006) * 4.6;
  const rms = Math.max(0, Math.min(1, gatedRms));

  let treble = rms * 0.45;
  if (freqBins && freqBins.length >= 16) {
    const start = Math.floor(freqBins.length * 0.32);
    const end = Math.min(freqBins.length, Math.floor(freqBins.length * 0.82));
    let hiSum = 0;
    const count = Math.max(1, end - start);
    for (let i = start; i < end; i++) {
      hiSum += freqBins[i];
    }
    treble = Math.max(0, Math.min(1, hiSum / (count * 195)));
  }

  return { rms, treble };
}

export function getCustomVoiceEndpoint(): { url: string; model: string } | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const url = (localStorage.getItem(ENDPOINT_KEY) || '').trim();
    if (!url) return null;
    const model = (localStorage.getItem(ENDPOINT_MODEL_KEY) || 'orpheus-3b').trim();
    return { url, model };
  } catch {
    return null;
  }
}

export function setCustomVoiceEndpoint(url: string, model = 'orpheus-3b'): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const clean = url.trim();
    if (!clean) {
      localStorage.removeItem(ENDPOINT_KEY);
      localStorage.removeItem(ENDPOINT_MODEL_KEY);
    } else {
      localStorage.setItem(ENDPOINT_KEY, clean);
      localStorage.setItem(ENDPOINT_MODEL_KEY, model.trim() || 'orpheus-3b');
    }
  } catch {
    /* ignore storage restrictions */
  }
}

export function isNeuralVoiceWarmed(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    const spec = selectNeuralVoiceSpec();
    return localStorage.getItem(WARMED_TIER_KEY) === spec.tier;
  } catch {
    return false;
  }
}

function markNeuralVoiceWarmed(tier: NeuralTierId): void {
  try {
    localStorage.setItem(WARMED_TIER_KEY, tier);
  } catch {
    /* ignore */
  }
}

type WebAudioWin = Window & { webkitAudioContext?: typeof AudioContext };

let voiceAudioCtx: AudioContext | null = null;
let activeStopFn: (() => void) | null = null;
let ttsWorker: Worker | null = null;
let reqSeq = 0;

interface PendingWorkerJob {
  resolve: (res: { pcm: Float32Array; sampleRate: number } | null) => void;
  reject: (err: Error) => void;
  onProgress?: (pct: number, detail: string) => void;
}

const pendingJobs = new Map<number, PendingWorkerJob>();

function getOrCreateVoiceAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (voiceAudioCtx && voiceAudioCtx.state !== 'closed') return voiceAudioCtx;
  const Ctor = window.AudioContext ?? (window as WebAudioWin).webkitAudioContext;
  if (!Ctor) return null;
  voiceAudioCtx = new Ctor();
  return voiceAudioCtx;
}

/**
 * Call synchronously inside click / tap gesture handlers so iOS Safari unlocks
 * both WebAudio AND fallback Web Speech synthesis immediately.
 */
export function primeStaraVoiceAudio(): void {
  unlockSpeechOnGesture();
  try {
    const ctx = getOrCreateVoiceAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const silent = ctx.createBuffer(1, 1, 24000);
    const src = ctx.createBufferSource();
    src.buffer = silent;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    /* ignore */
  }
}

function getOrSpawnWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (ttsWorker) return ttsWorker;
  try {
    ttsWorker = new Worker(new URL('./neural-tts-worker.ts', import.meta.url), {
      type: 'module',
    });
    ttsWorker.addEventListener('message', ev => {
      const msg = ev.data;
      if (!msg || typeof msg.id !== 'number') return;
      const job = pendingJobs.get(msg.id);
      if (!job) return;

      if (msg.type === 'progress') {
        job.onProgress?.(msg.progress ?? 0, msg.detail ?? '');
        return;
      }
      if (msg.type === 'warmed') {
        pendingJobs.delete(msg.id);
        markNeuralVoiceWarmed(msg.tier);
        job.resolve(null);
        return;
      }
      if (msg.type === 'audio') {
        pendingJobs.delete(msg.id);
        markNeuralVoiceWarmed(msg.tier);
        job.resolve({ pcm: msg.pcm as Float32Array, sampleRate: msg.sampleRate || 24000 });
        return;
      }
      if (msg.type === 'error') {
        pendingJobs.delete(msg.id);
        job.reject(new Error(msg.error || 'Neural TTS synthesis error'));
      }
    });
    return ttsWorker;
  } catch {
    return null;
  }
}

export async function warmupNeuralVoice(
  onProgress?: (pct: number, detail: string) => void
): Promise<boolean> {
  const w = getOrSpawnWorker();
  if (!w) return false;
  const spec = selectNeuralVoiceSpec();
  const id = ++reqSeq;
  return new Promise<boolean>(resolve => {
    pendingJobs.set(id, {
      onProgress,
      resolve: () => resolve(true),
      reject: () => resolve(false),
    });
    w.postMessage({
      type: 'warmup',
      id,
      tier: spec.tier,
      preferWebGpu: spec.preferWebGpu,
    });
  });
}

export function stopStaraVoice(): void {
  if (activeStopFn) {
    const fn = activeStopFn;
    activeStopFn = null;
    fn();
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
  mind.engine?.setVoiceEnvelope(0, 0);
}

function playAudioBufferReactive(
  ctx: AudioContext,
  audioBuf: AudioBuffer,
  cadence: RsbVoiceCadence,
  onDone: () => void
): () => void {
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const src = ctx.createBufferSource();
  src.buffer = audioBuf;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cadence.warmLowpassHz, ctx.currentTime);
  filter.Q.setValueAtTime(0.7, ctx.currentTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.96, ctx.currentTime);

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.72;

  src.connect(filter);
  filter.connect(gain);
  gain.connect(analyser);
  analyser.connect(ctx.destination);

  const timeBuf = new Float32Array(analyser.fftSize);
  const freqBuf = new Uint8Array(analyser.frequencyBinCount);
  let rafId = 0;
  let ended = false;

  const pumpEnvelope = () => {
    if (ended) return;
    analyser.getFloatTimeDomainData(timeBuf);
    analyser.getByteFrequencyData(freqBuf);
    const env = extractVoiceEnvelope(timeBuf, freqBuf);
    mind.engine?.setVoiceEnvelope(env.rms, env.treble);
    rafId = requestAnimationFrame(pumpEnvelope);
  };

  const cleanup = () => {
    if (ended) return;
    ended = true;
    if (rafId) cancelAnimationFrame(rafId);
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
    try {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
      analyser.disconnect();
    } catch {
      /* ignore */
    }
    mind.engine?.setVoiceEnvelope(0, 0);
    onDone();
  };

  src.onended = cleanup;
  src.start(0);
  rafId = requestAnimationFrame(pumpEnvelope);
  return cleanup;
}

function playFallbackWebSpeechReactive(
  text: string,
  cadence: RsbVoiceCadence,
  onDone: () => void
): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onDone();
    return () => {};
  }
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = cadence.speed;
  u.pitch = cadence.pitchFallback;
  try {
    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find(v => /samantha|ava|siri|natural|aria|google us english/i.test(v.name) && v.lang.startsWith('en')) ??
      voices.find(v => v.lang.startsWith('en'));
    if (preferred) u.voice = preferred;
  } catch {
    /* ignore */
  }

  let ended = false;
  let rafId = 0;
  const startedAt = performance.now();

  // Syllabic prosody envelope so the Cosmic Heart still shimmers organically during cold-cache warm-up
  const pumpSyllables = () => {
    if (ended) return;
    const t = (performance.now() - startedAt) * 0.001;
    const syl = Math.max(0, Math.sin(t * 15.5 * cadence.speed) * 0.55 + Math.sin(t * 6.3) * 0.35);
    const breath = Math.max(0, Math.sin(t * 23.0) * 0.45);
    mind.engine?.setVoiceEnvelope(Math.min(0.82, syl), Math.min(0.7, breath));
    rafId = requestAnimationFrame(pumpSyllables);
  };

  const cleanup = () => {
    if (ended) return;
    ended = true;
    if (rafId) cancelAnimationFrame(rafId);
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
    mind.engine?.setVoiceEnvelope(0, 0);
    onDone();
  };

  u.onend = cleanup;
  u.onerror = cleanup;
  window.speechSynthesis.speak(u);
  rafId = requestAnimationFrame(pumpSyllables);
  return cleanup;
}

export interface SpeakStaraOptions {
  rsbMode?: RsbSceneMode;
  onProgress?: (pct: number, detail: string) => void;
  onStart?: (engineUsed: 'neural' | 'endpoint' | 'speech-fallback') => void;
  onEnd?: () => void;
}

/**
 * Speaks `text` with Stara's Hardware-Split Neural Voice (Kokoro-82M on desktop,
 * KittenTTS Nano on mobile TBDR, or stateless studio endpoint if configured),
 * modulated by RSB emotional cadence and streaming live audio-reactive pulses into
 * the Cosmic Heart.
 */
export async function speakWithStaraVoice(
  text: string,
  opts: SpeakStaraOptions = {}
): Promise<void> {
  const clean = text.trim();
  if (!clean) {
    opts.onEnd?.();
    return;
  }

  stopStaraVoice();
  const cadence = cadenceForRsbScene(opts.rsbMode ?? 'embrace');
  const ctx = getOrCreateVoiceAudioCtx();
  let cancelled = false;

  activeStopFn = () => {
    cancelled = true;
  };

  // 1. Optional Stateless Studio Endpoint (Orpheus 3B / Chatterbox / OpenAI-compatible /v1/audio/speech)
  const customEndpoint = getCustomVoiceEndpoint();
  if (customEndpoint && ctx) {
    try {
      const res = await fetch(customEndpoint.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: customEndpoint.model,
          input: clean,
          voice: cadence.kokoroVoice,
          speed: cadence.speed,
          response_format: 'wav',
        }),
      });
      if (res.ok && !cancelled) {
        const ab = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(ab.slice(0));
        if (!cancelled) {
          opts.onStart?.('endpoint');
          activeStopFn = playAudioBufferReactive(ctx, decoded, cadence, () => {
            activeStopFn = null;
            opts.onEnd?.();
          });
          return;
        }
      }
    } catch {
      // Fall through cleanly to on-device neural synthesis
    }
  }

  // 2. On-Device Hardware-Split Neural Synthesis (Kokoro-82M q8 / KittenTTS Nano q8)
  const worker = getOrSpawnWorker();
  if (worker && ctx) {
    const spec = selectNeuralVoiceSpec();
    const id = ++reqSeq;
    const voice = spec.tier === 'kokoro-82m-q8' ? cadence.kokoroVoice : cadence.kittenVoice;
    const alreadyWarmed = isNeuralVoiceWarmed();

    const synthPromise = new Promise<{ pcm: Float32Array; sampleRate: number } | null>(
      (resolve, reject) => {
        pendingJobs.set(id, {
          onProgress: opts.onProgress,
          resolve,
          reject,
        });
        worker.postMessage({
          type: 'synthesize',
          id,
          tier: spec.tier,
          text: clean,
          voice,
          speed: cadence.speed,
          preferWebGpu: spec.preferWebGpu,
        });
      }
    );

    try {
      // If weights are not yet cached and download takes > 2.4s on cold cellular/Wi-Fi,
      // speak immediately via syllabic-reactive fallback while weights finish caching in background!
      const result = alreadyWarmed
        ? await synthPromise
        : await Promise.race([
            synthPromise,
            new Promise<'cold-timeout'>(r => setTimeout(() => r('cold-timeout'), 2400)),
          ]);

      if (cancelled) return;

      if (result && result !== 'cold-timeout' && result.pcm.length > 0) {
        const audioBuf = ctx.createBuffer(1, result.pcm.length, result.sampleRate);
        audioBuf.getChannelData(0).set(result.pcm);
        opts.onStart?.('neural');
        activeStopFn = playAudioBufferReactive(ctx, audioBuf, cadence, () => {
          activeStopFn = null;
          opts.onEnd?.();
        });
        return;
      }

      if (result === 'cold-timeout') {
        // Keep synthPromise alive in background so CacheStorage finishes warming!
        void synthPromise.catch(() => {});
      }
    } catch {
      // Fall through to reactive Web Speech fallback
    }
  }

  if (cancelled) return;
  opts.onStart?.('speech-fallback');
  activeStopFn = playFallbackWebSpeechReactive(clean, cadence, () => {
    activeStopFn = null;
    opts.onEnd?.();
  });
}
