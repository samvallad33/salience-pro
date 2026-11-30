// The Engram Field engine: raw WebGPU, no libraries. A beating heart at the
// centre of the open area, the user's own memories as glowing orbs on rings
// around it, embers of older memories out to the corners, and dust that reaches
// every edge. Every event method maps to a real thing the store did, and orbs
// are keyed by memory id, so a layout change mid-moment never moves the light
// onto the wrong memory.
import * as S from './shaders';
import { GOLD_HDR, GENTLE_HDR, HEADSUP_HDR, kindColor, rgb } from './palette';
import {WebGLField} from './webgl';
import {mobileHeart} from './viewport';
import {RSB_SCENE_META, RSB_TIMING, type RsbSceneMode} from './rsb-director';
import { initMindGraphics, type MindGraphicsContext, type QualityTier } from './graphics-tier';
import { PhysarumTwin, type CausalEdgeSpec } from './physarum-twin';
import { MlsMpmTwin, type MpmEmotionalPhase } from './mls-mpm-twin';
import { deriveKerrSingularity, type KerrSingularityState } from './kerr-composite';

export type FieldMemory = { id: string; createdAt: string; retention: number; tags: string[]; nodeType: string };
export type Point = [number, number];
/** A place in the window (CSS px), a memory's orb, or the heart. */
export type Anchor = Point | { id: string } | 'heart';
export type OrbView = { x: number; y: number; r: number };
export type Tone = 'violet' | 'gold' | 'teal';

const MAX_ORB = 200;
const THREADS = 4;
const TONE: Record<Tone, number> = { violet: 0, gold: 1, teal: 2 };
const LILAC: [number, number, number] = [0.78, 0.44, 1.0];
const TAU = Math.PI * 2;

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
}
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const ease = (x: number) => { const c = clamp01(x); return c * c * (3 - 2 * c); };
const mix3 = (a: number[], b: number[], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const isMeaningfulTag = (t: string) =>
  t.length > 0 &&
  t !== 'companion' &&
  t !== 'imported' &&
  t !== 'companion-link' &&
  !t.startsWith('symbol:rsb-') &&
  !t.startsWith('rsb:');

type Orb = {
  m: FieldMemory; rank: number; theta: number; rho: number;
  x: number; y: number; r: number; alpha: number; hidden: boolean; rgb: [number, number, number]; h: number;
  gold: number; swell: number; swellAt: number; releasedAt: number; focus: number; flareAt: number; tealAt: number; hush: number;
  /** A quiet glimmer at rest: the sky stirring, never as bright as a reply's flare. */
  glimAt: number;
};
type Thread = { from: Anchor; to: Anchor; tone: Tone; at: number; head: number; dur: number; id: number; loop: boolean };
/** A quiet shooting star across the open sky at rest (CSS px). It carries no event. */
type Meteor = { a: Point; b: Point; at: number; dur: number };
type Geo = { cx: number; cy: number; hx: number; hxR: number; hy: number; unit: number; w: number; h: number; areaW: number; band: number; k: number; u: number };
/** Talk, the overview's sky band, or Your universe: the heart at the centre of the whole window. */
export type Room = 'talk' | 'overview' | 'universe' | 'person';

export class MindEngine {
  readonly ok: Promise<boolean>;
  private canvas: HTMLCanvasElement;
  private reduced: boolean;
  private heartCount: number;
  private N: number;
  private device!: GPUDevice;
  private webgl?:WebGLField;
  private ctx!: GPUCanvasContext;
  private format!: GPUTextureFormat;
  private uniforms = new Float32Array(108);
  private orbData = new Float32Array(MAX_ORB * 12);
  private ubuf!: GPUBuffer;
  private cells!: GPUBuffer;
  private orbBuf!: GPUBuffer;
  private pipes: Record<string, GPURenderPipeline> = {};
  private groups: Record<string, GPUBindGroup> = {};
  private sampler!: GPUSampler;
  private hdr!: GPUTexture;
  private mips: GPUTexture[] = [];
  private sizeGroups: Record<string, GPUBindGroup> = {};
  private dummyPhysarumTex?: GPUTexture;
  private compositeBgs: GPUBindGroup[] = [];
  private physarum?: PhysarumTwin;
  private mpm?: MlsMpmTwin;
  private tier: QualityTier = 'webgl2-universal';
  private hdrActive = false;
  private maxDpr = 1.75;
  private edrPeak = 1.0;
  private kerr: KerrSingularityState = { xUv: 0.36, yUv: 0.48, radiusUv: 0, spin: 0.998, mass: 0 };
  private counterfactualDisabled = new Set<string>();
  private physarumMix = 0.24;
  private physBoostK = 0;
  private calmMode = false;
  private calmK = 0;
  private camPanX = 0;
  private camPanY = 0;
  private camZoom = 1;
  private replayActive = false;
  private lastFlareAt = -1e9;
  private resizeTimer?: ReturnType<typeof setTimeout>;
  private primed = false;
  private raf = 0;
  private start = performance.now();
  private last = 0;
  private active = true;
  private lost = false;
  private destroyed = false;
  private W = 1;
  private H = 1;
  private dpr = 1;
  // what the store holds
  private memList: FieldMemory[] = [];
  private boosts = new Map<string, number>();
  private localBoosts = new Map<string, number>();
  /** Memories a moment needs on screen (one that came back can be older than the newest 200). */
  private kept = new Set<string>();
  private orbs = new Map<string, Orb>();
  private orbOrder: Orb[] = [];
  // the window
  private panelLeft = 0;
  private narrow = false;
  private mobileFullH = 0;
  private mobileLastW = 0;
  // live state
  private cursor: [number, number, number] = [-1e4, -1e4, 0];
  private heat = 0;
  private heatFloor = 0;
  private composing = false;
  private keyAt = -1e9;
  private keyY = 0;
  private thinking = 0;
  private thinkLevel = 0;
  private tapAt = -1e9;
  private idle = false;
  private idleLevel = 0;
  private focusId: string | null = null;
  private staged: string | null = null;
  private rsbEntity: string | null = null;
  private rsbFocusUv: [number, number] = [0.5, 0.5];
  private rsbFocusPrimed = false;
  private wakeAt = 0;
  private beatAt = 0;
  private surge = { at: -1e9, amp: 0, gold: 0 };
  /** 4.4-second Chiaroscuro RSB scene: dim the sky, part the universe, light the one recalled memory. */
  private rsbAt = -1e9;
  private rsbDur = 4.4;
  private rsbK = 0;
  private rsbMode: RsbSceneMode = 'eureka';
  private rsbImp = 0.7;
  private threads: Thread[] = [];
  private threadId = 0;
  private lean: [number, number] = [0, 0];
  private tilt: [number, number] = [0, 0];
  private hapticTimers: ReturnType<typeof setTimeout>[] = [];
  /** #4 Counterfactual Ripple Map: dimmed downstream ids and active origin id. */
  private cfDimIds: Set<string> | null = null;
  private cfOriginId: string | null = null;
  /** #10 Orbit Drift Seismograph: +days FSRS-6 physical time-scrub offset. */
  private driftDays = 0;
  /** #5 Dormant sapphire Time Capsule Stars orbiting the Heart. */
  private capsuleStars: { id: string; angle: number; rho: number }[] = [];
  /** 7-second "Welcome to STARA" cinematic intro state (pink heartbeats -> warm champagne gold -> universe shines -> seamless morph into first page). */
  private introAt = -1e9;
  private introDur = 7.2;
  private introGold = 0;
  private introShine = 0;
  private introMorph = 0;
  /** Real-time WebAudio AnalyserNode envelope from Kokoro-82M / KittenTTS Nano speech. */
  private voiceRms = 0;
  private voiceTreble = 0;
  // One universe, three places to stand: Talk (the open area beside the chat), the overview
  // (a sky band across the top) and Your universe (the whole window). Eased in each frame.
  private room: Room = 'talk';
  private roomK = 0;
  /** How far the camera has moved from the overview's band into Your universe (0 to 1). */
  private uniK = 0;
  /** How far the camera has zoomed into one person, the heart sinking to the bottom (0 to 1). */
  private perK = 0;
  // The sky at rest: the rings turn slowly around the heart, a memory glimmers now and then,
  // and a quiet shooting star crosses the open sky every few seconds.
  private spin = 0;
  private orbPhase = 0;
  private nextGlim = 1.5;
  private meteors: Meteor[] = [];
  private nextMeteor = 2.5;
  private sky = rng(0x51a7);

  constructor(canvas: HTMLCanvasElement, opts: { reduced?: boolean } = {}) {
    this.canvas = canvas;
    this.reduced = !!opts.reduced;
    const isPhone = typeof window !== 'undefined' && window.innerWidth < 768;
    this.heartCount = this.reduced ? 4608 : isPhone ? 6144 : 9216;
    this.N = this.heartCount + (this.reduced ? 18000 : isPhone ? 22000 : 42000);
    this.ok = this.init().then(ok=>ok||this.initWebGL()).catch(e => { console.warn('[mind] WebGPU unavailable:', e); return this.initWebGL(); });
    document.addEventListener('visibilitychange', this.onVisible);
    canvas.addEventListener('webglcontextlost',this.onContextLost);
    canvas.addEventListener('webglcontextrestored',this.onContextRestored);
  }

  private onVisible = () => {
    if (document.hidden) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    } else if (this.active && !this.lost && !this.destroyed) {
      this.last = this.now();
      this.loop();
    }
  };

  /** Chrome 157+ HTML-in-Canvas hook: keeps live selectable DOM memory cards synced with GPU canvas geometry. */
  public syncHtmlInCanvasCard(cardEl: HTMLElement | null): boolean {
    if (!cardEl || typeof document === 'undefined') return false;
    const c = this.canvas as HTMLCanvasElement & { updateElementGeometry?: (el: HTMLElement) => void };
    if (typeof c.updateElementGeometry === 'function') {
      c.updateElementGeometry(cardEl);
      return true;
    }
    return false;
  }
  private onContextLost=(event:Event)=>{
    if(!this.webgl||this.destroyed)return;
    event.preventDefault();this.lost=true;cancelAnimationFrame(this.raf);this.raf=0;
  };
  private onContextRestored=()=>{
    if(!this.webgl||this.destroyed)return;
    // CPU-side memory IDs, geometry and event state survive GPU eviction.
    // Recreate only the invalid graphics resources, then resume the same sky.
    this.webgl=undefined;
    if(this.initWebGL()){this.lost=false;this.loop();}
  };

  // ---------- setup ----------
  private initWebGL(existingGl?: WebGL2RenderingContext, gfx?: MindGraphicsContext) {
    if (this.destroyed) return false;
    try {
      this.tier = 'webgl2-universal';
      this.maxDpr = gfx?.maxDpr ?? 1.5;
      this.edrPeak = 1.0;
      this.hdrActive = false;
      this.webgl = new WebGLField(this.canvas, this.seedCells(), existingGl);
      this.resize();
      this.canvas.dataset.renderer = 'webgl2';
      if (gfx && gfx.backend === 'webgl2') {
        void Promise.all([PhysarumTwin.create(gfx), MlsMpmTwin.create(gfx)])
          .then(([ph, mp]) => {
            if (this.destroyed) { ph.destroy(); mp.destroy(); return; }
            this.physarum = ph;
            this.mpm = mp;
            this.syncPhysarumFromOrbs();
          })
          .catch(() => {});
      }
      return true;
    } catch (error) {
      console.error('[mind] WebGL2:', error);
      return false;
    }
  }
  private async init(): Promise<boolean> {
    const gfx = await initMindGraphics(this.canvas);
    if (!gfx || this.destroyed) return false;
    if (gfx.backend === 'webgl2') {
      return this.initWebGL(gfx.gl, gfx);
    }
    const { device, ctx, format, tier, budget, hdrActive, maxDpr } = gfx;
    this.device = device;
    this.ctx = ctx;
    this.format = format;
    this.tier = tier;
    this.hdrActive = hdrActive;
    this.maxDpr = maxDpr;
    this.edrPeak = hdrActive ? budget.edrPeakLuminance : 1.0;

    device.addEventListener('uncapturederror', (e) => console.error('[mind] GPU error:', (e as GPUUncapturedErrorEvent).error.message));
    void device.lost.then(info => {
      if (this.destroyed || info.reason === 'destroyed') return;
      console.warn('[mind] device lost, rebuilding:', info.message);
      this.lost = true;
      this.physarum?.destroy();
      this.physarum = undefined;
      this.mpm?.destroy();
      this.mpm = undefined;
      setTimeout(() => {
        if (this.destroyed) return;
        void this.init().then(ok => { if (ok && !this.destroyed) { this.lost = false; this.loop(); } });
      }, 600);
    });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.dummyPhysarumTex = device.createTexture({
      size: [1, 1],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture({ texture: this.dummyPhysarumTex }, new Uint16Array([0, 0, 0, 0]), { bytesPerRow: 8 }, [1, 1]);

    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    this.ubuf = device.createBuffer({ size: this.uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.cells = device.createBuffer({ size: this.N * 48, usage: storage });
    this.orbBuf = device.createBuffer({ size: this.orbData.byteLength, usage: storage });
    device.queue.writeBuffer(this.cells, 0, this.seedCells());

    const mod = async (code: string, label: string) => {
      const m = device.createShaderModule({ code, label });
      const info = await m.getCompilationInfo();
      const errs = info.messages.filter(msg => msg.type === 'error');
      if (errs.length) {
        const detail = errs.map(msg => `[mind] ${label}:${msg.lineNum}:${msg.linePos} ${msg.message}`).join('\n');
        console.error(detail);
        throw new Error(detail);
      }
      return m;
    };
    const add = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } } as const;
    const fade = { color: { srcFactor: 'zero', dstFactor: 'constant', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'constant', operation: 'add' } } as const;
    const rend = async (code: string, label: string, vs: string, targetFormat: GPUTextureFormat, blend?: GPUBlendState) => {
      const module = await mod(code, label);
      return device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: vs },
        fragment: { module, entryPoint: 'fs', targets: [{ format: targetFormat, blend }] }, primitive: { topology: 'triangle-list' } });
    };
    const HF: GPUTextureFormat = 'rgba16float';
    this.pipes = {
      fade: await rend(S.FADE, 'fade', 'vsFull', HF, fade),
      cells: await rend(S.CELLS, 'cells', 'vs', HF, add),
      orbs: await rend(S.ORBS, 'orbs', 'vs', HF, add),
      down: await rend(S.BLOOM_DOWN, 'bloom-down', 'vsFull', HF),
      up: await rend(S.BLOOM_UP, 'bloom-up', 'vsFull', HF, add),
      composite: await rend(S.COMPOSITE, 'composite', 'vsFull', this.format),
    };
    if (this.destroyed) return false;
    const bg = (pipe: string, entries: GPUBindingResource[]) => device.createBindGroup({
      layout: this.pipes[pipe].getBindGroupLayout(0),
      entries: entries.map((resource, binding) => ({ binding, resource })),
    });
    const U = { buffer: this.ubuf };
    this.groups = {
      cells: bg('cells', [U, { buffer: this.cells }]),
      orbs: bg('orbs', [U, { buffer: this.orbBuf }]),
    };

    try {
      const [ph, mp] = await Promise.all([PhysarumTwin.create(gfx), MlsMpmTwin.create(gfx)]);
      if (!this.destroyed) {
        this.physarum = ph;
        this.mpm = mp;
        this.syncPhysarumFromOrbs();
      } else {
        ph.destroy();
        mp.destroy();
      }
    } catch (err) {
      console.warn('[mind] Compute physics twins unavailable, running baseline renderer:', err);
    }

    this.primed = false;
    this.resize();
    this.canvas.dataset.renderer = 'webgpu';
    this.canvas.dataset.tier = tier;
    return true;
  }

  /** Equal-arc-length half-heart lookup table (t in [0, PI]) centered at the true bounding midpoint so every lobe, cleft, flank, and apex has 100% uniform density and bilateral symmetry. */
  private buildHeartArcTable() {
    const STEPS = 1024;
    const xs = new Float32Array(STEPS + 1);
    const ys = new Float32Array(STEPS + 1);
    const arc = new Float32Array(STEPS + 1);
    for (let s = 0; s <= STEPS; s++) {
      const t = (s / STEPS) * Math.PI;
      xs[s] = 16 * Math.sin(t) ** 3;
      ys[s] = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2.55;
      if (s > 0) arc[s] = arc[s - 1] + Math.hypot(xs[s] - xs[s - 1], ys[s] - ys[s - 1]);
    }
    const total = arc[STEPS] || 1;
    return (u: number): [number, number] => {
      const target = Math.min(1, Math.max(0, u)) * total;
      let lo = 0, hi = STEPS;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (arc[mid] < target) lo = mid + 1; else hi = mid;
      }
      const idx = Math.max(1, lo);
      const span = arc[idx] - arc[idx - 1];
      const f = span > 1e-6 ? (target - arc[idx - 1]) / span : 0;
      return [xs[idx - 1] + (xs[idx] - xs[idx - 1]) * f, ys[idx - 1] + (ys[idx] - ys[idx - 1]) * f];
    };
  }

  /** The heart, a halo of dust that turns around it, and dust across the whole window. */
  private seedCells(): Float32Array {
    const data = new Float32Array(this.N * 12);
    const r = rng(0x5eed);
    const dustTotal = Math.max(0, this.N - this.heartCount);
    const halo = Math.floor(dustTotal * 0.31);
    const heartFrom = this.N - this.heartCount;
    const sampleArc = this.buildHeartArcTable();
    const totalPairs = Math.max(1, Math.floor(this.heartCount / 2));
    const bodyPairs = Math.max(1, Math.floor(totalPairs * 0.80));
    const S = 0.0175;
    for (let i = 0; i < this.N; i++) {
      const o = i * 12;
      if (i >= heartFrom) {
        const k = i - heartFrom;
        const pairIdx = k >> 1;
        const side = (k & 1) === 0 ? 1 : -1;
        let arcU = 0;
        let shellF = 1;
        if (pairIdx < bodyPairs) {
          // Single continuous velvet 3D volume (0.02..0.94): zero concentric rings, zero hard neon border!
          arcU = (pairIdx * 0.61803398875 + (r() - 0.5) * 0.05) % 1;
          if (arcU < 0) arcU += 1;
          const uRad = (pairIdx * 0.7548776662 + 0.19) % 1;
          shellF = Math.max(0.02, Math.pow(uRad, 0.58) * 0.92 + (r() - 0.5) * 0.06);
        } else {
          // Wide dreamy gossamer outer mist (0.82..1.14): melts the silhouette smoothly into the purple nebula.
          const m = pairIdx - bodyPairs;
          arcU = (m * 0.61803398875 + (r() - 0.5) * 0.06) % 1;
          if (arcU < 0) arcU += 1;
          shellF = 0.82 + Math.pow(r(), 1.15) * 0.32;
        }
        const [hx, hy] = sampleArc(arcU);
        const clampedShell = Math.min(1, shellF);
        const domeZ = Math.sqrt(Math.max(0, 1 - clampedShell * clampedShell));
        data[o] = side * hx * shellF * S + (r() - 0.5) * 0.0075;
        data[o + 1] = hy * shellF * S + (r() - 0.5) * 0.0075;
        data[o + 2] = r();
        data[o + 3] = r();
        data[o + 4] = shellF;
        data[o + 5] = arcU;
        data[o + 6] = domeZ;
        data[o + 7] = side;
        data[o + 11] = 1;
      } else if (i < halo) {
        const rad = Math.sqrt(-2 * Math.log(Math.max(r(), 1e-6))) * 0.68, a = r() * TAU;
        data[o] = Math.cos(a) * rad; data[o + 1] = Math.sin(a) * rad; data[o + 2] = r(); data[o + 3] = r();
        data[o + 11] = 2;
      } else {
        data[o] = r(); data[o + 1] = r(); data[o + 2] = r(); data[o + 3] = r();
      }
    }
    return data;
  }

  private pixelRatio() {
    const cap = __WEB__ && this.canvas.clientWidth < 768 ? Math.min(this.maxDpr, 1.75) : this.webgl ? Math.min(this.maxDpr, 1.5) : this.maxDpr;
    return Math.min(window.devicePixelRatio || 1, cap);
  }
  private scheduleResize() {
    clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => { if (!this.destroyed) this.resize(); }, 150);
  }
  private resize() {
    if (this.webgl) {
      this.dpr = this.pixelRatio();
      this.W = Math.max(1, Math.floor(this.canvas.clientWidth * this.dpr));
      this.H = Math.max(1, Math.floor(this.canvas.clientHeight * this.dpr));
      this.webgl.resize(this.W, this.H);
      return;
    }
    if (!this.device) return;
    this.dpr = this.pixelRatio();
    this.W = Math.max(1, Math.floor(this.canvas.clientWidth * this.dpr));
    this.H = Math.max(1, Math.floor(this.canvas.clientHeight * this.dpr));
    this.canvas.width = this.W; this.canvas.height = this.H;
    this.hdr?.destroy(); this.mips.forEach(t => t.destroy());
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    this.hdr = this.device.createTexture({ size: [this.W, this.H], format: 'rgba16float', usage });
    this.mips = [];
    let w = this.W, h = this.H;
    for (let k = 0; k < 5; k++) { w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); this.mips.push(this.device.createTexture({ size: [w, h], format: 'rgba16float', usage })); }
    const bg = (pipe: string, entries: GPUBindingResource[]) => this.device.createBindGroup({
      layout: this.pipes[pipe].getBindGroupLayout(0), entries: entries.map((resource, binding) => ({ binding, resource })) });
    const dummyView = this.dummyPhysarumTex!.createView();
    const views = this.physarum?.webGpuTrailViews();
    this.sizeGroups = { composite: bg('composite', [{ buffer: this.ubuf }, this.hdr.createView(), this.mips[0].createView(), this.sampler, views?.[0] ?? dummyView]) };
    this.compositeBgs = views
      ? [
          bg('composite', [{ buffer: this.ubuf }, this.hdr.createView(), this.mips[0].createView(), this.sampler, views[0]]),
          bg('composite', [{ buffer: this.ubuf }, this.hdr.createView(), this.mips[0].createView(), this.sampler, views[1]]),
        ]
      : [];
    for (let k = 0; k < 5; k++) this.sizeGroups[`down${k}`] = bg('down', [(k === 0 ? this.hdr : this.mips[k - 1]).createView(), this.sampler]);
    for (let k = 4; k > 0; k--) this.sizeGroups[`up${k}`] = bg('up', [this.mips[k].createView(), this.sampler]);
    this.primed = false;
  }

  // ---------- geometry (CSS px) ----------
  /** Talk's open area and the overview's sky band, blended by how far the camera has moved. */
  private geo(): Geo {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    const phone = this.narrow && w < 768;
    if (phone) {
      if (w !== this.mobileLastW) {
        this.mobileLastW = w;
        this.mobileFullH = h;
      } else if (h > this.mobileFullH) {
        this.mobileFullH = h;
      }
    }
    const refH = phone ? Math.max(h, this.mobileFullH) : h;
    const k = ease(this.roomK);
    const lerp = (a: number, b: number) => a + (b - a) * k;
    // Your universe: the overview's sky opens to the whole window, the heart at its centre.
    const u = ease(this.uniK);
    const open = (a: number, b: number) => a + (b - a) * u;
    const p = ease(this.perK);
    const sink = (a: number, b: number) => a + (b - a) * p;
    const talkW = this.narrow || this.panelLeft <= 0 ? w : this.panelLeft;
    const heart = mobileHeart(w, refH, false);
    const talkY = phone ? heart.y : refH / 2;
    const talkUnit = phone ? heart.unit : Math.min(talkW, refH) / 2;
    const band = Math.min(300, refH * 0.36);
    const areaW = lerp(talkW, w);
    const r = Math.max(ease(this.rsbK), ease(this.introMorph));
    const baseCx = lerp(talkW / 2, w / 2);
    const baseCy = sink(open(lerp(talkY, band * 0.52), refH / 2), refH - Math.min(150, refH * 0.17));
    const baseHx = lerp(Math.max(80, talkW / 2 - 44), Math.max(80, w / 2 - 60));
    const baseHxR = lerp(Math.max(80, w - talkW / 2 - 56), Math.max(80, w / 2 - 60));
    const baseHy = sink(open(lerp(Math.max(80, refH / 2 - 44), Math.max(60, band * 0.5 - 12)), Math.max(80, refH / 2 - 70)), Math.max(60, refH * 0.2));
    const baseUnit = sink(open(lerp(talkUnit, band * 0.5), Math.min(w, refH) * 0.3), Math.min(w, refH) * 0.13);
    return {
      cx: baseCx + (w / 2 - baseCx) * r,
      cy: baseCy + (refH * 0.50 - baseCy) * r,
      hx: baseHx + (Math.max(100, w * 0.46) - baseHx) * r,
      // Lights to the right of the heart reach across the chat too, so the sky fills the window.
      hxR: baseHxR + (Math.max(100, w * 0.46) - baseHxR) * r,
      hy: baseHy + (Math.max(90, refH * 0.42) - baseHy) * r,
      unit: baseUnit + (Math.min(w, refH) * 0.42 - baseUnit) * r, w, h, areaW: areaW + (w - areaW) * r, band, k, u,
    };
  }
  /** Where a swollen memory is held up to be seen: just above the heart. */
  private stage(g: Geo, rs: number): Point { return [g.cx, Math.max(rs + 8, g.cy - (0.236 * g.unit + 36 + rs))]; }
  private stageRadius(g: Geo) { return Math.max(22, Math.min(36, 0.042 * Math.min(g.areaW, g.h))) * (1 - 0.3 * g.k) * (1 + 0.32 * ease(this.rsbK)); }
  private resolve(a: Anchor): Point | null {
    if (a === 'heart') { const g = this.geo(); return [g.cx, g.cy]; }
    if (Array.isArray(a)) return a;
    const o = this.orbs.get(a.id);
    return o ? [o.x, o.y] : null;
  }
  private now() { return (performance.now() - this.start) / 1000; }

  // ---------- memories ----------
  /** The user's own memories. Each becomes one orb; rings are a pure function of ids, dates and receipts. */
  setMemories(list: FieldMemory[]) {
    const seen = new Set<string>();
    this.memList = list.filter(m => !seen.has(m.id) && seen.add(m.id)).slice(0, MAX_ORB * 2);
    this.layout();
  }
  /** Raises from the user's Backfill receipts: raised memories wear gold and sit nearest the heart. */
  setBoosts(boosts: Map<string, number>) {
    this.boosts = new Map(boosts);
    for (const [id, v] of this.localBoosts) if (!this.boosts.has(id)) this.boosts.set(id, v);
    this.layout();
  }
  has(id: string) { return this.orbs.has(id); }

  private ensure(m: FieldMemory, hidden: boolean) {
    if (!this.memList.some(x => x.id === m.id)) {
      this.memList = [m, ...this.memList].slice(0, MAX_ORB * 2);
      this.layout();
    }
    const o = this.orbs.get(m.id);
    if (o && hidden && o.alpha < 0.05) o.hidden = true;
  }

  /**
   * A sky of small lights around the heart: what came back and the newest sit nearer, older
   * memories further out toward the edges. Each keeps an angle of its own (from its id) and the
   * lights are relaxed apart, so a memory arriving only nudges its neighbours.
   */
  private layout() {
    const boost = (m: FieldMemory) => this.boosts.get(m.id) ?? 0;
    const newest = (a: FieldMemory, b: FieldMemory) => b.createdAt.localeCompare(a.createdAt);
    const keep = (m: FieldMemory) => this.kept.has(m.id);
    const head = this.memList.filter(keep);
    const raised = this.memList.filter(m => !keep(m) && boost(m) > 0).sort((a, b) => boost(b) - boost(a) || newest(a, b));
    const rest = [...raised.slice(6), ...this.memList.filter(m => !keep(m) && boost(m) <= 0)].sort(newest);
    const order = [...head, ...raised.slice(0, 6), ...rest].slice(0, MAX_ORB);
    const n = order.length;
    const pts = order.map((m, k) => {
      const rank = n > 1 ? k / (n - 1) : 0;
      const rho = 0.48 + 0.6 * Math.sqrt(rank) + (hashStr(`${m.id}:r`) - 0.5) * 0.14;
      const a = TAU * hashStr(`${m.id}:a`);
      return { m, rank, x: Math.cos(a) * rho, y: Math.sin(a) * rho };
    });
    const gap = Math.min(0.22, 0.62 * Math.sqrt(3 / Math.max(1, n)));
    for (let pass = 0; pass < 14; pass++) {
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const p = pts[i], q = pts[j];
        const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1e-6;
        if (d < gap) { const push = (gap - d) / 2 / d; p.x -= dx * push; p.y -= dy * push; q.x += dx * push; q.y += dy * push; }
      }
      // Keep clear of the heart so orbiting crystal gems frame it cleanly.
      for (const p of pts) { const d = Math.hypot(p.x, p.y); if (d < 0.54) { p.x *= 0.54 / d; p.y *= 0.54 / d; } }
    }
    const next = new Map<string, Orb>();
    for (const p of pts) {
      const prev = this.orbs.get(p.m.id);
      const o: Orb = prev ?? {
        m: p.m, rank: p.rank, theta: 0, rho: 0, x: 0, y: 0, r: 0, alpha: 0, hidden: false, rgb: LILAC, h: hashStr(p.m.id),
        gold: 0, swell: 0, swellAt: -1e9, releasedAt: -1e9, focus: 0, flareAt: -1e9, tealAt: -1e9, hush: 0, glimAt: -1e9,
      };
      o.m = p.m; o.rank = p.rank; o.theta = Math.atan2(p.y, p.x); o.rho = Math.hypot(p.x, p.y);
      // One family of light: lilac, carrying a quiet tint of the memory's kind.
      o.rgb = mix3(LILAC, rgb(kindColor(p.m.nodeType)), 0.7);
      next.set(p.m.id, o);
    }
    this.orbs = next;
    this.orbOrder = [...next.values()];
    this.syncPhysarumFromOrbs();
  }

  // ---------- cross-browser physics layers (#1 Kerr, #3 MLS-MPM, #5 Physarum, EDR) ----------
  setKerrState(state: Partial<KerrSingularityState>) {
    this.kerr = { ...this.kerr, ...state };
  }
  setCausalEdges(edges: CausalEdgeSpec[]) {
    this.physarum?.setEdges(edges);
  }
  setCounterfactualDisabled(disabledIds: Iterable<string>) {
    this.counterfactualDisabled = new Set(disabledIds);
    this.syncPhysarumFromOrbs();
  }
  setEmotionalPhase(phase: MpmEmotionalPhase) {
    this.mpm?.setEmotionalPhase(phase);
  }
  triggerSupersedesShatter(strength = 1.0) {
    this.mpm?.triggerSupersedesShatter(strength);
  }
  physicsStats() {
    return {
      backend: this.webgl ? ('webgl2' as const) : ('webgpu' as const),
      tier: this.tier,
      hdrActive: this.hdrActive,
      edrPeak: this.edrPeak,
      maxDpr: this.maxDpr,
      mpmParticles: this.mpm?.particleCount ?? 0,
      mpmGrid: this.mpm?.gridDim ?? 0,
      physarumAgents: this.physarum?.agentCount ?? 0,
      physarumSize: this.physarum?.size ?? 0,
      kerrMass: this.kerr.mass,
      counterfactualDisabledCount: this.counterfactualDisabled.size,
    };
  }
  private syncPhysarumFromOrbs() {
    if (!this.physarum || !this.orbOrder.length) return;
    const edges: CausalEdgeSpec[] = [];
    const seenPairs = new Set<string>();
    const pool = this.orbOrder.slice(0, 64);

    // Group orbs by shared meaningful tags so Physarum veins represent real semantic/entity links.
    const byTag = new Map<string, Orb[]>();
    for (const o of pool) {
      const tags = o.m.tags.filter(isMeaningfulTag);
      for (const tg of tags) {
        let group = byTag.get(tg);
        if (!group) { group = []; byTag.set(tg, group); }
        group.push(o);
      }
    }

    const pushEdge = (a: Orb, b: Orb, weightBoost = 0) => {
      if (a.m.id === b.m.id || edges.length >= 28) return;
      const pairKey = a.m.id < b.m.id ? `${a.m.id}|${b.m.id}` : `${b.m.id}|${a.m.id}`;
      if (seenPairs.has(pairKey)) return;
      seenPairs.add(pairKey);
      const ax = 0.5 + Math.cos(a.theta) * Math.min(0.42, a.rho * 0.34);
      const ay = 0.5 + Math.sin(a.theta) * Math.min(0.42, a.rho * 0.34);
      const bx = 0.5 + Math.cos(b.theta) * Math.min(0.42, b.rho * 0.34);
      const by = 0.5 + Math.sin(b.theta) * Math.min(0.42, b.rho * 0.34);
      const active = !this.counterfactualDisabled.has(a.m.id) && !this.counterfactualDisabled.has(b.m.id);
      const boost = Math.max(this.boosts.get(a.m.id) ?? 0, this.boosts.get(b.m.id) ?? 0);
      edges.push({
        id: `${a.m.id}->${b.m.id}`,
        ax,
        ay,
        bx,
        by,
        weight: Math.min(1, 0.24 + (a.m.retention + b.m.retention) * 0.26 + boost * 0.3 + weightBoost),
        active,
      });
    };

    const sortedGroups = [...byTag.values()]
      .filter(g => g.length >= 2)
      .sort((g1, g2) => g2.length - g1.length);
    for (const group of sortedGroups) {
      for (let i = 0; i < group.length - 1 && edges.length < 28; i++) {
        pushEdge(group[i], group[i + 1], 0.08);
      }
      if (group.length >= 3 && edges.length < 28) {
        pushEdge(group[0], group[group.length - 1], 0.04);
      }
    }

    // Fallback only when no shared-tag pairs exist yet (e.g. untagged starter notes).
    if (edges.length === 0 && pool.length >= 2) {
      const fallbackCount = Math.min(6, pool.length - 1);
      for (let i = 0; i < fallbackCount; i++) {
        pushEdge(pool[i], pool[i + 1], -0.08);
      }
    }
    this.physarum.setEdges(edges);

    // Derive Kerr unspoken center of mass if a cluster of suppressed/constraint memories lacks recall boost.
    const constraints = this.orbOrder.filter(o => o.m.tags.some(tg => /constraint|boundary|fear|unspoken/i.test(tg)));
    if (constraints.length >= 4 && this.kerr.mass < 0.05) {
      const anchor = constraints[0];
      const kState = deriveKerrSingularity({
        unspokenCount: constraints.length,
        conflictWeight: Math.min(1, constraints.length / 8),
        anchorUv: [
          0.5 + Math.cos(anchor.theta) * Math.min(0.32, anchor.rho * 0.24),
          0.5 + Math.sin(anchor.theta) * Math.min(0.32, anchor.rho * 0.24),
        ],
      });
      this.kerr = kState;
    }
  }

  // ---------- the window and the person ----------
  /** Where the chat starts (CSS px). Narrow windows put the chat over the whole field. */
  setPanel(leftCssPx: number, narrow = false) { this.panelLeft = leftCssPx; this.narrow = narrow; }
  setCursor(px: number, py: number, inside: boolean) { this.cursor = [px, py, inside ? 1 : 0]; }
  setActive(on: boolean) { this.active = on; if (on) this.loop(); }
  /** Optional extra dimming toggle for low-distraction serene reading. */
  setCalmMode(calm: boolean) {
    this.calmMode = !!calm;
    if (this.reduced) this.calmK = this.calmMode ? 1 : 0;
  }
  /** Sync Universe pan/zoom camera (default 0, 0, 1) so orbs & backdrop apply a gentle 0.35x parallax offset/scale when in Universe. */
  setCamera(panX = 0, panY = 0, zoom = 1) {
    this.camPanX = Number.isFinite(panX) ? panX : 0;
    this.camPanY = Number.isFinite(panY) ? panY : 0;
    this.camZoom = Number.isFinite(zoom) && zoom > 0 ? Math.max(0.4, Math.min(3.0, zoom)) : 1;
  }
  /** Optional explicit replay toggle so Physarum & orbs know when a salience replay is running. */
  setReplayActive(active: boolean) {
    this.replayActive = !!active;
  }
  /** The composer has focus: the heart turns a little toward the chat. */
  setTyping(focused: boolean) {
    if (focused) {
      this.heatFloor = 0.05;
      this.heat = Math.max(this.heat, 0.08);
    } else {
      this.heatFloor = 0;
    }
  }
  setReduced(on:boolean){this.reduced=on;}
  setImmersiveTyping(on:boolean){
    if(this.composing===on)return;
    this.composing=on;
    this.resize();
  }
  /** Launch the 7.2-second "Welcome to STARA" Introduction Scene: pink beats -> warm champagne gold -> universe shine -> direct morph into first page! */
  startIntroScene(durationSec = 7.2) {
    if (this.reduced) {
      this.introAt = -1e9;
      this.introMorph = 0;
      this.introGold = 0;
      this.introShine = 0;
      return;
    }
    const t = this.now();
    this.introAt = t;
    this.introDur = durationSec;
    this.introMorph = 1;
    this.beatAt = t;
    this.wakeAt = t - 1.2;
    this.haptic([24, 90, 18]);
    this.hapticTimers.push(setTimeout(() => this.haptic([42, 75, 28]), 2300));
  }
  skipIntroScene() {
    const t = this.now();
    if (this.introAt > -1e8 && t - this.introAt < this.introDur - 1.1) {
      this.introAt = t - (this.introDur - 1.1);
    }
  }
  /** Real-time Audio-Reactive Heart: pipes neural voice RMS & high-frequency breath into the Heart's beat & shimmer. */
  setVoiceEnvelope(rms: number, treble = 0) {
    this.voiceRms = clamp01(rms);
    this.voiceTreble = clamp01(treble);
  }
  /** A key in the composer: a soft beat in the heart, and subtle listening warmth. */
  keystroke(y: number) {
    this.keyY = y;
    this.keyAt = this.now();
    this.heat = Math.min(0.28, this.heat + 0.05);
  }
  setThinking(on: boolean) { this.thinking = on ? 1 : 0; }
  /** No input for a while: the beat slows and the light rests. Coming back wakes it with a beat. */
  setIdle(on: boolean) { if (this.idle && !on) this.beatAt = -1e9; this.idle = on; }

  /** The nearest orb under a point (CSS px), for hover and click. */
  pick(px: number, py: number): string | null {
    let best: string | null = null, bd = Infinity;
    for (const o of this.orbOrder) {
      if (o.alpha < 0.25) continue;
      const d = Math.hypot(o.x - px, o.y - py);
      if (d < Math.max(o.r + 6, 10) && d < bd) { bd = d; best = o.m.id; }
    }
    return best;
  }
  /** Where a memory's orb is right now (CSS px), shown or still waiting hidden in its place. */
  orbAt(id: string): OrbView | null {
    const o = this.orbs.get(id);
    return o && o.r > 0 ? { x: o.x, y: o.y, r: o.r } : null;
  }
  memory(id: string): FieldMemory | null { return this.orbs.get(id)?.m ?? null; }

  // ---------- moments ----------
  focus(id: string | null) { this.focusId = id; }
  /** Memories a reply or replay used light up in order. */
  flare(ids: string[]) {
    const t = this.now();
    const matched = ids.filter(id => this.orbs.has(id)).slice(0, 12);
    if (matched.length) this.lastFlareAt = t;
    matched.forEach((id, k) => { this.orbs.get(id)!.flareAt = t + k * 0.14; });
  }
  /**
   * A shooting star from one anchor to another, crossing in `head` seconds. Returns its id.
   * `loop` keeps shooting (every 1.4 s) until unthread; dur Infinity holds it until then.
   */
  thread(from: Anchor, to: Anchor, tone: Tone, dur = 1.1, head = 0.6, loop = false): number {
    const id = ++this.threadId;
    this.threads = [...this.threads, { from, to, tone, at: this.now(), head, dur, id, loop }].slice(-THREADS);
    return id;
  }
  unthread(id: number) {
    const th = this.threads.find(x => x.id === id);
    if (th) th.dur = Math.max(0, this.now() - th.at) + 0.5;
  }

  /**
   * Something came back: the heart takes one poised breath (amp: 0.28), a gold thread reaches the
   * old memory, direct tag-sharing peers warm gently, and the recalled orb rises smoothly to the stage.
   */
  swell(id: string, entity?: string): boolean {
    const o = this.orbs.get(id);
    if (!o) return false;
    const t = this.now();
    this.surge = { at: t, amp: this.reduced ? 0.14 : 0.28, gold: 1 };
    this.rsbEntity = entity ?? null;
    this.rsbFocusPrimed = false;
    this.thread('heart', { id }, 'gold', 1.1, 0.7);
    if (entity) {
      [...this.orbs.values()].filter(x => x.m.id !== id && x.m.tags.includes(entity))
        .sort((a, b) => b.m.createdAt.localeCompare(a.m.createdAt)).slice(0, 8)
        .forEach((x, k) => { x.flareAt = t + 0.12 + k * 0.09; });
    }
    o.hidden = false;
    o.swellAt = t + 0.45; o.releasedAt = -1e9;
    if (!this.reduced) this.staged = id;
    return true;
  }
  /** Subtle 3D gyroscope tilt parallax (-1..1 on X and Y) from mobile DeviceOrientation. */
  setTilt(x: number, y: number) {
    this.tilt = [Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y))];
  }
  private haptic(pattern: number | number[]) {
    if (this.reduced || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation;
    if (ua && !ua.hasBeenActive) return;
    try { navigator.vibrate(pattern); } catch { /* desktop or iOS Safari without vibrate */ }
  }
  /** Launch the 4.4-second Chiaroscuro RSB scene ("Dim the Sky, Part the Universe, Light the One Memory"). */
  startRsbScene(opts: { mode?: RsbSceneMode; importance?: number; durationSec?: number } | number = {}) {
    const t = this.now();
    const cfg = typeof opts === 'number' ? { durationSec: opts } : opts;
    this.rsbMode = cfg.mode ?? 'eureka';
    this.rsbImp = clamp01(cfg.importance ?? 0.72);
    this.rsbAt = t;
    const rawDur = cfg.durationSec ?? Math.min(4.4, RSB_TIMING?.totalSec ?? 4.4);
    this.rsbDur = Math.max(1.8, rawDur > 4.6 ? 4.4 : rawDur);
    // Single poised breath (amp: 0.28): avoid double-surging if swell() just breathed moments ago.
    if (t - this.surge.at > 1.5) {
      this.surge = { at: t, amp: this.reduced ? 0.14 : 0.28, gold: 1 };
    }
    this.beatAt = t;
    this.haptic([16, 85, 12]);
    const detTimer = setTimeout(() => this.haptic([24, 80, 16]), 1650);
    this.hapticTimers.push(detTimer);
  }
  /** Gracefully ease out of the RSB scene if skipped early. */
  endRsbScene() {
    const t = this.now();
    if (t - this.rsbAt < this.rsbDur - 0.65) this.rsbAt = t - (this.rsbDur - 0.65);
  }
  /** Where an orb is on screen right now, without touching it. */
  where(id: string): OrbView | null {
    const o = this.orbs.get(id);
    return o && !o.hidden ? { x: o.x, y: o.y, r: o.r } : null;
  }
  /** The swollen orb lets go of its light (the app flies it to What came back) and settles, stronger. */
  release(id: string): OrbView | null {
    const o = this.orbs.get(id);
    if (!o) return null;
    const view = { x: o.x, y: o.y, r: o.r };
    o.releasedAt = this.now();
    if (this.staged === id) {
      this.staged = null;
      this.rsbEntity = null;
    }
    this.localBoosts.set(id, Math.max(this.localBoosts.get(id) ?? 0, 0.35));
    if (!this.boosts.has(id)) { this.boosts.set(id, 0.35); this.layout(); }
    return view;
  }
  /** A memory came back while the field was away: no swell or flight, it just settles in gold. */
  settle(id: string) {
    this.localBoosts.set(id, Math.max(this.localBoosts.get(id) ?? 0, 0.35));
    if (!this.boosts.has(id)) { this.boosts.set(id, 0.35); this.layout(); }
    const o = this.orbs.get(id);
    if (o) o.flareAt = this.now() + 0.3;
  }
  /** The heart's centre and half-width (CSS px): where your words go in. */
  heart(): OrbView { const g = this.geo(); return { x: g.cx, y: g.cy, r: 0.26 * g.unit }; }
  /** Interactive Heart Echo: tapping the heart sends a warm golden pulse ring across the sky and illuminates top stored memories. */
  tapHeart() {
    const t = this.now();
    this.tapAt = t;
    this.beatAt = t;
    this.surge = { at: t, amp: this.reduced ? 0.14 : 0.32, gold: 1 };
    this.haptic([22, 75, 16]);
    if (!this.reduced && this.orbOrder.length) {
      const top = this.orbOrder.filter(o => !o.hidden && o.alpha > 0.05).slice(0, 3);
      for (const o of top) {
        o.flareAt = t + 0.12;
        this.thread('heart', { id: o.m.id }, 'gold', 1.15, 0.42);
      }
    }
  }
  /** #4 Counterfactual Ripple Map: attenuate luminance & alpha of downstream stars in 0.5s. */
  setCounterfactualDim(dimmedIds: Set<string> | null, originId: string | null = null) {
    this.cfDimIds = dimmedIds && dimmedIds.size ? new Set(dimmedIds) : null;
    this.cfOriginId = originId;
    if (originId) {
      const o = this.orbs.get(originId);
      if (o) o.flareAt = this.now();
    }
  }
  /** #10 Orbit Drift Seismograph: physically migrate stars outward & shift violet along FSRS-6 R(t+days). */
  setOrbitDriftDays(offsetDays: number) {
    this.driftDays = Math.max(0, Math.min(365, Number.isFinite(offsetDays) ? offsetDays : 0));
  }
  /** #5 Event-Locked Time Capsule Stars: render dormant sapphire stars orbiting Stara's Heart. */
  setCapsuleStars(capsules: { id: string }[]) {
    this.capsuleStars = capsules.slice(0, 12).map((c, idx) => ({
      id: c.id,
      angle: hashStr(c.id) * TAU + idx * 0.4,
      rho: 0.42 + (hashStr(`${c.id}:r`) * 0.24),
    }));
  }
  /** The heart takes something in: one soft beat. */
  takeIn() { this.surge = { at: this.now(), amp: this.reduced ? 0.12 : 0.24, gold: 0 }; }
  /** Vestige saved it: the heart threads the new memory into its place, and the orb is born there. */
  born(m: FieldMemory) {
    this.ensure(m, true);
    if (this.reduced) { this.reveal(m.id); return; }
    this.thread('heart', { id: m.id }, 'violet', 0.85, 0.5);
    setTimeout(() => this.reveal(m.id), 450);
  }
  /** Make sure a memory has an orb (one that came back may be older than the newest 200). */
  place(m: FieldMemory) {
    this.kept.add(m.id);
    this.ensure(m, false);
    if (!this.orbs.has(m.id)) this.layout();
  }
  /** A new memory: its orb waits hidden in its place until the light that carries it arrives. */
  arrive(m: FieldMemory) { this.ensure(m, true); }
  reveal(id: string) {
    const o = this.orbs.get(id);
    if (!o) return;
    o.hidden = false; o.alpha = Math.max(o.alpha, 0.6);
    // A gold beat (something came back) is never overwritten by a new memory's softer one.
    if (!(this.surge.gold > 0 && this.now() - this.surge.at < 1.5)) this.surge = { at: this.now(), amp: 0.26, gold: 0 };
    o.flareAt = this.now();
  }
  /** Another AI saved this memory: a teal light comes in from the field's edge. */
  comet(m: FieldMemory) {
    this.ensure(m, true);
    const o = this.orbs.get(m.id);
    if (!o) return;
    const g = this.geo();
    // Aim from the orb's own place (a new orb has not moved there yet), entering from the
    // field edge nearest it, so the light never crosses the heart.
    const baseOrbVel = this.reduced ? 0 : (0.068 / (0.40 + o.rho)) * (o.h > 0.28 ? 1 : -0.82);
    const th = o.theta + this.spin + this.orbPhase * baseOrbVel;
    const cos = Math.cos(th);
    const tx = g.cx + cos * o.rho * (cos > 0 ? g.hxR : g.hx), ty = g.cy + Math.sin(th) * o.rho * g.hy;
    if (o.r === 0) { o.x = tx; o.y = ty; o.r = 1; }
    const fromTop = ty < g.cy;
    // Never from the right: that edge is the seam beside the chat, and this light comes from outside.
    const edge: Point = tx < g.cx && (g.cx - tx) / g.hx > Math.abs(ty - g.cy) / g.hy
      ? [-20, ty + (fromTop ? -1 : 1) * 0.25 * g.hy]
      : [tx + (tx < g.cx ? -1 : 1) * 0.2 * g.hx, fromTop ? -20 : g.h + 20];
    this.thread(edge, { id: m.id }, 'teal', 1.35, 0.9);
    o.tealAt = this.now() + 0.9;
    setTimeout(() => { o.hidden = false; o.flareAt = this.now(); }, this.reduced ? 0 : 900);
  }
  /** Move the camera: Talk's open area, or the overview's sky band across the top. */
  setRoom(room: Room) {
    if (this.room !== room && room !== 'universe' && room !== 'person') {
      this.camPanX = 0; this.camPanY = 0; this.camZoom = 1;
    }
    this.room = room;
    if (this.reduced) {
      this.roomK = room === 'talk' ? 0 : 1;
      this.uniK = room === 'universe' || room === 'person' ? 1 : 0;
      this.perK = room === 'person' ? 1 : 0;
    }
  }
  /** Shooting stars from a memory's light to any point on the page while it is hovered. */
  linkTo(id: string, p: Point, tone: Tone = 'violet'): number | null {
    if (!this.orbs.has(id)) return null;
    return this.thread({ id }, p, tone, Infinity, 1.1, true);
  }
  /** A light between an orb and a place in the chat while it is hovered. */
  link(id: string, y: number, tone: Tone = 'violet'): number | null {
    if (!this.orbs.has(id) || this.narrow || this.panelLeft <= 0) return null;
    return this.thread({ id }, [this.panelLeft, y], tone, Infinity, 1.1, true);
  }
  /** Takes away a light that was only ever an example (the orientation's): no boost, no place, no trace. */
  forget(id: string) {
    this.kept.delete(id);
    this.boosts.delete(id);
    this.localBoosts.delete(id);
    if (this.staged === id) { this.staged = null; this.rsbEntity = null; }
    this.memList = this.memList.filter(m => m.id !== id);
    this.layout();
  }
  /** Opening the app: the first beat, then the rings fade in from the heart outward. */
  wake() { this.wakeAt = this.now(); this.beatAt = this.wakeAt; }

  /**
   * A quiet shooting star somewhere in the open sky, clear of the heart and of the chat: it carries
   * no event, so it stays thinner and dimmer than the lights that do.
   */
  private spawnMeteor(g: Geo, t: number) {
    if (this.meteors.length >= 2) return;
    const right = this.narrow || this.panelLeft <= 0 ? g.w : this.panelLeft + (g.w - this.panelLeft) * g.k;
    for (let tries = 0; tries < 6; tries++) {
      const a: Point = [24 + this.sky() * (right - 48), 20 + this.sky() * g.h * 0.7];
      const ang = (0.25 + this.sky() * 0.5) * (this.sky() < 0.5 ? 1 : -1);
      const len = 140 + this.sky() * 200;
      const dir = this.sky() < 0.5 ? 1 : -1;
      const b: Point = [a[0] + Math.cos(ang) * len * dir, a[1] + Math.abs(Math.sin(ang)) * len];
      if (b[0] < 12 || b[0] > right - 12 || b[1] > g.h - 12) continue;
      // Never through the heart: the heart leads, and the sky moves around it.
      const ax = b[0] - a[0], ay = b[1] - a[1];
      const s = clamp01(((g.cx - a[0]) * ax + (g.cy - a[1]) * ay) / (ax * ax + ay * ay));
      if (Math.hypot(a[0] + ax * s - g.cx, a[1] + ay * s - g.cy) < 0.55 * g.unit) continue;
      this.meteors.push({ a, b, at: t, dur: 0.9 + this.sky() * 0.5 });
      return;
    }
  }

  // ---------- frame ----------
  loop() {
    if (this.raf || (!this.device&&!this.webgl) || this.lost || this.destroyed) return;
    const tick = (ms: number) => {
      this.raf = 0;
      if (!this.active || document.hidden || this.lost || this.destroyed) return;
      const t = (ms - this.start) / 1000;
      // Leave GPU/CPU time for touch input and local inference on phones. The
      // same heart geometry and memory particles still render on every frame.
      if(__WEB__&&this.canvas.clientWidth<768&&t-this.last<1/30-.001){this.raf=requestAnimationFrame(tick);return;}
      const dt = Math.min(Math.max(t - this.last, 0), 0.05);
      this.last = t;
      const dpr = this.pixelRatio();
      const targetW = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
      const targetH = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
      if (targetW !== this.W || targetH !== this.H) {
        clearTimeout(this.resizeTimer);
        this.resize();
      }
      this.frame(t, dt);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private frame(t: number, dt: number) {
    // The camera glides between rooms over about a second.
    this.roomK += ((this.room === 'talk' ? 0 : 1) - this.roomK) * (1 - Math.exp(-dt * 3.2));
    this.uniK += ((this.room === 'universe' || this.room === 'person' ? 1 : 0) - this.uniK) * (1 - Math.exp(-dt * 3.2));
    this.perK += ((this.room === 'person' ? 1 : 0) - this.perK) * (1 - Math.exp(-dt * 2.6));
    this.calmK += ((this.calmMode ? 1 : 0) - this.calmK) * (1 - Math.exp(-dt * 4.0));

    // Chiaroscuro 4.4s RSB envelope: smooth 0..0.85s parting open, 1.65..3.45s breathWave, 3.35..4.40s closing.
    const rsbElapsed = t - this.rsbAt;
    const rsbActive = !this.reduced && rsbElapsed >= 0 && rsbElapsed < this.rsbDur;
    const rsbPhase = rsbActive ? clamp01(rsbElapsed / this.rsbDur) : 0;
    const closeStart = Math.min(3.35, Math.max(0.9, this.rsbDur - 1.05));
    const closeEnd = Math.min(this.rsbDur, closeStart + 1.05);
    const rsbPartingRaw = !rsbActive ? 0
      : rsbElapsed < 0.85 ? ease(rsbElapsed / 0.85)
      : rsbElapsed > closeStart ? 1 - ease((rsbElapsed - closeStart) / Math.max(0.35, closeEnd - closeStart))
      : 1;
    this.rsbK += (rsbPartingRaw - this.rsbK) * (1 - Math.exp(-dt * 3.8));
    const rsb = ease(this.rsbK);
    const rsbParting = rsbActive ? rsbPartingRaw : rsb;
    const rsbBreathWave = rsbActive && rsbElapsed >= 1.65 && rsbElapsed <= 3.45
      ? ease((rsbElapsed - 1.65) / (3.45 - 1.65))
      : 0;
    const breathBell = Math.sin(rsbBreathWave * Math.PI);

    // Subtle stillness pause right before the breath wave opens.
    let rsbFreeze = 0;
    if (rsbActive && rsbElapsed >= 1.05 && rsbElapsed <= 1.62) {
      const fIn = ease((rsbElapsed - 1.05) / 0.22);
      const fOut = 1 - ease((rsbElapsed - 1.38) / 0.24);
      rsbFreeze = clamp01(fIn * fOut) * 0.65;
    }
    const rsbShockAge = rsbBreathWave > 0 ? rsbBreathWave : -1;
    const rsbPulse = rsb > 0.001 ? (0.30 + 0.70 * breathBell) * (1 - 0.5 * rsbFreeze) : 0;

    // 7.4s "Welcome to Stara" Introduction Scene: calm rose heartbeats -> soft 2.2s warm champagne-gold bloom -> velvet glide into first page!
    const introElapsed = t - this.introAt;
    const introActive = !this.reduced && introElapsed >= 0 && introElapsed < this.introDur;
    if (introActive) {
      const fadeIn = ease(introElapsed / 0.9);
      const morphOut = introElapsed > 5.2 ? 1 - ease((introElapsed - 5.2) / Math.max(0.5, this.introDur - 5.2)) : 1;
      this.introMorph = morphOut;
      const goldIn = ease((introElapsed - 2.15) / 2.05);
      this.introGold = goldIn * morphOut * fadeIn;
      const shineIn = ease((introElapsed - 2.35) / 1.95);
      this.introShine = shineIn * morphOut * fadeIn * 0.62;
    } else {
      this.introMorph += (0 - this.introMorph) * (1 - Math.exp(-dt * 4.5));
      this.introGold += (0 - this.introGold) * (1 - Math.exp(-dt * 4.5));
      this.introShine += (0 - this.introShine) * (1 - Math.exp(-dt * 4.5));
    }
    this.voiceRms *= Math.exp(-dt * 12);
    this.voiceTreble *= Math.exp(-dt * 14);
    const g = this.geo();
    const d = this.dpr;
    const u = this.uniforms;
    u.fill(0);
    const wake = this.reduced ? 1 : clamp01((t - this.wakeAt) / 2.4);
    this.heat = Math.max(this.heatFloor, this.heat * Math.exp(-dt / 1.1));
    this.idleLevel += ((this.idle ? 1 : 0) - this.idleLevel) * (1 - Math.exp(-dt / 1.5));
    this.thinkLevel += (this.thinking - this.thinkLevel) * (1 - Math.exp(-dt * 6.5));

    // In Universe (g.u > 0.01), slow orbital drift to 0.2x so background stars stay serene behind Constellation SVG.
    const uniSlow = g.u > 0.01 ? 1 - 0.8 * g.u : 1;
    this.orbPhase += dt * uniSlow;

    // Heartbeat: calm and poised at rest, quicker while thinking, slow when the person is away.
    const period = this.thinking ? 0.95 : this.idle ? 2.1 : 1.75;
    if (t - this.beatAt >= period) this.beatAt = t;
    const ph = t - this.beatAt;
    if (!this.reduced) {
      this.spin = (this.spin + dt * 0.020 * (1 - 0.5 * this.idleLevel) * uniSlow) % TAU;
      if (t >= this.nextGlim && this.orbOrder.length) {
        const pool = this.orbOrder.filter(o => !o.hidden && o.alpha > 0.05);
        const o = pool[Math.floor(this.sky() * pool.length)];
        if (o) o.glimAt = t;
        this.nextGlim = t + 0.55 + this.sky() * 1.1;
      }
      if (t >= this.nextMeteor && g.u < 0.5 && rsb < 0.1) {
        this.spawnMeteor(g, t);
        this.nextMeteor = t + 2.8 + this.sky() * 4.2;
      }
    }
    let beat = 0.46 * Math.exp(-(((ph - 0.04) / 0.055) ** 2)) + 0.26 * Math.exp(-(((ph - 0.24) / 0.065) ** 2));
    const kt = t - this.keyAt;
    beat += (kt >= 0 && kt < 1 ? 0.18 * Math.exp(-kt / 0.14) : 0) + 0.28 * rsb * breathBell + 0.48 * this.voiceRms + 0.22 * this.introShine;
    if (this.reduced) beat *= 0.4;
    const sd = t - this.surge.at;
    const surge = (sd < 0 ? 0 : this.surge.amp * Math.min(1, sd / 0.08) * Math.exp(-sd / 0.55)) + 0.30 * this.voiceTreble + 0.22 * this.introShine;

    // The heart leans toward the chat while you type, toward your cursor, and shifts in 3D parallax with phone gyroscope tilt.
    const target: [number, number] = [this.heat * 0.025 + this.tilt[0] * 0.05, this.tilt[1] * 0.04];
    if (this.cursor[2]) { target[0] += (this.cursor[0] - g.cx) / g.w * 0.026; target[1] += (this.cursor[1] - g.cy) / g.h * 0.026; }
    const kl = 1 - Math.exp(-dt * 3);
    this.lean = [this.lean[0] + (target[0] - this.lean[0]) * kl, this.lean[1] + (target[1] - this.lean[1]) * kl];

    // Universe camera 0.35x gentle parallax offset & scale (active only when g.u > 0.01).
    const parAmt = g.u > 0.01 ? 0.35 * g.u : 0;
    const parOffX = this.camPanX * parAmt;
    const parOffY = this.camPanY * parAmt;
    const parScale = 1 + (this.camZoom - 1) * parAmt;

    // Counterfactual or Replay activity flag for Universe Physarum & orb boosting.
    const cfActive = this.counterfactualDisabled.size > 0 || (this.cfDimIds !== null && this.cfDimIds.size > 0) || this.cfOriginId !== null;
    const replayOrFlareActive = this.replayActive || (t - this.lastFlareAt < 2.4);
    const boostUniverseActivity = g.u > 0.01 && (cfActive || replayOrFlareActive);
    this.physBoostK += ((boostUniverseActivity ? 1 : 0) - this.physBoostK) * (1 - Math.exp(-dt * 4.2));

    // Crystal star-gems orbit gracefully on differential Keplerian rings around the Heart.
    const k = 1 - Math.exp(-dt * 5.0);
    const kf = 1 - Math.exp(-dt * 8);
    const ka = 1 - Math.exp(-dt * 5);
    const rs = this.stageRadius(g);
    const sp = this.stage(g, rs);
    const staged = this.staged ? this.orbs.get(this.staged) : undefined;
    const stagedTags = staged ? new Set(staged.m.tags.filter(isMeaningfulTag)) : null;
    const clearR = Math.min(g.w, g.h) * 0.34;
    const partCenterX = sp[0];
    const partCenterY = sp[1] * 0.58 + g.cy * 0.42;

    const od = this.orbData;
    od.fill(0);
    let n = 0;
    const nowWallMs = Date.now();
    const maxMemOrbs = Math.max(1, MAX_ORB - this.capsuleStars.length);
    for (const o of this.orbOrder) {
      if (n >= maxMemOrbs) break;
      const isStaged = staged === o;
      const isRsbPeer = !isStaged && rsb > 0.005 && (
        (this.rsbEntity !== null && isMeaningfulTag(this.rsbEntity) && o.m.tags.includes(this.rsbEntity)) ||
        (stagedTags !== null && stagedTags.size > 0 && o.m.tags.some(tg => stagedTags.has(tg)))
      );

      const baseOrbVel = this.reduced ? 0 : (0.068 / (0.40 + o.rho)) * (o.h > 0.28 ? 1 : -0.82);
      const orbVel = baseOrbVel * uniSlow;
      void orbVel;
      const th = o.theta + this.spin + this.orbPhase * baseOrbVel;
      const cos = Math.cos(th);
      // #10 Orbit Drift Seismograph: physical FSRS-6 retrievability shifts rho outward & cools color to twilight violet.
      let rhoEff = o.rho;
      let driftCold = 0;
      if (this.driftDays > 0.1) {
        const ageDays = Math.max(0, (nowWallMs - (Date.parse(o.m.createdAt) || nowWallMs)) / 86_400_000) + this.driftDays;
        const stab = Math.max(3, clamp01(o.m.retention) * 18 * (1 + (this.boosts.get(o.m.id) ?? 0) * 1.4));
        const rFsrs = 1 / (1 + ageDays / (9 * stab));
        driftCold = clamp01((1 - rFsrs) * 1.45);
        rhoEff = Math.min(0.98, o.rho + driftCold * 0.36);
      }
      let tx = g.cx + cos * rhoEff * (cos > 0 ? g.hxR : g.hx);
      let ty = g.cy + Math.sin(th) * rhoEff * g.hy;

      if (parAmt > 0.001 && !isStaged) {
        tx = g.w * 0.5 + (tx - g.w * 0.5) * parScale + parOffX;
        ty = g.h * 0.5 + (ty - g.h * 0.5) * parScale + parOffY;
      }

      if (isStaged) {
        // Recalled memory rises serenely to the stage above the Heart with smooth cubic ease.
        const riseK = this.reduced ? 1 : ease((t - (o.swellAt - 0.45)) / 0.85);
        tx = tx + (sp[0] - tx) * riseK;
        ty = ty + (sp[1] - ty) * riseK;
      } else if (rsbParting > 0.004 || rsb > 0.004) {
        // Chiaroscuro radial parting: the 199 non-recalled orbs gently part outward beyond clearR = min(w, h) * 0.34.
        const partK = Math.max(rsbParting, rsb);
        const dx = tx - partCenterX;
        const dy = ty - partCenterY;
        const dist = Math.hypot(dx, dy) || 1e-4;
        const ux = dx / dist;
        const uy = dy / dist;
        const minR = isRsbPeer ? clearR * 0.84 : clearR;
        const partedDist = Math.sqrt(dist * dist + minR * minR);
        const pxTarget = Math.max(20, Math.min(g.w - 20, partCenterX + ux * partedDist));
        const pyTarget = Math.max(20, Math.min(g.h - 20, partCenterY + uy * partedDist));
        tx = tx + (pxTarget - tx) * partK;
        ty = ty + (pyTarget - ty) * partK;
      }

      if (!this.reduced && !isStaged) {
        const wig = (1 - 0.8 * g.u) * (1 - 0.65 * rsb);
        tx += Math.sin(t * 1.0 + o.h * 9) * 5.5 * wig;
        ty += Math.cos(t * 0.84 + o.h * 5) * 4.8 * wig;
      }
      if (o.r === 0 || this.reduced) { o.x = o.r === 0 ? g.cx : tx; o.y = o.r === 0 ? g.cy : ty; }
      const kOrb = rsb > 0.05 ? 1 - Math.exp(-dt * 4.2) : k;
      o.x += (tx - o.x) * kOrb; o.y += (ty - o.y) * kOrb;

      let sw = 0;
      if (o.swellAt > -1e8 && !this.reduced) {
        sw = ease((t - o.swellAt) / 0.80);
        if (o.releasedAt > -1e8) {
          sw *= 1 - ease((t - o.releasedAt) / 0.5);
          if (t - o.releasedAt > 0.5) { o.swellAt = -1e9; o.releasedAt = -1e9; }
        }
      }
      o.swell = sw;
      const boost = this.boosts.get(o.m.id) ?? 0;
      o.gold += ((boost > 0 ? 1 : 0) - o.gold) * k;
      const flare = Math.exp(-(((t - o.flareAt - 0.15) / 0.22) ** 2));
      const glim = this.reduced ? 0 : 0.45 * Math.exp(-(((t - o.glimAt - 0.5) / 0.55) ** 2)) * (1 - 0.75 * rsb);
      o.focus += ((this.focusId === o.m.id ? 1 : 0) - o.focus) * kf;
      const focus = Math.max(o.focus, flare);
      const teal = t >= o.tealAt ? Math.exp(-(t - o.tealAt) / 2.5) : 0;
      // Neighbours of the stage hush so the memory that came back is the only thing up there.
      const near = staged && !isStaged && Math.hypot(o.x - sp[0], o.y - sp[1]) < rs + o.r + 28 ? 1 : 0;
      o.hush += (near - o.hush) * ka;

      const twinkle = this.reduced ? 0 : 0.11 * Math.sin(t * (1.1 + 1.3 * o.h) + o.h * 40) * (1 - 0.7 * g.u);
      const rest = (boost > 0 ? 0.90 : 0.78) + twinkle;
      // Chiaroscuro RSB: non-recalled orbs dim (1 - 0.62 * rsb, rsbGold = 0); ONLY staged (1.0 gold) and direct tag peers (0.35 * rsb gold) warm up.
      const rsbDim = isStaged ? 1.0 : isRsbPeer ? 1.0 - 0.18 * rsb : 1.0 - 0.62 * rsb;
      const rsbGold = isStaged ? Math.max(rsb, sw) : isRsbPeer ? 0.35 * rsb : 0;
      const lit = sw > 0.01 ? 1 : clamp01(rest + 0.25 * this.heat + 0.65 * focus + teal + glim + (isRsbPeer ? 0.28 * rsb : 0));
      const disabledStar = this.counterfactualDisabled.has(o.m.id);
      const cfDimmed = this.cfDimIds ? this.cfDimIds.has(o.m.id) : false;
      const cfOrigin = this.cfOriginId === o.m.id;

      // In Universe (g.u > 0.01), attenuate ambient background orb alpha by (1 - 0.78 * g.u); boost only active replay/flared or counterfactual orbs.
      let uniAlphaScale = 1;
      if (g.u > 0.01 && !isStaged) {
        const baseUniAtten = 1 - 0.78 * g.u;
        const activeLift = cfOrigin ? 1 : focus > 0.04 ? clamp01(focus * 0.95) : (cfActive && !cfDimmed ? 0.42 : 0);
        uniAlphaScale = baseUniAtten + (1 - baseUniAtten) * activeLift;
      }

      const wakeK = this.reduced ? 1 : ease((t - this.wakeAt - 0.5 - o.rank) / 0.6);
      const targetAlpha = o.hidden ? 0 : wakeK * lit * rsbDim * uniAlphaScale * (disabledStar ? 0.14 : 1);
      o.alpha += (targetAlpha - o.alpha) * ka;

      const breathe = this.reduced ? 1 : 1 + 0.06 * Math.sin(t * TAU / 4.0 + o.h * TAU);
      const peerScale = isRsbPeer ? 1 + 0.14 * rsb : 1;
      const uniSizeScale = parAmt > 0.001 ? 1 + (parScale - 1) * 0.55 : 1;
      const star = (5.5 + 2.8 * clamp01(o.m.retention)) * (1 - 0.22 * o.rank) * (boost > 0 ? 1.15 : 1) * breathe * peerScale * uniSizeScale * (1 + 0.65 * focus + 0.24 * glim) * (1 - 0.45 * o.hush);
      o.r = star + (rs - star) * Math.max(0, sw);
      const cfAlpha = cfDimmed ? 0.12 : 1.0;
      const orbRgb = cfDimmed
        ? mix3(o.rgb, [0.34, 0.36, 0.52], 0.72)
        : driftCold > 0.05
          ? mix3(o.rgb, [0.58, 0.34, 0.98], driftCold * 0.78)
          : o.rgb;
      const restGold = isStaged ? 1 : isRsbPeer ? Math.max(o.gold * (1 - 0.4 * rsb), rsbGold) : o.gold * (1 - 0.82 * rsb);
      const j = n * 12;
      od[j] = o.x * d;
      od[j + 1] = o.y * d;
      od[j + 2] = (o.r * (cfDimmed ? 0.65 : cfOrigin ? 1.32 : 1 - 0.18 * driftCold)) * d;
      od[j + 3] = o.alpha * (1 - 0.85 * o.hush) * cfAlpha;
      od[j + 4] = orbRgb[0]; od[j + 5] = orbRgb[1]; od[j + 6] = orbRgb[2];
      od[j + 7] = (0.48 + 0.28 * this.heat + 0.20 * this.thinking + 0.75 * flare + 0.48 * o.focus + 0.45 * glim + (isStaged ? 0.55 * rsb : isRsbPeer ? 0.22 * rsb : 0) + (cfOrigin ? 0.60 : 0)) * (cfDimmed ? 0.18 : 1) * rsbDim;
      od[j + 8] = cfDimmed ? 0 : Math.max(restGold, rsbGold, cfOrigin ? 0.85 : 0);
      od[j + 9] = clamp01(sw);
      od[j + 10] = cfOrigin ? 1 : focus;
      od[j + 11] = teal;
      n++;
    }
    // #5 Event-Locked Time Capsule Stars: dormant luminous sapphire stars orbiting the Heart.
    for (let ci = 0; ci < this.capsuleStars.length && n < MAX_ORB; ci++) {
      const cap = this.capsuleStars[ci];
      const ang = cap.angle - this.spin * 1.4 + this.orbPhase * (this.reduced ? 0 : 0.055);
      let cxp = g.cx + Math.cos(ang) * cap.rho * (Math.cos(ang) > 0 ? g.hxR : g.hx);
      let cyp = g.cy + Math.sin(ang) * cap.rho * g.hy;
      if (parAmt > 0.001) {
        cxp = g.w * 0.5 + (cxp - g.w * 0.5) * parScale + parOffX;
        cyp = g.h * 0.5 + (cyp - g.h * 0.5) * parScale + parOffY;
      }
      if (rsbParting > 0.004 || rsb > 0.004) {
        const partK = Math.max(rsbParting, rsb);
        const dx = cxp - partCenterX, dy = cyp - partCenterY;
        const dist = Math.hypot(dx, dy) || 1e-4;
        const partedDist = Math.sqrt(dist * dist + clearR * clearR);
        cxp += (partCenterX + (dx / dist) * partedDist - cxp) * partK;
        cyp += (partCenterY + (dy / dist) * partedDist - cyp) * partK;
      }
      const pulse = this.reduced ? 0.85 : 0.78 + 0.22 * Math.sin(t * 2.0 + ci * 1.7);
      const capAlpha = 0.88 * pulse * (1 - 0.78 * g.u) * (1 - 0.62 * rsb);
      const j = n * 12;
      od[j] = cxp * d; od[j + 1] = cyp * d; od[j + 2] = (5.4 + 1.2 * pulse) * d; od[j + 3] = capAlpha;
      od[j + 4] = 0.22; od[j + 5] = 0.62; od[j + 6] = 1.0;
      od[j + 7] = 0.75 * pulse * (1 - 0.5 * rsb);
      od[j + 8] = 0; od[j + 9] = 0; od[j + 10] = 0.50; od[j + 11] = 0.60;
      n++;
    }

    const ts = t % 3600;
    u.set([this.W, this.H, this.W / this.H, d], 0);
    u.set([ts, dt, Math.sin(t * 0.6283), this.reduced ? 1 : 0], 4);
    u.set([this.cursor[0] * d, this.cursor[1] * d, this.cursor[2], this.heat], 8);
    u.set([g.cx * d, g.cy * d, g.unit * d, this.idleLevel], 12);
    const tapAge = t - this.tapAt;
    u.set([tapAge >= 0 && tapAge < 1.6 && !this.reduced ? tapAge : -1, period, kt >= 0 && kt < 1.2 && !this.reduced ? kt : -1, wake], 16);
    u.set([beat, surge, this.reduced ? -1 : ph, this.thinkLevel], 20);
    // Crisp low persistence at rest and capped at 0.42^(dt*60) during RSB so parted stars never smear into glare.
    const moving = Math.min(1, Math.max(Math.abs((this.room === 'talk' ? 0 : 1) - this.roomK), Math.abs((this.room === 'universe' || this.room === 'person' ? 1 : 0) - this.uniK), Math.abs((this.room === 'person' ? 1 : 0) - this.perK)) * 4);
    const baseTrail = Math.min(0.42, Math.pow(0.32 - 0.22 * moving, dt * 60));
    const trail = rsb > 0.08 ? Math.max(baseTrail, Math.pow(0.42, dt * 60)) : baseTrail;
    const centerStage = Math.max(rsb, ease(this.introMorph));
    const heartPresence = clamp01(1 - g.u);
    const basePanelX = this.narrow || this.panelLeft <= 0 ? 0 : this.panelLeft / g.w + (1.02 - this.panelLeft / g.w) * g.k;
    const panelX = basePanelX > 0 ? basePanelX + (1.05 - basePanelX) * centerStage : 0;
    // In Your universe the glass slides back down out of sight: the sky is the whole interface.
    const glassTop = g.k > 0.005 ? 1.02 + (g.band / g.h - 1.02) * g.k * (1 - g.u) : 0;
    u.set([panelX, this.calmK, this.primed ? 1 - trail : 1, this.narrow && g.k < 0.5 && centerStage < 0.5 ? 1 : 0], 24);

    // Warm HDR accent tuned per RSB mode using non-clipping champagne/rose/ember palette.
    const rsbMeta = RSB_SCENE_META[this.rsbMode];
    const rsbHdrAccent: [number, number, number] =
      this.rsbMode === 'embrace' ? GENTLE_HDR
      : this.rsbMode === 'alert' ? HEADSUP_HDR
      : mix3(GOLD_HDR, rsbMeta.accent, 0.32);

    // Lower resting physarumMix to 0.12 in Universe (instead of amplifying when heartPresence -> 0); boost only on counterfactual or replay.
    const restPhysMix = g.u > 0.01 ? this.physarumMix * (1 - g.u) + 0.12 * g.u : this.physarumMix;
    const effPhysMix = this.reduced ? 0 : restPhysMix + 0.40 * this.physBoostK;

    // Smoothly track staged recalled memory orb in U.v[26].xy so releasing at 3.35s glides rather than snapping.
    const rawFocusXUv = clamp01((staged ? staged.x : g.cx) / Math.max(1, g.w));
    const rawFocusYUv = clamp01((staged ? staged.y : g.cy) / Math.max(1, g.h));
    if (!this.rsbFocusPrimed || staged) {
      const kFoc = !this.rsbFocusPrimed ? 1 : 1 - Math.exp(-dt * 14);
      this.rsbFocusUv[0] += (rawFocusXUv - this.rsbFocusUv[0]) * kFoc;
      this.rsbFocusUv[1] += (rawFocusYUv - this.rsbFocusUv[1]) * kFoc;
      this.rsbFocusPrimed = true;
    } else {
      const kFocClose = 1 - Math.exp(-dt * 3.8);
      this.rsbFocusUv[0] += (rawFocusXUv - this.rsbFocusUv[0]) * kFocClose;
      this.rsbFocusUv[1] += (rawFocusYUv - this.rsbFocusUv[1]) * kFocClose;
    }

    u.set([glassTop, rsb, rsbPulse, rsbPhase], 32);
    u.set([rsbMeta.id, rsbShockAge, rsbFreeze * rsb, this.rsbImp], 84);
    u.set([rsbHdrAccent[0], rsbHdrAccent[1], rsbHdrAccent[2], rsb * (0.55 + 0.45 * rsbPulse)], 88);
    u.set([this.introGold, this.introShine, heartPresence, this.rsbMode === 'eureka' ? 0.65 : this.rsbMode === 'alert' ? 0.48 : 0.32], 92);
    u.set([this.kerr.xUv, this.kerr.yUv, this.kerr.radiusUv, this.kerr.spin], 96);
    u.set([this.kerr.mass, this.edrPeak, effPhysMix, this.counterfactualDisabled.size > 0 ? 1 : 0], 100);
    u.set([this.rsbFocusUv[0], this.rsbFocusUv[1], rsbParting, rsbBreathWave], 104);
    u.set([this.lean[0], this.lean[1], Math.max(this.surge.gold, this.introGold), n], 28);

    this.threads = this.threads.filter(th => t - th.at < th.dur);
    this.threads.forEach((th, i) => {
      const a = this.resolve(th.from), b = this.resolve(th.to);
      if (!a || !b) return;
      const age = t - th.at;
      const alpha = ease(age / 0.08) * (th.dur === Infinity ? 1 : 1 - ease((age - (th.dur - 0.25)) / 0.25));
      const head = this.reduced ? 1.0 : th.loop ? ((age % 1.4) / 1.4) * 1.25 : age / th.head;
      u.set([a[0] / g.w, a[1] / g.h, b[0] / g.w, b[1] / g.h], 36 + i * 8);
      u.set([head, alpha, TONE[th.tone], 0], 40 + i * 8);
    });
    this.meteors = this.meteors.filter(m => t - m.at < m.dur + 0.6);
    this.meteors.forEach((m, i) => {
      const age = t - m.at;
      const alpha = ease(age / 0.15) * (1 - ease((age - m.dur) / 0.6)) * (1 - 0.7 * this.heat) * (1 - 0.85 * g.u);
      u.set([m.a[0] / g.w, m.a[1] / g.h, m.b[0] / g.w, m.b[1] / g.h], 68 + i * 8);
      u.set([age / m.dur * 1.35, alpha, 0, 0], 72 + i * 8);
    });
    // Pack Universe 0.35x camera parallax into unused meteor .zw / .z slots (lanes 18.zw & 20.z).
    u[74] = parOffX / Math.max(1, g.w);
    u[75] = parOffY / Math.max(1, g.h);
    u[82] = parScale - 1;

    const rsbEnergy = Math.min(1, rsb * (0.35 + 0.35 * breathBell) + surge * 0.35 + this.voiceRms * 0.45 + this.introShine * 0.55);
    const mpmCalm = (1 - 0.14 * this.calmK) * (1 - 0.30 * rsbParting);
    if (this.webgl) {
      if (!this.reduced) {
        this.physarum?.step(null, dt, rsbEnergy, this.counterfactualDisabled.size > 0);
        this.mpm?.step(null, dt, beat, rsbEnergy, t);
      }
      const glMpmGain = (this.webgl.halfFloatBlend ? 0.82 : 0.38) * heartPresence * heartPresence * mpmCalm;
      this.webgl.draw(
        u,
        od,
        n,
        this.N,
        this.physarum?.currentWebGLTrailTexture() ?? null,
        heartPresence > 0.02
          ? () => this.mpm?.drawWebGL2(this.W, this.H, g.cx * d, g.cy * d, g.unit * d, d, glMpmGain * u[26], rsbEnergy)
          : undefined
      );
      this.primed = true;
      return;
    }
    this.device.queue.writeBuffer(this.ubuf, 0, u);
    this.device.queue.writeBuffer(this.orbBuf, 0, od, 0, Math.max(1, n) * 12);

    const enc = this.device.createCommandEncoder();
    if (!this.reduced) {
      this.physarum?.step(enc, dt, rsbEnergy, this.counterfactualDisabled.size > 0);
      this.mpm?.step(enc, dt, beat, rsbEnergy, t);
    }
    const scene = enc.beginRenderPass({ colorAttachments: [{ view: this.hdr.createView(), loadOp: this.primed ? 'load' : 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    this.primed = true;
    scene.setPipeline(this.pipes.fade); scene.setBlendConstant([trail, trail, trail, trail]); scene.draw(3);
    scene.setPipeline(this.pipes.cells); scene.setBindGroup(0, this.groups.cells); scene.draw(6, this.N);
    if (heartPresence > 0.02) {
      this.mpm?.drawWebGPU(scene, this.W, this.H, g.cx * d, g.cy * d, g.unit * d, d, u[26] * 0.82 * heartPresence * heartPresence * mpmCalm, rsbEnergy);
    }
    if (n) { scene.setPipeline(this.pipes.orbs); scene.setBindGroup(0, this.groups.orbs); scene.draw(6, n); }
    scene.end();
    for (let m = 0; m < 5; m++) {
      const p = enc.beginRenderPass({ colorAttachments: [{ view: this.mips[m].createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
      p.setPipeline(this.pipes.down); p.setBindGroup(0, this.sizeGroups[`down${m}`]); p.draw(3); p.end();
    }
    for (let m = 4; m > 0; m--) {
      const p = enc.beginRenderPass({ colorAttachments: [{ view: this.mips[m - 1].createView(), loadOp: 'load', storeOp: 'store' }] });
      p.setPipeline(this.pipes.up); p.setBindGroup(0, this.sizeGroups[`up${m}`]); p.draw(3); p.end();
    }
    const compBg = this.compositeBgs[this.physarum?.currentPing() ?? 0] ?? this.sizeGroups.composite;
    const out = enc.beginRenderPass({ colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    out.setPipeline(this.pipes.composite); out.setBindGroup(0, compBg); out.draw(3); out.end();
    this.device.queue.submit([enc.finish()]);
  }

  destroy() {
    this.destroyed = true;
    clearTimeout(this.resizeTimer);
    this.hapticTimers.forEach(clearTimeout);
    this.hapticTimers = [];
    cancelAnimationFrame(this.raf); this.raf = 0; this.active = false;
    document.removeEventListener('visibilitychange', this.onVisible);
    this.canvas.removeEventListener('webglcontextlost',this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored',this.onContextRestored);
    this.physarum?.destroy();
    this.mpm?.destroy();
    this.hdr?.destroy();
    this.mips.forEach(t => t.destroy());
    this.dummyPhysarumTex?.destroy();
    this.device?.destroy();
    this.webgl?.destroy();
  }
}
