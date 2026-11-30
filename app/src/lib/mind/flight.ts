// Light that travels between the field and the chat as a real DOM orb, so it can
// cross the glass and land exactly on a tab, a bubble or an orb. The target is
// re-read every frame: a resize or a gliding orb mid-flight still gets hit.
export type Tone = 'gold' | 'violet' | 'teal';
import {motion} from '../motion.svelte';
import {GOLD, GOLD_SOFT} from './palette';
import {RSB_SCENE_META, RSB_TIMING, type RsbSceneMode} from './rsb-director';
export type Spot = { x: number; y: number; r: number };
type Pt = { x: number; y: number };

const still = () => motion.reduced;
const easeInOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const GHOSTS = [0.4, 0.28, 0.19, 0.12, 0.06];
// A silk-gold filament tail: closely spaced soft ghosts that read as a continuous ribbon of warm light.
const TAIL = [0.48, 0.4, 0.33, 0.26, 0.2, 0.15, 0.11, 0.07, 0.04];

function tintGoldOrb(el: HTMLElement, isGhost: boolean) {
  if (isGhost) {
    el.style.background = `radial-gradient(circle, #f3d7a2 0%, ${GOLD}99 52%, transparent 100%)`;
    el.style.filter = 'blur(2.5px)';
  } else {
    el.style.background = `radial-gradient(circle, #faecd2 0%, ${GOLD} 44%, ${GOLD_SOFT} 100%)`;
    el.style.filter = `drop-shadow(0 0 6px ${GOLD}cc) drop-shadow(0 0 14px ${GOLD_SOFT}88)`;
  }
}

/**
 * The landing: a soft warm glow, a delicate ring, and fine silk sparks around the spot the light hit.
 * Local to that spot (never a harsh screen flash) and over in under a second.
 */
export function burst(at: Spot, tone: Tone = 'gold', size: 'big' | 'small' = 'big') {
  if (still() || typeof document === 'undefined') return;
  const big = size === 'big';
  const made: HTMLElement[] = [];
  const add = (cls: string, x: number, y: number, r: number) => {
    const el = document.createElement('div');
    el.className = `${cls} ${tone}`;
    el.setAttribute('aria-hidden', 'true');
    el.style.willChange = 'transform, opacity';
    el.style.transform = `translate3d(${x - r}px, ${y - r}px, 0)`;
    el.style.width = el.style.height = `${2 * r}px`;
    document.body.append(el);
    made.push(el);
    return el;
  };
  const r0 = Math.max(9, at.r);
  const flash = add('flight-flash', at.x, at.y, r0 * (big ? 1.55 : 1.15));
  if (tone === 'gold') {
    flash.style.background = `radial-gradient(circle, #faecd2 0%, ${GOLD}66 36%, ${GOLD_SOFT}00 72%)`;
  }
  flash.animate(
    [{ opacity: 0.54, scale: 0.55 }, { opacity: 0.48, scale: 1.15, offset: 0.24 }, { opacity: 0, scale: 1.85 }],
    { duration: big ? 820 : 420, easing: 'cubic-bezier(.2,.7,.2,1)' });
  (big ? [0, 180] : [0]).forEach((delay, i) => {
    const ring = add('flight-ring', at.x, at.y, r0);
    if (tone === 'gold') {
      ring.style.border = `1px solid ${GOLD}`;
      ring.style.boxShadow = `0 0 10px ${GOLD_SOFT}66, inset 0 0 6px ${GOLD}44`;
    }
    ring.animate(
      [{ opacity: 0.52, scale: 0.92 }, { opacity: 0, scale: big ? 2.4 + 0.5 * i : 1.7 }],
      { duration: big ? 920 : 480, delay, easing: 'cubic-bezier(.15,.6,.25,1)', fill: 'backwards' });
  });
  const sparks = big ? 10 : 4;
  for (let k = 0; k < sparks; k++) {
    const a = (k / sparks) * Math.PI * 2 + Math.sin(k * 12.9898) * 0.22;
    const reach = r0 * (big ? 1.85 : 1.25) + (big ? 68 : 22) * (0.55 + 0.45 * Math.abs(Math.sin(k * 78.233)));
    const spark = add('flight-spark', at.x, at.y, big ? (k % 3 === 0 ? 3 : 2.2) : 1.8);
    if (tone === 'gold') {
      spark.style.background = '#f7e5be';
      spark.style.boxShadow = `0 0 6px ${GOLD}, 0 0 12px ${GOLD_SOFT}aa`;
    }
    spark.animate(
      [{ opacity: 0.85, translate: '0 0' }, { opacity: 0.7, offset: 0.48 }, { opacity: 0, translate: `${Math.cos(a) * reach}px ${Math.sin(a) * reach}px` }],
      { duration: big ? 880 : 480, easing: 'cubic-bezier(.1,.75,.25,1)' });
  }
  setTimeout(() => made.forEach(el => el.remove()), big ? 1200 : 680);
}

/**
 * Fly a glowing orb from one spot to another along a cubic curve. `via` gives the two
 * control points for the current target; the default rises first, then glides across.
 */
export function fly(opts: {
  from: Spot;
  to: () => Spot | null;
  tone?: Tone;
  duration?: number;
  via?: (from: Pt, to: Pt) => [Pt, Pt];
  onDock?: () => void;
  /** Land with a burst: 'big' for a memory arriving on a page, 'small' for a tab. */
  impact?: 'big' | 'small';
  /** A few glowing words that ride along just above the light ("✦ Tessa came back"). */
  label?: string;
}): Promise<void> {
  if (still()) { opts.onDock?.(); return Promise.resolve(); }
  const tone = opts.tone ?? 'gold';
  const dur = opts.duration ?? 1100;
  const make = (cls: string) => { const el = document.createElement('div'); el.className = cls; el.setAttribute('aria-hidden', 'true'); return el; };
  const shape = opts.impact === 'big' ? TAIL : GHOSTS;
  const gap = opts.impact === 'big' ? 1 : 2;
  const ghosts = shape.map(() => {
    const g = make(`flight ghost ${tone}${opts.impact === 'big' ? ' tail' : ''}`);
    if (tone === 'gold') tintGoldOrb(g, true);
    return g;
  });
  const orb = make(`flight ${tone}`);
  if (tone === 'gold') tintGoldOrb(orb, false);
  document.body.append(...ghosts, orb);
  const tag = opts.label ? make(`flight-label ${tone}`) : null;
  if (tag) {
    tag.textContent = opts.label!;
    if (tone === 'gold') {
      tag.style.color = '#f2daa8';
      tag.style.textShadow = `0 1px 10px rgba(0,0,0,0.85), 0 0 12px ${GOLD}77`;
    }
    document.body.append(tag);
  }
  const trail: Spot[] = [];
  const t0 = performance.now();
  let last: Spot = opts.from;
  return new Promise(resolve => {
    const place = (el: HTMLElement, s: Spot, alpha: number) => {
      el.style.transform = `translate3d(${s.x - s.r}px, ${s.y - s.r}px, 0)`;
      el.style.width = el.style.height = `${2 * s.r}px`;
      el.style.opacity = String(alpha);
    };
    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / dur);
      const e = easeInOut(u);
      const to = opts.to() ?? last;
      last = to;
      const f = opts.from;
      const [c1, c2] = opts.via ? opts.via(f, to) : [{ x: f.x, y: Math.min(f.y, to.y) - 40 }, { x: to.x - (to.x - f.x) * 0.3, y: Math.min(f.y, to.y) - 40 }];
      const a = 1 - e;
      const x = a * a * a * f.x + 3 * a * a * e * c1.x + 3 * a * e * e * c2.x + e * e * e * to.x;
      const y = a * a * a * f.y + 3 * a * a * e * c1.y + 3 * a * e * e * c2.y + e * e * e * to.y;
      const s = Math.sqrt(e);
      // A landing star swells gently before it docks, then settles into its target.
      const swell = opts.impact === 'big' ? 1 + 0.14 * Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.55) / 0.45))) : 1;
      const r = (f.r * (1 - s) + to.r * s) * swell;
      const spot = { x, y, r };
      place(orb, spot, Math.min(0.96, u * 5.5));
      if (tag) {
        tag.style.transform = `translate3d(calc(${x}px - 50%), ${y - r - 28}px, 0)`;
        tag.style.opacity = String(u < 0.85 ? 0.9 : Math.max(0, ((1 - u) / 0.15) * 0.9));
      }
      trail.unshift(spot);
      ghosts.forEach((g, i) => {
        const h = trail[(i + 1) * gap];
        if (h) place(g, { ...h, r: h.r * (opts.impact === 'big' ? 0.72 : 0.9) * (1 - i / (shape.length * 1.35)) }, shape[i]);
      });
      if (u < 1) requestAnimationFrame(step);
      else {
        orb.remove(); ghosts.forEach(g => g.remove()); tag?.remove();
        if (opts.impact) burst(opts.to() ?? last, tone, opts.impact);
        opts.onDock?.();
        resolve();
      }
    };
    requestAnimationFrame(step);
  });
}

/**
 * Chiaroscuro 4.4s RSB silk-gold filament: instead of scattering 5 noisy uppercase label stars,
 * sends a single quiet champagne-amber (#e8b86d) star filament from the parted outer velvet sky
 * into 1 poised focal star above the Heart.
 */
export function rsbSwarm(
  center: () => Spot,
  mode: RsbSceneMode = 'eureka',
  durationMs = 3700,
  whispers: string[] = []
): () => void {
  if (still() || typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  let cancelled = false;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const liveEls: HTMLElement[] = [];
  const schedule = (fn: () => void, ms: number) => {
    const id = setTimeout(() => { if (!cancelled) fn(); }, ms);
    timers.push(id);
  };

  void RSB_SCENE_META[mode];
  void RSB_TIMING;
  const vw = () => window.innerWidth || 1280;
  const vh = () => window.innerHeight || 720;

  // Select at most one quiet italic memory whisper (never an uppercase banner).
  const quietWhisper = whispers.find((w, idx) => idx >= 2 && (w.startsWith('“') || w.startsWith('"'))) ?? '';

  const focalTarget = (): Spot => {
    const h = vh();
    const cur = center();
    const lift = Math.max(68, cur.r * 1.08);
    return {
      x: cur.x,
      y: Math.max(156, Math.min(h - 120, cur.y - lift)),
      r: 4.5,
    };
  };

  const spawnFocalStar = (spot: Spot, text: string, holdMs: number) => {
    if (cancelled) return;
    const wrap = document.createElement('div');
    wrap.className = 'speaking-star gold';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.style.left = `${Math.round(spot.x)}px`;
    wrap.style.top = `${Math.round(spot.y)}px`;
    const core = document.createElement('i');
    core.className = 'star-flare';
    core.style.width = '18px';
    core.style.height = '18px';
    core.style.background = `radial-gradient(circle, #faecd2 0%, ${GOLD} 34%, transparent 72%)`;
    core.style.filter = `drop-shadow(0 0 8px ${GOLD}) drop-shadow(0 0 18px ${GOLD_SOFT}aa)`;
    wrap.append(core);
    if (text) {
      const span = document.createElement('span');
      span.className = 'star-voice';
      span.style.color = '#f5e4c3';
      span.style.textShadow = `0 1px 10px rgba(0,0,0,0.9), 0 0 14px ${GOLD}55`;
      span.textContent = text;
      wrap.append(span);
    }
    document.body.append(wrap);
    liveEls.push(wrap);
    wrap.animate(
      [
        { opacity: 0, transform: 'translate(-50%, -50%) scale(0.6)' },
        { opacity: 0.92, transform: 'translate(-50%, -50%) scale(1)', offset: 0.22 },
        { opacity: 0.86, transform: 'translate(-50%, -52%) scale(1.02)', offset: 0.76 },
        { opacity: 0, transform: 'translate(-50%, -54%) scale(0.82)' },
      ],
      { duration: holdMs, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' }
    );
    schedule(() => wrap.remove(), holdMs + 80);
  };

  // Single poised silk-gold filament gliding smoothly into the parted clearing (1 focal star total).
  schedule(() => {
    const w = vw(), h = vh();
    const c = center();
    const sx = Math.max(64, Math.min(w - 64, c.x - w * 0.22));
    const sy = Math.max(96, Math.min(h - 72, c.y + h * 0.13));
    const flightMs = 1080;
    const holdMs = Math.max(1200, Math.min(2150, durationMs - 1350));
    void fly({
      from: { x: sx, y: sy, r: 4 },
      to: focalTarget,
      tone: 'gold',
      duration: flightMs,
      impact: 'small',
      onDock: () => spawnFocalStar(focalTarget(), quietWhisper, holdMs),
      via: (f, t) => [
        { x: f.x + (t.x - f.x) * 0.34 - 36, y: f.y - 44 },
        { x: f.x + (t.x - f.x) * 0.74 + 18, y: t.y + 28 },
      ],
    });
  }, 180);

  return () => {
    cancelled = true;
    for (const id of timers) clearTimeout(id);
    for (const el of liveEls) el.remove();
  };
}
