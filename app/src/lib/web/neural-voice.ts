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

export interface StaraVoicePersona {
  id: string;
  name: string;
  vibe: string;
  accent: 'US' | 'UK';
  gender: 'female' | 'male';
  kokoroVoice: string;
  kittenVoice: string;
  baseSpeed: number;
  warmthHz: number;
}

/**
 * Curated studio-grade neural voices (Kokoro-82M v1.0 on desktop, KittenTTS Nano on mobile).
 * Every voice is selected strictly from the highest-naturalness tier — zero robotic voices.
 */
// hardcode-scan: protocol (Kokoro-82M v1.0 and KittenTTS Nano voice registry IDs)
export const STARA_VOICES: readonly StaraVoicePersona[] = Object.freeze([
  { id: 'heart', name: 'Heart', vibe: 'Warm & intimate', accent: 'US', gender: 'female', kokoroVoice: 'af_heart', kittenVoice: 'Bella', baseSpeed: 0.97, warmthHz: 8800 },
  { id: 'bella', name: 'Bella', vibe: 'Bright & expressive', accent: 'US', gender: 'female', kokoroVoice: 'af_bella', kittenVoice: 'Luna', baseSpeed: 1.0, warmthHz: 10200 },
  { id: 'nicole', name: 'Nicole', vibe: 'Soft late-night whisper', accent: 'US', gender: 'female', kokoroVoice: 'af_nicole', kittenVoice: 'Bella', baseSpeed: 0.94, warmthHz: 7400 },
  { id: 'sarah', name: 'Sarah', vibe: 'Clear & grounded', accent: 'US', gender: 'female', kokoroVoice: 'af_sarah', kittenVoice: 'Luna', baseSpeed: 0.99, warmthHz: 9600 },
  { id: 'emma', name: 'Emma', vibe: 'Warm British poise', accent: 'UK', gender: 'female', kokoroVoice: 'bf_emma', kittenVoice: 'Bella', baseSpeed: 0.96, warmthHz: 9200 },
  { id: 'michael', name: 'Michael', vibe: 'Warm & steady', accent: 'US', gender: 'male', kokoroVoice: 'am_michael', kittenVoice: 'Bruno', baseSpeed: 0.98, warmthHz: 8200 },
  { id: 'fenrir', name: 'Fenrir', vibe: 'Deep & resonant', accent: 'US', gender: 'male', kokoroVoice: 'am_fenrir', kittenVoice: 'Hugo', baseSpeed: 0.95, warmthHz: 7600 },
  { id: 'fable', name: 'Fable', vibe: 'British storyteller', accent: 'UK', gender: 'male', kokoroVoice: 'bm_fable', kittenVoice: 'Leo', baseSpeed: 0.96, warmthHz: 8600 },
]);

const ENDPOINT_KEY = 'stara.voice.endpoint';
const ENDPOINT_MODEL_KEY = 'stara.voice.endpoint.model';
const WARMED_TIER_KEY = 'stara.voice.neural.warmed';
const SELECTED_VOICE_KEY = 'stara.voice.persona.v1';

export function getSelectedVoiceId(): string {
  if (typeof localStorage === 'undefined') return 'heart';
  try {
    const saved = localStorage.getItem(SELECTED_VOICE_KEY);
    if (saved && STARA_VOICES.some(v => v.id === saved)) return saved;
  } catch {
    /* ignore */
  }
  return 'heart';
}

export function setSelectedVoiceId(id: string): StaraVoicePersona {
  const persona = STARA_VOICES.find(v => v.id === id) ?? STARA_VOICES[0];
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SELECTED_VOICE_KEY, persona.id);
    }
  } catch {
    /* ignore */
  }
  return persona;
}

export function getSelectedVoicePersona(overrideId?: string): StaraVoicePersona {
  const id = overrideId ?? getSelectedVoiceId();
  return STARA_VOICES.find(v => v.id === id) ?? STARA_VOICES[0];
}

/** Clean markdown/symbols and split long replies into natural spoken sentences for low-latency streaming. */
export function splitIntoSpokenSentences(raw: string): string[] {
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[✦◈↳→←•*_`#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];
  if (cleaned.length <= 130) return [cleaned];

  const parts = cleaned.match(/[^.!?…]+(?:[.!?…]+|$)/g) ?? [cleaned];
  const merged: string[] = [];
  for (const part of parts) {
    const s = part.trim();
    if (!s) continue;
    if (merged.length > 0 && merged[merged.length - 1].length < 36 && merged[merged.length - 1].length + s.length < 150) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${s}`;
    } else {
      merged.push(s);
    }
  }
  return merged.length ? merged : [cleaned];
}

function applySoftEdges(pcm: Float32Array, sampleRate: number): Float32Array {
  const fade = Math.min(Math.floor(sampleRate * 0.014), Math.floor(pcm.length / 4));
  if (fade <= 1) return pcm;
  const out = new Float32Array(pcm);
  for (let i = 0; i < fade; i++) {
    const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
    out[i] *= g;
    out[out.length - 1 - i] *= g;
  }
  return out;
}

/** Subtle studio-warm harmonic breath right before an RSB memory awakening speaks. */
function playRsbVoiceBreath(ctx: AudioContext, mode: RsbSceneMode): void {
  try {
    const now = ctx.currentTime;
    const freqs = mode === 'alert' ? [523.25, 659.25] : mode === 'eureka' ? [587.33, 880] : [392.0, 587.33];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqs[i], now + i * 0.035);
      gain.gain.setValueAtTime(0.0001, now + i * 0.035);
      gain.gain.exponentialRampToValueAtTime(0.035, now + i * 0.035 + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.035 + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.035);
      osc.stop(now + i * 0.035 + 0.36);
    }
  } catch {
    /* non-critical shimmer */
  }
}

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
  rsbAwakened?: boolean;
  voiceId?: string;
  onProgress?: (pct: number, detail: string) => void;
  onStart?: (engineUsed: 'neural' | 'endpoint' | 'speech-fallback') => void;
  onEnd?: () => void;
  onError?: (reason: string) => void;
}

/**
 * Speaks `text` with Stara's curated On-Device Neural Voice (Kokoro-82M on desktop,
 * KittenTTS Nano on mobile TBDR, or stateless studio endpoint if configured).
 * Sentence-streamed for fast first-word playback, modulated by RSB emotional cadence,
 * and piped live into the 3D Cosmic Heart. NEVER falls back to robotic OS speechSynthesis.
 */
export async function speakWithStaraVoice(
  text: string,
  opts: SpeakStaraOptions = {}
): Promise<void> {
  const sentences = splitIntoSpokenSentences(text);
  if (!sentences.length) {
    opts.onEnd?.();
    return;
  }

  stopStaraVoice();
  const baseCadence = cadenceForRsbScene(opts.rsbMode ?? 'embrace');
  const persona = getSelectedVoicePersona(opts.voiceId);
  const speedShift = baseCadence.speed - 0.98;
  const effectiveSpeed = Math.max(0.84, Math.min(1.12, Number((persona.baseSpeed + speedShift).toFixed(2))));
  const effectiveCadence: RsbVoiceCadence = {
    ...baseCadence,
    speed: effectiveSpeed,
    warmLowpassHz: Math.round((persona.warmthHz + baseCadence.warmLowpassHz) / 2),
  };

  const ctx = getOrCreateVoiceAudioCtx();
  let cancelled = false;
  let stopPlayback: (() => void) | null = null;

  activeStopFn = () => {
    cancelled = true;
    stopPlayback?.();
    stopPlayback = null;
  };

  const fullClean = sentences.join(' ');

  // 1. Optional Stateless Studio Endpoint (Orpheus 3B / Chatterbox / OpenAI-compatible /v1/audio/speech)
  const customEndpoint = getCustomVoiceEndpoint();
  if (customEndpoint && ctx) {
    try {
      const res = await fetch(customEndpoint.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: customEndpoint.model,
          input: fullClean,
          voice: persona.kokoroVoice,
          speed: effectiveCadence.speed,
          response_format: 'wav',
        }),
      });
      if (res.ok && !cancelled) {
        const ab = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(ab.slice(0));
        if (!cancelled) {
          if (opts.rsbAwakened) playRsbVoiceBreath(ctx, effectiveCadence.mode);
          opts.onStart?.('endpoint');
          await new Promise<void>(resolve => {
            stopPlayback = playAudioBufferReactive(ctx, decoded, effectiveCadence, () => {
              stopPlayback = null;
              resolve();
            });
          });
          if (!cancelled) {
            activeStopFn = null;
            opts.onEnd?.();
          }
          return;
        }
      }
    } catch {
      // Fall through cleanly to on-device neural synthesis
    }
  }

  // 2. Sentence-Streamed On-Device Neural Synthesis (Kokoro-82M q8 / KittenTTS Nano q8)
  const worker = getOrSpawnWorker();
  if (worker && ctx) {
    const spec = selectNeuralVoiceSpec();
    const voice = spec.tier === 'kokoro-82m-q8' ? persona.kokoroVoice : persona.kittenVoice;

    const synthSentence = (sentence: string) =>
      new Promise<{ pcm: Float32Array; sampleRate: number } | null>((resolve, reject) => {
        const id = ++reqSeq;
        pendingJobs.set(id, {
          onProgress: opts.onProgress,
          resolve,
          reject,
        });
        worker.postMessage({
          type: 'synthesize',
          id,
          tier: spec.tier,
          text: sentence,
          voice,
          speed: effectiveCadence.speed,
          preferWebGpu: spec.preferWebGpu,
        });
      });

    try {
      let started = false;
      let nextPromise: Promise<{ pcm: Float32Array; sampleRate: number } | null> | null = synthSentence(sentences[0]);

      for (let i = 0; i < sentences.length; i++) {
        if (cancelled) return;
        const currentPromise = nextPromise ?? synthSentence(sentences[i]);
        // Pre-synthesize the next sentence in parallel while the current sentence plays!
        nextPromise = i + 1 < sentences.length ? synthSentence(sentences[i + 1]) : null;

        const result = await currentPromise;
        if (cancelled) return;
        if (!result || result.pcm.length === 0) continue;

        const smoothPcm = applySoftEdges(result.pcm, result.sampleRate);
        const audioBuf = ctx.createBuffer(1, smoothPcm.length, result.sampleRate);
        audioBuf.getChannelData(0).set(smoothPcm);

        if (!started) {
          started = true;
          if (opts.rsbAwakened) playRsbVoiceBreath(ctx, effectiveCadence.mode);
          opts.onStart?.('neural');
        }

        await new Promise<void>(resolve => {
          stopPlayback = playAudioBufferReactive(ctx, audioBuf, effectiveCadence, () => {
            stopPlayback = null;
            resolve();
          });
        });
      }

      if (!cancelled) {
        activeStopFn = null;
        opts.onEnd?.();
      }
      return;
    } catch (err) {
      if (!cancelled) {
        activeStopFn = null;
        opts.onError?.(err instanceof Error ? err.message : 'Neural voice could not start right now.');
        opts.onEnd?.();
      }
      return;
    }
  }

  if (cancelled) return;
  activeStopFn = null;
  opts.onError?.('On-device neural voice requires Web Audio & Web Workers in this browser.');
  opts.onEnd?.();
}

export function previewStaraVoice(
  voiceId: string,
  opts?: Omit<SpeakStaraOptions, 'voiceId'>
): Promise<void> {
  const persona = getSelectedVoicePersona(voiceId);
  return speakWithStaraVoice(
    `Hi, I’m ${persona.name}. When something from your past suddenly matters today, I’ll light it up before you miss a beat.`,
    { ...opts, voiceId: persona.id, rsbMode: 'embrace', rsbAwakened: true }
  );
}
