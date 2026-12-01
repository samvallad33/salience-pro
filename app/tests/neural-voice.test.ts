import { describe, it, expect, vi } from 'vitest';
import {
  selectNeuralVoiceSpec,
  cadenceForRsbScene,
  extractVoiceEnvelope,
  getCustomVoiceEndpoint,
  setCustomVoiceEndpoint,
  STARA_VOICES,
  getSelectedVoiceId,
  setSelectedVoiceId,
  getSelectedVoicePersona,
  splitIntoSpokenSentences,
} from '../src/lib/web/neural-voice';
import { mobileHeart } from '../src/lib/mind/viewport';

describe('Hardware-Split On-Device Neural Voice & Audio-Reactive Heart', () => {
  it('routes desktop high-memory devices to Kokoro-82M q8 with WebGPU preference', () => {
    const desktop = selectNeuralVoiceSpec({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/136.0.0.0',
      deviceMemoryGb: 16,
      maxTouchPoints: 0,
      coarsePointer: false,
      hasWebGpu: true,
    });
    expect(desktop.hardwareClass).toBe('desktop-ultra');
    expect(desktop.tier).toBe('kokoro-82m-q8');
    expect(desktop.preferWebGpu).toBe(true);
    expect(desktop.approxMb).toBe(86);
  });

  it('routes iPhone, Android, iPadOS, and <=4GB devices to KittenTTS Nano v0.8 (~25 MB) for Jetsam safety', () => {
    const iphone = selectNeuralVoiceSpec({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15',
      maxTouchPoints: 5,
      coarsePointer: true,
      hasWebGpu: true,
    });
    expect(iphone.hardwareClass).toBe('mobile-tbdr');
    expect(iphone.tier).toBe('kitten-nano-q8');
    expect(iphone.preferWebGpu).toBe(false);
    expect(iphone.approxMb).toBe(25);

    const ipadDesktopUa = selectNeuralVoiceSpec({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      maxTouchPoints: 5,
      coarsePointer: true,
      hasWebGpu: true,
    });
    expect(ipadDesktopUa.hardwareClass).toBe('mobile-tbdr');
    expect(ipadDesktopUa.tier).toBe('kitten-nano-q8');

    const lowRam = selectNeuralVoiceSpec({
      userAgent: 'Mozilla/5.0 (X11; CrOS x86_64) Chrome/136.0',
      deviceMemoryGb: 4,
      maxTouchPoints: 0,
      coarsePointer: false,
      hasWebGpu: false,
    });
    expect(lowRam.tier).toBe('kitten-nano-q8');
  });

  it('modulates speaking speed, voice persona, and warmth filter across all 5 RSB emotional scenes', () => {
    const embrace = cadenceForRsbScene('embrace');
    const alert = cadenceForRsbScene('alert');
    const timebridge = cadenceForRsbScene('timebridge');
    const eureka = cadenceForRsbScene('eureka');
    const constellation = cadenceForRsbScene('constellation');

    expect(embrace.speed).toBe(0.92);
    expect(embrace.kokoroVoice).toBe('af_heart');
    expect(embrace.kittenVoice).toBe('Bella');

    expect(alert.speed).toBe(1.03);
    expect(alert.kokoroVoice).toBe('af_bella');
    expect(alert.kittenVoice).toBe('Luna');
    expect(alert.warmLowpassHz).toBeGreaterThan(embrace.warmLowpassHz);

    expect(timebridge.speed).toBe(0.94);
    expect(eureka.speed).toBe(1.05);
    expect(constellation.speed).toBe(0.98);
  });

  it('extracts noise-gated RMS and breath/sibilance treble in [0..1] for the Audio-Reactive Cosmic Heart', () => {
    const silence = new Float32Array(256).fill(0.001);
    const silentEnv = extractVoiceEnvelope(silence);
    expect(silentEnv.rms).toBe(0);

    const voiced = new Float32Array(256);
    for (let i = 0; i < voiced.length; i++) {
      voiced[i] = Math.sin((i / 256) * Math.PI * 8) * 0.18;
    }
    const bins = new Uint8Array(128).fill(140);
    const activeEnv = extractVoiceEnvelope(voiced, bins);
    expect(activeEnv.rms).toBeGreaterThan(0.45);
    expect(activeEnv.rms).toBeLessThanOrEqual(1);
    expect(activeEnv.treble).toBeGreaterThan(0.5);
    expect(activeEnv.treble).toBeLessThanOrEqual(1);
  });

  it('keeps mobile composing Heart compact and centered so orbiting memory orbs remain visible', () => {
    const h = mobileHeart(390, 844, 340, true);
    expect(h.x).toBe(195);
    expect(h.unit).toBeLessThanOrEqual(340 * 0.69);
    expect(h.y).toBeGreaterThan(100);
    expect(h.y).toBeLessThan(260);
  });

  it('exposes curated natural neural voices, persists selection, and splits replies cleanly for streaming', () => {
    expect(STARA_VOICES.length).toBeGreaterThanOrEqual(8);
    expect(STARA_VOICES.map(v => v.id)).toContain('heart');
    expect(STARA_VOICES.map(v => v.id)).toContain('emma');
    expect(STARA_VOICES.map(v => v.id)).toContain('michael');

    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    try {
      expect(getSelectedVoiceId()).toBe('heart');
      setSelectedVoiceId('nicole');
      expect(getSelectedVoiceId()).toBe('nicole');
      expect(getSelectedVoicePersona().kokoroVoice).toBe('af_nicole');
    } finally {
      vi.unstubAllGlobals();
    }

    const sentences = splitIntoSpokenSentences(
      '✦ Hold on before you order Thai tonight — Maya has a severe peanut allergy from last summer! Let us pick something safe that she actually loves instead. Want me to suggest three nut-free spots nearby?'
    );
    expect(sentences.length).toBeGreaterThanOrEqual(2);
    expect(sentences[0]).not.toContain('✦');
  });

  it('persists and clears optional stateless studio voice endpoint cleanly', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    try {
      expect(getCustomVoiceEndpoint()).toBeNull();
      setCustomVoiceEndpoint('https://voice.example/v1/audio/speech', 'orpheus-3b');
      expect(getCustomVoiceEndpoint()).toEqual({
        url: 'https://voice.example/v1/audio/speech',
        model: 'orpheus-3b',
      });
      setCustomVoiceEndpoint('');
      expect(getCustomVoiceEndpoint()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
