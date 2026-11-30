// Light that travels between the field and the chat as a real DOM orb, so it can
// cross the glass and land exactly on a tab, a bubble or an orb. The target is
// re-read every frame: a resize or a gliding orb mid-flight still gets hit.
export type Tone = 'gold' | 'violet' | 'teal';
import {motion} from '../motion.svelte';
import {RSB_SCENE_META, RSB_TIMING, type RsbSceneMode} from './rsb-director';
export type Spot = { x: number; y: number; r: number };
type Pt = { x: number; y: number };

const still = () => motion.reduced;
const easeInOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const GHOSTS = [0.5, 0.35, 0.25, 0.15, 0.08];
// A comet's tail: more ghosts, closer together, fading out slowly.
const TAIL = [0.62, 0.5, 0.42, 0.35, 0.28, 0.22, 0.17, 0.12, 0.08, 0.05];

/**
 * The landing: a flash, two rings and a spray of sparks around the spot the light hit. Local to
 * that spot (never a ring across the screen) and over in under a second.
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
  const r0 = Math.max(10, at.r);
  add('flight-flash', at.x, at.y, r0 * (big ? 1.8 : 1.3)).animate(
    [{ opacity: 1, scale: 0.5 }, { opacity: 0.95, scale: 1.3, offset: 0.2 }, { opacity: 0, scale: 2.4 }],
    { duration: big ? 900 : 450, easing: 'cubic-bezier(.2,.7,.2,1)' });
  (big ? [0, 160] : [0]).forEach((delay, i) =>
    add('flight-ring', at.x, at.y, r0).animate(
      [{ opacity: 1, scale: 0.9 }, { opacity: 0, scale: big ? 3.4 + 0.8 * i : 2 }],
      { duration: big ? 1000 : 500, delay, easing: 'cubic-bezier(.15,.6,.25,1)', fill: 'backwards' }));
  const sparks = big ? 22 : 7;
  for (let k = 0; k < sparks; k++) {
    const a = (k / sparks) * Math.PI * 2 + Math.sin(k * 12.9898) * 0.25;
    const reach = r0 * (big ? 2.4 : 1.5) + (big ? 110 : 30) * (0.55 + 0.45 * Math.abs(Math.sin(k * 78.233)));
    add('flight-spark', at.x, at.y, big ? (k % 3 === 0 ? 4 : 3) : 2).animate(
      [{ opacity: 1, translate: '0 0' }, { opacity: 0.9, offset: 0.5 }, { opacity: 0, translate: `${Math.cos(a) * reach}px ${Math.sin(a) * reach}px` }],
      { duration: big ? 1000 : 520, easing: 'cubic-bezier(.1,.75,.25,1)' });
  }
  setTimeout(() => made.forEach(el => el.remove()), big ? 1350 : 750);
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
  const gap = opts.impact === 'big' ? 2 : 3;
  const ghosts = shape.map(() => make(`flight ghost ${tone}${opts.impact === 'big' ? ' tail' : ''}`));
  const orb = make(`flight ${tone}`);
  document.body.append(...ghosts, orb);
  const tag = opts.label ? make(`flight-label ${tone}`) : null;
  if (tag) { tag.textContent = opts.label!; document.body.append(tag); }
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
      // A landing star swells just before it hits, then shrinks into its target.
      const swell = opts.impact === 'big' ? 1 + 0.2 * Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.55) / 0.45))) : 1;
      const r = (f.r * (1 - s) + to.r * s) * swell;
      const spot = { x, y, r };
      place(orb, spot, Math.min(1, u * 6));
      if (tag) {
        tag.style.transform = `translate3d(calc(${x}px - 50%), ${y - r - 30}px, 0)`;
        tag.style.opacity = String(u < 0.85 ? 1 : Math.max(0, (1 - u) / 0.15));
      }
      trail.unshift(spot);
      ghosts.forEach((g, i) => {
        const h = trail[(i + 1) * gap];
        if (h) place(g, { ...h, r: h.r * (opts.impact === 'big' ? 0.7 : 1) * (1 - i / (shape.length * 1.4)) }, shape[i]);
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
 * Choreographed 5-archetype shining Speaking-Star constellation synchronized to the 5.0-second
 * RSB master clock (0.0–1.05s Gather -> 1.05–1.35s Dead-Air Freeze -> 1.35s Detonation!).
 * Zero random round spheres: every light is a gleaming diffraction star that speaks a real whisper
 * from the user's connected memories as it communes with the Heart.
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

  const vw = () => window.innerWidth || 1280;
  const vh = () => window.innerHeight || 720;
  const secTone: Tone = RSB_SCENE_META[mode].secondaryTone;
  const detMs = Math.round(RSB_TIMING.detonateAt * 1000); // 1350 ms

  // Spawn a gleaming 8-point celestial star at (x, y) that speaks its whisper directly on the sky.
  const spawnSpeakingStar = (x: number, y: number, tone: Tone, text: string, holdMs = 2150) => {
    if (cancelled) return;
    const wrap = document.createElement('div');
    wrap.className = `speaking-star ${tone}`;
    wrap.setAttribute('aria-hidden', 'true');
    wrap.style.left = `${Math.round(x)}px`;
    wrap.style.top = `${Math.round(y)}px`;
    const core = document.createElement('i');
    core.className = 'star-flare';
    wrap.append(core);
    if (text) {
      const span = document.createElement('span');
      span.className = 'star-voice';
      span.textContent = text;
      wrap.append(span);
    }
    document.body.append(wrap);
    liveEls.push(wrap);
    wrap.animate(
      [
        { opacity: 0, transform: 'translate(-50%, -50%) scale(0.45)' },
        { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 0.2 },
        { opacity: 0.96, transform: 'translate(-50%, -52%) scale(1.04)', offset: 0.78 },
        { opacity: 0, transform: 'translate(-50%, -56%) scale(0.75)' },
      ],
      { duration: holdMs, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' }
    );
    schedule(() => wrap.remove(), holdMs + 80);
  };

  const pickWhisper = (idx: number): string => {
    if (!whispers.length) return '';
    return whispers[idx % whispers.length] ?? '';
  };

  // Phase 1 (140 ms – 820 ms): Gleaming diffraction stars converging inward toward the Heart.
  const gatherCount = mode === 'constellation' ? 5 : 4;
  for (let i = 0; i < gatherCount; i++) {
    schedule(() => {
      const w = vw(), h = vh();
      const c = center();
      const ang = (i / gatherCount) * Math.PI * 2 + (mode === 'constellation' ? i * 2.39996 : 0.4);
      const sx = Math.max(48, Math.min(w - 48, c.x + Math.cos(ang) * w * 0.38));
      const sy = Math.max(64, Math.min(h - 48, c.y + Math.sin(ang) * h * 0.34));
      void fly({
        from: { x: sx, y: sy, r: 5 },
        to: () => { const cur = center(); return { x: cur.x, y: cur.y, r: 3.5 }; },
        tone: i % 2 === 0 ? 'gold' : secTone,
        duration: 740,
        label: i < 2 ? pickWhisper(i) : undefined,
        via: (f, t) => [
          { x: f.x + (t.x - f.x) * 0.4 - Math.sin(ang) * 80, y: f.y + (t.y - f.y) * 0.4 + Math.cos(ang) * 80 },
          { x: t.x + Math.sin(ang) * 40, y: t.y - Math.cos(ang) * 40 },
        ],
      });
    }, 140 + i * 95);
  }

  // Phase 2 (1350 ms IGNITION): Shining stars radiate into a balanced constellation and SPEAK!
  const starCount = Math.min(5, Math.max(3, whispers.length || 4));
  for (let i = 0; i < starCount; i++) {
    schedule(() => {
      const w = vw(), h = vh(), c = center();
      // Place speaking stars in clean golden-angle constellation arcs safely clear of top sky quote & edges!
      const side = i % 2 === 0 ? -1 : 1;
      const tier = Math.floor(i / 2);
      const tx = Math.max(110, Math.min(w - 110, c.x + side * w * (0.24 + tier * 0.08)));
      const ty = Math.max(150, Math.min(h - 90, c.y + (tier === 0 ? -h * 0.16 : tier === 1 ? h * 0.18 : 0)));
      const tone: Tone = mode === 'alert' ? 'gold' : i % 3 === 2 ? 'teal' : i % 2 === 1 ? secTone : 'gold';
      const words = pickWhisper(i);
      void fly({
        from: { x: c.x, y: c.y, r: 5.5 },
        to: () => ({ x: tx, y: ty, r: 6 }),
        tone,
        duration: 860 + i * 70,
        impact: 'small',
        onDock: () => spawnSpeakingStar(tx, ty, tone, words, 2250),
        via: (f, t) => [
          { x: f.x + (t.x - f.x) * 0.38 - side * 48, y: f.y + (t.y - f.y) * 0.32 - 36 },
          { x: f.x + (t.x - f.x) * 0.76 + side * 24, y: f.y + (t.y - f.y) * 0.76 },
        ],
      });
    }, detMs + i * 115);
  }
  void durationMs;

  return () => {
    cancelled = true;
    for (const id of timers) clearTimeout(id);
    for (const el of liveEls) el.remove();
  };
}
