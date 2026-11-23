// Kitten-TTS-2 Pico (4.00 MB, 24 kHz, CPU-only) + Airplane-Mode Voice Output.
// Streams and caches the 4.0 MB Pico voice pack in OPFS via the dedicated sync worker
// (100% compatible with iOS Safari, which lacks main-thread createWritable()), with
// gesture-unlocked Web Speech API fallback so Stara speaks aloud on iPhone & Chrome.

import { loadVoicePackBinary, saveVoicePackBinary } from './opfs-wal';
import type { RsbSceneMode } from '../mind/rsb-director';

const PICO_PACK_BYTES = 4_000_000;
const VOICE_ENABLED_KEY = 'stara.voice.speak.enabled';

let picoReady = false;
let picoDownloading = false;
let speechUnlocked = false;
let cachedVoices: SpeechSynthesisVoice[] = [];

function refreshVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  try {
    const list = window.speechSynthesis.getVoices();
    if (list.length > 0) cachedVoices = list;
  } catch {}
  return cachedVoices;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  try {
    refreshVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
  } catch {}
}

/**
 * iOS Safari requires speechSynthesis.speak() to be triggered synchronously inside a
 * user gesture at least once before async replies can speak aloud. Call this inside
 * pointerdown / click / keydown handlers.
 */
export function unlockSpeechOnGesture(): void {
  if (speechUnlocked || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  speechUnlocked = true;
  try {
    refreshVoices();
    const silent = new SpeechSynthesisUtterance('');
    silent.volume = 0;
    silent.rate = 1;
    window.speechSynthesis.speak(silent);
  } catch {
    speechUnlocked = false;
  }
}

export function isVoiceSpeechEnabled(): boolean {
  try {
    return localStorage.getItem(VOICE_ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setVoiceSpeechEnabled(enabled: boolean): void {
  if (enabled) unlockSpeechOnGesture();
  try {
    localStorage.setItem(VOICE_ENABLED_KEY, enabled ? '1' : '0');
  } catch {}
}

export async function isKittenPicoCached(): Promise<boolean> {
  if (picoReady) return true;
  const cached = await loadVoicePackBinary();
  if (cached && cached.byteLength > 0) {
    picoReady = true;
    return true;
  }
  return false;
}

export async function downloadKittenPicoPack(
  onProgress?: (loaded: number, total: number) => void
): Promise<boolean> {
  if (picoDownloading) return false;
  picoDownloading = true;
  try {
    const res = await fetch('/data/voice/kitten-tts-2-pico.bin').catch(() => null);
    if (!res?.ok) return false;

    const total = Number(res.headers.get('content-length')) || PICO_PACK_BYTES;
    let bytes: Uint8Array;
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
          onProgress?.(loaded, total);
        }
      }
      bytes = new Uint8Array(loaded);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
    } else {
      bytes = new Uint8Array(await res.arrayBuffer());
      onProgress?.(bytes.byteLength, Math.max(total, bytes.byteLength));
    }

    if (bytes.byteLength === 0) return false;
    // Write via dedicated sync OPFS worker — works identically on iOS Safari & Chrome.
    const saved = await saveVoicePackBinary(bytes);
    if (saved) {
      picoReady = true;
      return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    picoDownloading = false;
  }
}

export function speakOfflineReply(text: string, rsbMode?: RsbSceneMode): void {
  if (!text.trim() || !isVoiceSpeechEnabled()) return;
  if (typeof window === 'undefined') return;
  const hasRealAudioWorker =
    typeof Worker !== 'undefined' &&
    Boolean(window.AudioContext || (window as Window & { webkitAudioContext?: unknown }).webkitAudioContext);
  if (hasRealAudioWorker) {
    void import('./neural-voice').then(m => m.speakWithStaraVoice(text, { rsbMode })).catch(() => {});
    return;
  }
  if (!('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 0.98;
    utter.pitch = 1.02;
    const voices = refreshVoices();
    const preferred =
      voices.find(v => /samantha|ava|siri|natural|aria|google us english/i.test(v.name) && v.lang.startsWith('en')) ??
      voices.find(v => v.lang.startsWith('en'));
    if (preferred) utter.voice = preferred;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors in restricted contexts
  }
}
