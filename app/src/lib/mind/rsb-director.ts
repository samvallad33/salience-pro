// Pure Structural RSB Scene Director & 0 KB Spatial Procedural WebAudio Engine.
// ZERO vectors, ZERO embeddings, ZERO hardcoded topic wordlists: routes all 5
// 5.0-second center-stage scenes strictly from structural H²SK & salience_web_core
// signals (active constraint/conflict guard, causal fan-in hops, memory age /
// FSRS-6 retrievability recovery, stability surge / Corpus IC surprisal).

export type RsbSceneMode = 'embrace' | 'alert' | 'eureka' | 'timebridge' | 'constellation';

export const RSB_MODES: readonly RsbSceneMode[] = [
  'embrace',
  'alert',
  'eureka',
  'timebridge',
  'constellation',
] as const;

export const RSB_MODE_ID: Record<RsbSceneMode, number> = {
  embrace: 0,
  alert: 1,
  eureka: 2,
  timebridge: 3,
  constellation: 4,
};

export interface RsbSceneMeta {
  mode: RsbSceneMode;
  id: number;
  label: string;
  /** RGB accent [0..1] blended with molten RSB gold inside WebGPU & WebGL2 shaders. */
  accent: [number, number, number];
  /** CSS glow color for the compact glowing top card. */
  glowHex: string;
  /** CSS border highlight color for the compact glowing top card. */
  borderHex: string;
  /** Secondary DOM comet tone paired with molten gold. */
  secondaryTone: 'gold' | 'violet' | 'teal';
}

export const RSB_SCENE_META: Record<RsbSceneMode, RsbSceneMeta> = {
  embrace: {
    mode: 'embrace',
    id: 0,
    label: 'BOND AWAKENED',
    accent: [1.0, 0.46, 0.72],
    glowHex: '#ff8ec2',
    borderHex: '#ffb5d888',
    secondaryTone: 'violet',
  },
  alert: {
    mode: 'alert',
    id: 1,
    label: 'SAFETY CATCH',
    accent: [1.0, 0.28, 0.22],
    glowHex: '#ff6b4a',
    borderHex: '#ff8a5c99',
    secondaryTone: 'gold',
  },
  eureka: {
    mode: 'eureka',
    id: 2,
    label: 'BREAKTHROUGH',
    accent: [1.0, 0.86, 0.42],
    glowHex: '#ffe07a',
    borderHex: '#ffea9c99',
    secondaryTone: 'teal',
  },
  timebridge: {
    mode: 'timebridge',
    id: 3,
    label: 'ECHO FROM THE PAST',
    accent: [0.98, 0.72, 0.34],
    glowHex: '#ffc46b',
    borderHex: '#ffd58a88',
    secondaryTone: 'gold',
  },
  constellation: {
    mode: 'constellation',
    id: 4,
    label: 'CONSTELLATION LOCK',
    accent: [0.42, 0.92, 0.96],
    glowHex: '#7ef3ff',
    borderHex: '#9af5ff88',
    secondaryTone: 'teal',
  },
};

/** Shared 5.0-second master dramatic timing constants (seconds). */
export const RSB_TIMING = {
  gatherEnd: 1.05,
  freezeEnd: 1.35,
  detonateAt: 1.35,
  cardHoldEnd: 3.9,
  totalSec: 5.0,
  /** Snappy non-blocking duration when RSB fires again within the cooldown window. */
  quickMs: 1800,
  /** Smart cooldown so rapid turns never feel held hostage (45 seconds). */
  cooldownMs: 45_000,
} as const;

export interface RsbSceneSelectionInput {
  /** Explicit preview or kernel override mode. */
  explicitMode?: RsbSceneMode;
  /** Structural tag handles admitted by H²SK / Strata (never free-text keyword scanning). */
  tags?: string[];
  nodeType?: string;
  createdAt?: string;
  nowMs?: number;
  /** H²SK active boundary/constraint flag emitted by salience_web_core / owner.ts. */
  hasConstraint?: boolean;
  /** H²SK polarity conflict / BeliefSupersession / graveyard guard flag. */
  hasConflict?: boolean;
  /** Number of linked memories sharing the recalled entity handle. */
  linkedCount?: number;
  /** Multi-hop causal_walk / reconsolidated neighbor fan-in depth. */
  hops?: number;
  /** FSRS-6 retrievability recovery jump (0..1). */
  retrievabilityJump?: number;
  /** Rust Corpus IC initial_surprisal_s0 spike. */
  surprisal?: number;
  before?: number | null;
  after?: number | null;
  /** Live affective vocal register from Rust WASM TurnEnvelope ('MaxHype' | 'GentleHold' | 'WarmEngaged' | 'CalmDirect'). */
  vocalRegister?: string;
  /** Live relational engagement move from Rust WASM TurnEnvelope ('HoldSpace' | 'MicroMirror' | 'MemoryCallback' | 'RsbContinuityCallback' | 'CuriousBridge'). */
  engagementMove?: string;
  /** Recently played non-alert scenes in this session so consecutive moments rotate through all 5 worlds. */
  avoidRecent?: readonly RsbSceneMode[];
}

/** Structural H²SK constraint/guard tag namespaces (schema prefixes, not English wordlists). */
const H2SK_CONSTRAINT_PREFIXES = [
  'boundary:',
  'constraint:',
  'conflict:',
  'allergy:',
  'medication:',
  'avoid:',
  'fear:',
  'health:',
  'condition:',
  'safety:',
  'dislike:',
];

/**
 * 100% pure structural RSB scene selector — ZERO hardcoded English topic wordlists.
 * Routes every recalled memory into the exact scene matching its structural H²SK &
 * salience_web_core properties:
 *   1. alert (1)         — H²SK active constraint / polarity conflict / supersession guard
 *   2. constellation (4) — linkedCount >= 3 or multi-hop causal fan-in (hops >= 2)
 *   3. timebridge (3)    — Memory age >= 21 days or large FSRS-6 retrievability recovery jump
 *   4. eureka (2)        — High stability surge (after/before >= 1.45) or Corpus IC surprisal spike
 *   5. embrace (0)       — Default relational entity-anchored recall (non-conflict)
 */
const EMOTIONAL_ROTATION_ORDER: Record<RsbSceneMode, readonly RsbSceneMode[]> = {
  embrace: ['embrace', 'timebridge', 'constellation', 'eureka', 'alert'],
  alert: ['alert', 'timebridge', 'constellation', 'embrace', 'eureka'],
  eureka: ['eureka', 'constellation', 'timebridge', 'embrace', 'alert'],
  timebridge: ['timebridge', 'embrace', 'constellation', 'eureka', 'alert'],
  constellation: ['constellation', 'eureka', 'timebridge', 'embrace', 'alert'],
};

function rotateIfRepeated(preferred: RsbSceneMode, avoid?: readonly RsbSceneMode[]): RsbSceneMode {
  if (!avoid?.length || preferred === 'alert' || !avoid.includes(preferred)) return preferred;
  for (const candidate of EMOTIONAL_ROTATION_ORDER[preferred]) {
    if (candidate !== 'alert' && !avoid.includes(candidate)) return candidate;
  }
  return preferred;
}

export function selectRsbScene(input: RsbSceneSelectionInput): RsbSceneMode {
  if (input.explicitMode && input.explicitMode in RSB_MODE_ID) {
    return input.explicitMode;
  }

  const tags = (input.tags ?? []).map(t => t.toLowerCase());
  for (const tag of tags) {
    if (tag.startsWith('rsb:mode=')) {
      const m = tag.slice('rsb:mode='.length) as RsbSceneMode;
      if (m in RSB_MODE_ID) return m;
    }
  }

  // 1. ALERT (1): H²SK active constraint / polarity-conflict / supersession guard flag (safety always takes priority)
  const hasGuardTag = tags.some(t => H2SK_CONSTRAINT_PREFIXES.some(p => t.startsWith(p)));
  if (input.hasConstraint || input.hasConflict || hasGuardTag) {
    return 'alert';
  }

  // 2. Live Emotional & Relational Register from Rust WASM (when present on a real turn)
  if (input.engagementMove === 'HoldSpace' || input.vocalRegister === 'GentleHold') {
    return rotateIfRepeated('embrace', input.avoidRecent);
  }
  if (input.vocalRegister === 'MaxHype') {
    return rotateIfRepeated('eureka', input.avoidRecent);
  }

  // 3. CONSTELLATION (4): linkedCount >= 3 or multi-hop causal fan-in (hops >= 2)
  if (
    (input.linkedCount ?? 0) >= 3 ||
    (input.hops ?? 0) >= 2 ||
    tags.some(t => t.startsWith('constellation:') || t === 'multi-agent')
  ) {
    return rotateIfRepeated('constellation', input.avoidRecent);
  }

  // 4. TIMEBRIDGE (3): Memory age >= 21 days or large FSRS-6 retrievability recovery jump
  const nowMs = input.nowMs ?? Date.now();
  const createdMs = input.createdAt ? Date.parse(input.createdAt) : NaN;
  const ageDays = Number.isFinite(createdMs) ? Math.max(0, (nowMs - createdMs) / 86_400_000) : 0;
  if (
    ageDays >= 21 ||
    (input.retrievabilityJump ?? 0) >= 0.35 ||
    input.engagementMove === 'RsbContinuityCallback'
  ) {
    return rotateIfRepeated('timebridge', input.avoidRecent);
  }

  // Warm relational bond on person/pet handles routes to EMBRACE before generic 1.5x ratio fallback when affective context is active
  if (
    input.vocalRegister === 'WarmEngaged' &&
    tags.some(t => t.startsWith('person:') || t.startsWith('pet:'))
  ) {
    return rotateIfRepeated('embrace', input.avoidRecent);
  }

  // 5. EUREKA (2): High stability surge (after / before >= 1.45) or top Corpus IC surprisal spike
  const ratio =
    input.before && input.after && input.before > 0 ? input.after / input.before : 1;
  if (
    ratio >= 1.45 ||
    (input.surprisal ?? 0) >= 0.7 ||
    input.nodeType === 'decision' ||
    input.nodeType === 'pattern'
  ) {
    return rotateIfRepeated('eureka', input.avoidRecent);
  }

  // 6. EMBRACE (0): Default relational entity-anchored recall (non-conflict)
  return rotateIfRepeated('embrace', input.avoidRecent);
}

/** Normalized 0..1 visual intensity from the RSB stability boost delta. */
export function rsbImportanceOf(before?: number | null, after?: number | null): number {
  if (!before || !after || before <= 0) return 0.65;
  const ratio = (after - before) / before;
  return Math.max(0.35, Math.min(1.0, 0.35 + ratio * 1.1));
}

type WebAudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

let sharedAudioCtx: AudioContext | null = null;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') return sharedAudioCtx;
  const Ctor = window.AudioContext ?? (window as WebAudioWindow).webkitAudioContext;
  if (!Ctor) return null;
  sharedAudioCtx = new Ctor();
  return sharedAudioCtx;
}

/**
 * Call synchronously inside the user's Send tap / Enter keydown / gesture handler so
 * Apple iOS Safari permanently unlocks WebAudio BEFORE the async RSB turn returns.
 */
export function primeRsbAudio(): boolean {
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    if (typeof ctx.createBuffer === 'function' && typeof ctx.createBufferSource === 'function') {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    }
    return true;
  } catch {
    return false;
  }
}

/** Test utility to reset the singleton AudioContext across mocked unit tests. */
export function resetRsbAudio(): void {
  if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') {
    void sharedAudioCtx.close().catch(() => {});
  }
  sharedAudioCtx = null;
}

/**
 * 0 KB Procedural Spatial WebAudio Score synchronized strictly to the 5.0-second
 * master clock (including the 1.05s–1.35s dead-air vacuum breath before detonation!).
 * Reuses the gesture-primed AudioContext so iOS Safari plays at 100% volume even
 * after an async network/WASM turn completes.
 */
export function playRsbSceneAudio(mode: RsbSceneMode): () => void {
  if (typeof window === 'undefined') return () => {};
  const activeOscs: OscillatorNode[] = [];
  let masterNode: GainNode | null = null;
  let disconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const stopVoices = () => {
    if (disconnectTimer) clearTimeout(disconnectTimer);
    disconnectTimer = null;
    for (const osc of activeOscs) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        /* already stopped */
      }
    }
    activeOscs.length = 0;
    try {
      masterNode?.disconnect();
    } catch {
      /* ignore */
    }
    masterNode = null;
  };

  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return () => {};
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const det = RSB_TIMING.detonateAt; // 1.35s exact shared detonation clock

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-16, now);
    comp.ratio.setValueAtTime(6, now);
    comp.attack.setValueAtTime(0.005, now);
    comp.release.setValueAtTime(0.18, now);
    comp.connect(ctx.destination);

    const master = ctx.createGain();
    masterNode = master;
    master.gain.setValueAtTime(0.0001, now);
    // Gathering swell -> 300ms dead-air vacuum drop (-24 dB) -> explosive detonation -> lush tail
    master.gain.exponentialRampToValueAtTime(0.16, now + 0.92);
    master.gain.exponentialRampToValueAtTime(0.012, now + 1.08);
    master.gain.setValueAtTime(0.012, now + 1.31);
    master.gain.exponentialRampToValueAtTime(0.24, now + det + 0.04);
    master.gain.exponentialRampToValueAtTime(0.13, now + 3.4);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 4.85);
    master.connect(comp);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(mode === 'eureka' ? 4.2 : 1.8, now);
    filter.frequency.setValueAtTime(mode === 'timebridge' ? 320 : 420, now);
    filter.frequency.exponentialRampToValueAtTime(mode === 'alert' ? 1400 : 1200, now + 1.0);
    filter.frequency.exponentialRampToValueAtTime(240, now + 1.28);
    filter.frequency.exponentialRampToValueAtTime(mode === 'eureka' ? 5600 : 3200, now + det + 0.14);
    filter.frequency.exponentialRampToValueAtTime(520, now + 4.75);
    filter.connect(master);

    const makePan = (pan: number): AudioNode => {
      if (typeof ctx.createStereoPanner === 'function') {
        const p = ctx.createStereoPanner();
        p.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);
        p.connect(filter);
        return p;
      }
      return filter;
    };

    const spawnTone = (
      freq: number,
      type: OscillatorType,
      startOff: number,
      dur: number,
      peak: number,
      pan = 0,
      freqEnd?: number,
      detune = 0
    ) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOff);
      if (freqEnd !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(freqEnd, now + startOff + dur);
      }
      if (detune) osc.detune.setValueAtTime(detune, now + startOff);
      g.gain.setValueAtTime(0.0001, now + startOff);
      g.gain.exponentialRampToValueAtTime(peak, now + startOff + Math.min(0.08, dur * 0.2));
      g.gain.exponentialRampToValueAtTime(0.0001, now + startOff + dur);
      osc.connect(g);
      g.connect(makePan(pan));
      osc.start(now + startOff);
      osc.stop(now + startOff + dur + 0.05);
      activeOscs.push(osc);
    };

    if (mode === 'embrace') {
      spawnTone(196.0, 'sine', 0, 1.08, 0.24, -0.75, 220.0);
      spawnTone(293.66, 'triangle', 0, 1.08, 0.18, 0.75, 220.0);
      spawnTone(65.41, 'sine', 0.95, 3.8, 0.42, 0);
      const chord: Array<[number, number, number]> = [
        [261.63, -0.45, 0.18],
        [329.63, 0.45, 0.16],
        [392.0, -0.25, 0.15],
        [493.88, 0.25, 0.13],
        [587.33, 0, 0.11],
      ];
      chord.forEach(([f, pan, gain], i) => {
        spawnTone(f, 'sine', det + i * 0.045, 3.2, gain, pan, undefined, i % 2 ? 4 : -4);
      });
    } else if (mode === 'alert') {
      spawnTone(220, 'sawtooth', 0, 0.95, 0.14, 0, 440);
      spawnTone(55, 'sine', det, 1.9, 0.52, 0, 48);
      for (const hit of [det, det + 0.26]) {
        spawnTone(311.13, 'triangle', hit, 1.5, 0.22, -0.2);
        spawnTone(311.13 * 2.756, 'sine', hit, 0.85, 0.12, 0.2);
        spawnTone(311.13 * 5.404, 'sine', hit, 0.45, 0.06, 0);
      }
    } else if (mode === 'eureka') {
      spawnTone(130.81, 'triangle', 0, 1.02, 0.18, 0, 261.63);
      spawnTone(65.41, 'sine', det, 3.3, 0.42, 0);
      const lydian = [523.25, 659.25, 783.99, 987.77, 1479.98, 1046.5];
      lydian.forEach((f, i) => {
        const pan = ((i / (lydian.length - 1)) * 2 - 1) * 0.85;
        spawnTone(f, i % 2 === 0 ? 'sine' : 'triangle', det + i * 0.032, 2.8 - i * 0.15, 0.15, pan);
      });
    } else if (mode === 'timebridge') {
      spawnTone(55.0, 'sine', 0, 4.7, 0.36, 0);
      spawnTone(110.0, 'triangle', 0.1, 4.4, 0.18, -0.35, undefined, -5);
      spawnTone(164.81, 'sine', 0.2, 4.2, 0.16, 0.35, undefined, 5);
      spawnTone(220.0, 'sine', det, 3.3, 0.19, -0.4, undefined, -4);
      spawnTone(329.63, 'sine', det + 0.08, 3.2, 0.17, 0.4, undefined, 4);
      spawnTone(440.0, 'triangle', det + 0.22, 2.9, 0.11, 0, undefined, -3);
    } else {
      const arrivals: Array<[number, number, number]> = [
        [392.0, -0.8, 0.35],
        [440.0, 0.75, 0.55],
        [523.25, -0.5, 0.75],
        [587.33, 0.5, 0.92],
      ];
      for (const [f, pan, at] of arrivals) {
        spawnTone(f, 'sine', at, 0.45, 0.14, pan);
      }
      spawnTone(65.41, 'sine', det, 3.3, 0.44, 0);
      [261.63, 392.0, 523.25, 659.25, 783.99].forEach((f, i) => {
        spawnTone(f, 'sine', det + i * 0.02, 3.1, 0.15, (i - 2) * 0.32);
      });
    }

    disconnectTimer = setTimeout(stopVoices, 5050);
  } catch {
    stopVoices();
  }
  return stopVoices;
}
