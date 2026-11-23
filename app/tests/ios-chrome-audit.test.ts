import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { WEBGL_SHADER_SOURCES } from '../src/lib/mind/webgl';
import {
  normalizePrfOutput,
  encryptVaultBytes,
  decryptVaultBytes,
  enrollBiometricVault,
  lockBiometricVault,
  removeBiometricVault
} from '../src/lib/web/vault-prf';
import { unlockSpeechOnGesture, setVoiceSpeechEnabled, speakOfflineReply } from '../src/lib/web/speech-pico';
import { CinemaSoundtrack } from '../../packages/vestige-dashboard/src/lib/graph/cinema/soundtrack';
import { FallbackCinemaCanvas } from '../../packages/vestige-dashboard/src/lib/graph/cinema/fallback-canvas';
import {
  selectRsbScene,
  playRsbSceneAudio,
  primeRsbAudio,
  resetRsbAudio,
  rsbImportanceOf,
  RSB_MODES,
  RSB_SCENE_META,
  RSB_TIMING
} from '../src/lib/mind/rsb-director';
import { COMPOSITE as WGSL_COMPOSITE } from '../src/lib/mind/shaders';
import { rsbSwarm } from '../src/lib/mind/flight';

describe('Apple iOS Safari + Google Chrome Audit & Cinema Verification', () => {
  beforeEach(() => {
    removeBiometricVault();
  });

  it('transpiles all enhanced cinematic WGSL shaders cleanly into valid GLSL ES 300 for iOS WebGL2', () => {
    for (const [name, src] of Object.entries(WEBGL_SHADER_SOURCES)) {
      expect(src, `${name} must declare GLSL ES 300 header`).toContain('#version 300 es');
      expect(src, `${name} leaked WGSL vec*f`).not.toMatch(/\bvec[234]f\b/);
      expect(src, `${name} leaked WGSL f32/u32`).not.toMatch(/\b(?:f32|u32)\b/);
      expect(src, `${name} leaked WGSL let/var`).not.toMatch(/\b(?:let|var)\s+\w+/);
      expect(src, `${name} leaked U.v`).not.toContain('U.v');
      expect(src, `${name} leaked atan2`).not.toContain('atan2(');
      expect(src, `${name} leaked textureSampleLevel`).not.toContain('textureSampleLevel(');
      expect(src, `${name} leaked WGSL input struct field i.*`).not.toMatch(/\bi\.[A-Za-z_]/);
      expect(src, `${name} must assign fragColor or gl_Position`).toMatch(/fragColor\s*=|gl_Position\s*=/);
    }
    // Verify WebGPU retains full 8-octave turb + 6-band rygcbv, while iOS WebGL2 caps cleanly to 4-octave + 3-band RGB!
    expect(WGSL_COMPOSITE).toContain('k < 8');
    expect(WGSL_COMPOSITE).toContain('bCy');
    expect(WEBGL_SHADER_SOURCES.composite).toContain('k < 4');
    expect(WEBGL_SHADER_SOURCES.composite).not.toContain('k < 8');
    expect(WEBGL_SHADER_SOURCES.composite).not.toContain('bCy');
    expect(WEBGL_SHADER_SOURCES.composite).toContain('vec3 bloom = vec3(bR.r, bC.g, bB.b);');
    expect(WEBGL_SHADER_SOURCES.composite).toContain('sampleUv');
    expect(WEBGL_SHADER_SOURCES.composite).toContain('anamorphic');
    expect(WEBGL_SHADER_SOURCES.composite).toContain('filmVig');
    expect(WEBGL_SHADER_SOURCES.composite).toContain('float turb(');
    expect(WEBGL_SHADER_SOURCES.composite).toContain('fluteNorm');
    expect(WEBGL_SHADER_SOURCES.composite).toContain('softHdr');
    expect(WEBGL_SHADER_SOURCES.cellsVS).toContain('rsbMode');
    expect(WEBGL_SHADER_SOURCES.cellsVS).toContain('rsbFreeze');
    expect(WEBGL_SHADER_SOURCES.cellsVS).toContain('lubWave');
    expect(WEBGL_SHADER_SOURCES.cellsVS).toContain('keySpark');
    expect(WEBGL_SHADER_SOURCES.cellsVS).toContain('vec2 vortexTang');
    expect(WEBGL_SHADER_SOURCES.cellsVS).toContain('tapKick');
    expect(WEBGL_SHADER_SOURCES.orbsFS).toContain('spikeH');
    expect(WEBGL_SHADER_SOURCES.orbsFS).toContain('fres');
  });

  it('normalizes WebAuthn PRF output across both Chrome ArrayBuffer and Safari WebKit Uint8Array subarrays', () => {
    const raw = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const chromeAb = raw.buffer;
    const safariView = raw.subarray(2, 6);

    const a = normalizePrfOutput(chromeAb);
    const b = normalizePrfOutput(safariView);
    expect(a).toBeInstanceOf(ArrayBuffer);
    expect(a?.byteLength).toBe(10);
    expect(b).toBeInstanceOf(ArrayBuffer);
    expect(new Uint8Array(b!)).toEqual(new Uint8Array([3, 4, 5, 6]));
    expect(normalizePrfOutput(null)).toBeNull();
    expect(normalizePrfOutput(new Uint8Array(0))).toBeNull();
  });

  it('enrolls WebAuthn PRF vault, round-trips AES-256-GCM SV02 bytes, and refuses plaintext write when locked', async () => {
    const prfSecret = new Uint8Array(32).fill(0xab);
    const fakeCred = {
      rawId: new Uint8Array([9, 8, 7, 6]).buffer,
      getClientExtensionResults: () => ({ prf: { enabled: true, results: { first: prfSecret } } })
    };
    const origWindow = globalThis.window;
    const origNav = globalThis.navigator;
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k)
    });
    vi.stubGlobal('window', {
      PublicKeyCredential: function () {},
      isSecureContext: true
    });
    vi.stubGlobal('location', { hostname: 'stara-companion.pages.dev' });
    vi.stubGlobal('navigator', {
      credentials: {
        create: vi.fn(async () => fakeCred),
        get: vi.fn(async () => fakeCred)
      }
    });

    try {
      const ok = await enrollBiometricVault('Sam');
      expect(ok).toBe(true);

      const plain = new TextEncoder().encode('Secret sovereign Star Universe payload');
      const enc = await encryptVaultBytes(plain);
      expect(new TextDecoder().decode(enc.slice(0, 4))).toBe('SV02');
      expect(enc.byteLength).toBeGreaterThan(plain.byteLength);

      const dec = await decryptVaultBytes(enc);
      expect(new TextDecoder().decode(dec)).toBe('Secret sovereign Star Universe payload');

      // Security audit: once locked, refusing to silently leak plaintext!
      lockBiometricVault();
      await expect(encryptVaultBytes(plain)).rejects.toThrow(/vault is locked/i);
    } finally {
      vi.unstubAllGlobals();
      if (origWindow) globalThis.window = origWindow;
      if (origNav) Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true });
    }
  });

  it('caches and serves /data/stara-lexicon-v2.bin.gz from sw.js for iOS & Chrome Airplane Mode', async () => {
    const listeners: Record<string, (e: any) => void> = {};
    const saved = new Response(new Uint8Array([0x1f, 0x8b, 0x08]), { status: 200 });
    const cache = { match: vi.fn(async () => saved), put: vi.fn(async () => {}) };
    const fetchMock = vi.fn(async () => new Response('network'));
    runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), {
      self: {
        location: { origin: 'https://stara-companion.pages.dev' },
        addEventListener: (type: string, fn: any) => (listeners[type] = fn),
        skipWaiting: vi.fn(),
        clients: { claim: vi.fn(async () => {}) }
      },
      URL,
      Response,
      fetch: fetchMock,
      caches: { open: async () => cache, keys: async () => [], delete: vi.fn() }
    });

    let result: Promise<Response> | undefined;
    listeners.fetch({
      request: new Request('https://stara-companion.pages.dev/data/stara-lexicon-v2.bin.gz'),
      respondWith: (value: Promise<Response>) => (result = value),
      waitUntil: vi.fn()
    });
    expect(result).toBeDefined();
    const res = await result!;
    expect(res.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('configures app/index.html for edge-to-edge iOS Dynamic Island & notch cinema immersion', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('apple-mobile-web-app-capable');
    expect(html).toContain('apple-mobile-web-app-status-bar-style" content="black-translucent"');
  });

  it('unlocks speechSynthesis safely on iOS gesture without throwing in headless/restricted contexts', () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    class FakeUtterance {
      text: string;
      volume = 1;
      rate = 1;
      pitch = 1;
      voice: unknown = null;
      constructor(t: string) {
        this.text = t;
      }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('window', {
      speechSynthesis: {
        speak,
        cancel,
        getVoices: () => [{ name: 'Samantha', lang: 'en-US' }]
      }
    });
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v)
    });
    try {
      unlockSpeechOnGesture();
      setVoiceSpeechEnabled(true);
      speakOfflineReply('I remember you kept that promise.');
      expect(cancel).toHaveBeenCalled();
      expect(speak).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('boots procedural CinemaSoundtrack and iOS FallbackCinemaCanvas cleanly with zero WebGPU dependency', () => {
    const score = new CinemaSoundtrack();
    // Safe no-op in headless Node without AudioContext
    score.start(false);
    score.setTension(0.85);
    score.cue('minor_drop');
    score.cue('major_resolve');
    score.setMuted(true);
    score.dispose();

    const drawCalls: string[] = [];
    const fakeCtx = {
      globalCompositeOperation: 'source-over',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      fillRect: () => drawCalls.push('fillRect'),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      beginPath: () => {},
      arc: () => {},
      fill: () => {},
      stroke: () => drawCalls.push('stroke'),
      moveTo: () => {},
      lineTo: () => {}
    };
    const fakeCanvas = {
      style: {} as Record<string, string>,
      width: 0,
      height: 0,
      parentNode: { removeChild: vi.fn() },
      getContext: () => fakeCtx
    };
    const origDoc = globalThis.document;
    vi.stubGlobal('document', { createElement: () => fakeCanvas });
    try {
      const container = { clientWidth: 390, clientHeight: 844, appendChild: vi.fn() } as unknown as HTMLElement;
      const fb = new FallbackCinemaCanvas(container);
      fb.transitionTo('contradiction', 2, 0.95);
      fb.setFlythrough(0.8);
      fb.setParallax(0.15, -0.1);
      fb.render(0.016);
      fb.dreamBeat();
      fb.render(0.016);
      expect(drawCalls.length).toBeGreaterThan(2);
      fb.dispose();
    } finally {
      vi.unstubAllGlobals();
      if (origDoc) globalThis.document = origDoc;
    }
  });

  it('routes all 5 RSB cinema archetypes strictly from pure structural H2SK signals with ZERO hardcoded English wordlists', () => {
    const nowMs = Date.parse('2026-11-21T18:00:00.000Z');

    // 1. ALERT — Pure H2SK active constraint / polarity-conflict / supersession guard flag (zero keywords!)
    expect(selectRsbScene({ hasConstraint: true, createdAt: '2026-11-20T12:00:00.000Z', nowMs })).toBe('alert');
    expect(selectRsbScene({ hasConflict: true, createdAt: '2026-11-20T12:00:00.000Z', nowMs })).toBe('alert');
    expect(selectRsbScene({ tags: ['boundary:limit'], createdAt: '2026-11-20T12:00:00.000Z', nowMs })).toBe('alert');

    // 2. CONSTELLATION — linkedCount >= 3 or multi-hop causal_walk fan-in (hops >= 2)
    expect(selectRsbScene({ linkedCount: 3, createdAt: '2026-11-20T12:00:00.000Z', nowMs })).toBe('constellation');
    expect(selectRsbScene({ hops: 2, createdAt: '2026-11-20T12:00:00.000Z', nowMs })).toBe('constellation');

    // 3. TIMEBRIDGE — Memory age >= 21 days or FSRS-6 retrievability recovery jump >= 0.35
    expect(selectRsbScene({ createdAt: '2026-10-15T08:30:00.000Z', nowMs })).toBe('timebridge');
    expect(selectRsbScene({ retrievabilityJump: 0.48, createdAt: '2026-11-18T10:00:00.000Z', nowMs })).toBe('timebridge');

    // 4. EUREKA — High stability surge (after/before >= 1.45) or top Corpus IC surprisal spike
    expect(selectRsbScene({ before: 1.0, after: 1.5, createdAt: '2026-11-19T12:00:00.000Z', nowMs })).toBe('eureka');
    expect(selectRsbScene({ surprisal: 0.85, createdAt: '2026-11-19T12:00:00.000Z', nowMs })).toBe('eureka');
    expect(selectRsbScene({ nodeType: 'decision', createdAt: '2026-11-19T12:00:00.000Z', nowMs })).toBe('eureka');

    // 5. EMBRACE — Default relational entity-anchored recall (non-conflict, recent, modest boost)
    expect(
      selectRsbScene({
        tags: ['person:x'],
        before: 1.0,
        after: 1.25,
        createdAt: '2026-11-15T20:00:00.000Z',
        nowMs
      })
    ).toBe('embrace');

    // Verify smart cooldown constants & explicit preview overrides
    expect(RSB_TIMING.cooldownMs).toBe(45_000);
    expect(RSB_TIMING.quickMs).toBe(1800);
    for (const mode of RSB_MODES) {
      expect(selectRsbScene({ explicitMode: mode })).toBe(mode);
      expect(RSB_SCENE_META[mode].label.length).toBeGreaterThan(3);
    }
    expect(rsbImportanceOf(1, 1.5)).toBeGreaterThan(0.8);

    // Verify live affective register routing + 5-scene anti-repeat rotation
    expect(selectRsbScene({ engagementMove: 'HoldSpace', before: 1.0, after: 1.5, nowMs })).toBe('embrace');
    expect(selectRsbScene({ vocalRegister: 'GentleHold', before: 1.0, after: 1.5, nowMs })).toBe('embrace');
    expect(selectRsbScene({ vocalRegister: 'MaxHype', before: 1.0, after: 1.25, nowMs })).toBe('eureka');
    expect(selectRsbScene({ engagementMove: 'RsbContinuityCallback', before: 1.0, after: 1.5, nowMs })).toBe('timebridge');

    const seen: string[] = [];
    for (let turn = 0; turn < 4; turn++) {
      const picked = selectRsbScene({
        vocalRegister: 'MaxHype',
        before: 1.0,
        after: 1.5,
        nowMs,
        avoidRecent: seen as any,
      });
      expect(seen).not.toContain(picked);
      seen.push(picked);
    }
    expect(new Set(seen).size).toBe(4);
  });

  it('unlocks shared iOS webkitAudioContext synchronously via primeRsbAudio() and reuses it across all 5 RSB scenes', () => {
    resetRsbAudio();
    const ctorCalls = vi.fn();
    const bufferStarts = vi.fn();
    const oscStarts = vi.fn();
    const param = () => ({
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn()
    });
    class FakeWebKitAudio {
      currentTime = 0;
      state = 'running';
      destination = {};
      constructor() {
        ctorCalls();
      }
      resume = vi.fn(async () => {});
      close = vi.fn(async () => {});
      createBuffer = () => ({});
      createBufferSource = () => ({ buffer: null, connect: vi.fn(), start: bufferStarts });
      createDynamicsCompressor = () => ({ threshold: param(), ratio: param(), attack: param(), release: param(), connect: vi.fn() });
      createGain = () => ({ gain: param(), connect: vi.fn(), disconnect: vi.fn() });
      createBiquadFilter = () => ({ type: 'lowpass', Q: param(), frequency: param(), connect: vi.fn() });
      createStereoPanner = () => ({ pan: param(), connect: vi.fn() });
      createOscillator = () => ({ type: 'sine', frequency: param(), detune: param(), connect: vi.fn(), disconnect: vi.fn(), start: oscStarts, stop: vi.fn() });
    }
    const origWin = globalThis.window;
    vi.stubGlobal('window', { webkitAudioContext: FakeWebKitAudio, innerWidth: 1280, innerHeight: 720 });
    try {
      // Synchronous unlock on Send tap!
      expect(primeRsbAudio()).toBe(true);
      expect(ctorCalls).toHaveBeenCalledTimes(1);
      expect(bufferStarts).toHaveBeenCalledTimes(1);

      // All 5 scenes reuse the SAME unlocked AudioContext — zero blocked new AudioContext() on iOS Safari!
      for (const mode of RSB_MODES) {
        const stopAudio = playRsbSceneAudio(mode);
        stopAudio();
        const stopSwarm = rsbSwarm(() => ({ x: 640, y: 360, r: 40 }), mode, 3400);
        stopSwarm();
      }
      expect(ctorCalls).toHaveBeenCalledTimes(1);
      expect(oscStarts.mock.calls.length).toBeGreaterThanOrEqual(25);
    } finally {
      resetRsbAudio();
      vi.unstubAllGlobals();
      if (origWin) globalThis.window = origWin;
    }
  });
});
