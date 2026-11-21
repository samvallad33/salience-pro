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
 * Choreographed 5-archetype DOM comet & orb storm synchronized to the 5.0-second
 * RSB master clock (0.0–1.05s Gather -> 1.05–1.35s Dead-Air Freeze -> 1.35s Detonation!).
 * Guarantees breathtaking flying orbs across the entire viewport even on a brand-new account.
 */
export function rsbSwarm(center: () => Spot, mode: RsbSceneMode = 'eureka', durationMs = 3700): () => void {
  if (still() || typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  let cancelled = false;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const schedule = (fn: () => void, ms: number) => {
    const id = setTimeout(() => { if (!cancelled) fn(); }, ms);
    timers.push(id);
  };

  const vw = () => window.innerWidth || 1280;
  const vh = () => window.innerHeight || 720;
  const secTone: Tone = RSB_SCENE_META[mode].secondaryTone;
  const detMs = Math.round(RSB_TIMING.detonateAt * 1000); // 1350 ms

  // Phase 1 (120 ms – 860 ms): Gathering orbs pulled INWARD from the cosmos into the centered Heart!
  const gatherCount = mode === 'constellation' ? 7 : 5;
  for (let i = 0; i < gatherCount; i++) {
    schedule(() => {
      const w = vw(), h = vh();
      const c = center();
      const ang = (i / gatherCount) * Math.PI * 2 + (mode === 'constellation' ? i * 2.39996 : 0.4);
      const sx = Math.max(24, Math.min(w - 24, c.x + Math.cos(ang) * w * 0.46));
      const sy = Math.max(24, Math.min(h - 24, c.y + Math.sin(ang) * h * 0.42));
      void fly({
        from: { x: sx, y: sy, r: 6 },
        to: () => { const cur = center(); return { x: cur.x, y: cur.y, r: 4 }; },
        tone: i % 2 === 0 ? 'gold' : secTone,
        duration: 720,
        via: (f, t) => [
          { x: f.x + (t.x - f.x) * 0.4 - Math.sin(ang) * 90, y: f.y + (t.y - f.y) * 0.4 + Math.cos(ang) * 90 },
          { x: t.x + Math.sin(ang) * 45, y: t.y - Math.cos(ang) * 45 },
        ],
      });
    }, 110 + i * 75);
  }

  // Phase 2 (1350 ms DETONATION!): 5 completely distinct orb flight choreographies!
  if (mode === 'embrace') {
    // EMBRACE: Twin counter-weaving rose-gold & violet aurora ribbons floating broadly upward.
    for (let i = 0; i < 10; i++) {
      schedule(() => {
        const w = vw(), h = vh(), c = center();
        const side = i % 2 === 0 ? 1 : -1;
        const tx = Math.max(36, Math.min(w - 36, c.x + side * w * (0.22 + 0.22 * ((i >> 1) / 4))));
        const ty = Math.max(64, Math.min(h - 48, h * (0.16 + 0.52 * ((i * 0.618) % 1))));
        void fly({
          from: { x: c.x, y: c.y, r: 7 },
          to: () => ({ x: tx, y: ty, r: 8 }),
          tone: i % 3 === 0 ? 'violet' : 'gold',
          duration: 1350 + (i % 3) * 140,
          impact: i % 2 === 0 ? 'small' : undefined,
          via: (f, t) => [
            { x: f.x - side * 140, y: f.y + 110 },
            { x: t.x + side * 110, y: t.y - 110 },
          ],
        });
      }, detMs + i * 95);
    }
  } else if (mode === 'alert') {
    // ALERT: Razor-sharp high-speed 8-point radial intercept shockwave + tight perimeter snaps!
    for (let i = 0; i < 8; i++) {
      schedule(() => {
        const w = vw(), h = vh(), c = center();
        const ang = (i / 8) * Math.PI * 2;
        const tx = Math.max(28, Math.min(w - 28, c.x + Math.cos(ang) * w * 0.44));
        const ty = Math.max(48, Math.min(h - 28, c.y + Math.sin(ang) * h * 0.42));
        void fly({
          from: { x: c.x, y: c.y, r: 8 },
          to: () => ({ x: tx, y: ty, r: 5 }),
          tone: 'gold',
          duration: 680,
          impact: 'small',
          via: (f, t) => [
            { x: f.x + (t.x - f.x) * 0.33, y: f.y + (t.y - f.y) * 0.33 },
            { x: f.x + (t.x - f.x) * 0.66, y: f.y + (t.y - f.y) * 0.66 },
          ],
        });
      }, detMs + i * 35);
    }
    if (durationMs > 2300) {
      for (let i = 0; i < 6; i++) {
        schedule(() => {
          const w = vw(), h = vh(), c = center();
          const ang = (i / 6) * Math.PI * 2 + 0.52;
          const r = Math.min(w, h) * 0.34;
          void fly({
            from: { x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r, r: 7 },
            to: () => ({ x: c.x + Math.cos(ang + Math.PI) * r, y: c.y + Math.sin(ang + Math.PI) * r, r: 7 }),
            tone: 'gold',
            duration: 850,
            via: () => [
              { x: c.x + Math.cos(ang + 1.1) * r * 1.15, y: c.y + Math.sin(ang + 1.1) * r * 1.15 },
              { x: c.x + Math.cos(ang + 2.1) * r * 1.15, y: c.y + Math.sin(ang + 2.1) * r * 1.15 },
            ],
          });
        }, detMs + 820 + i * 90);
      }
    }
  } else if (mode === 'eureka') {
    // EUREKA: 12-comet omni-directional prism starburst blasting to every edge + fast boomerang return!
    for (let i = 0; i < 12; i++) {
      schedule(() => {
        const w = vw(), h = vh(), c = center();
        const ang = (i / 12) * Math.PI * 2 + 0.15;
        const tx = Math.max(24, Math.min(w - 24, c.x + Math.cos(ang) * w * 0.47));
        const ty = Math.max(48, Math.min(h - 24, c.y + Math.sin(ang) * h * 0.44));
        const swirl = (i % 2 === 0 ? 1 : -1) * 130;
        const tone: Tone = i % 3 === 2 ? 'teal' : i % 3 === 1 ? 'violet' : 'gold';
        void fly({
          from: { x: c.x, y: c.y, r: 8 },
          to: () => ({ x: tx, y: ty, r: 9 }),
          tone,
          duration: 980 + (i % 3) * 110,
          impact: i % 2 === 0 ? 'small' : undefined,
          via: (f, t) => [
            { x: f.x + (t.x - f.x) * 0.35 - Math.sin(ang) * swirl, y: f.y + (t.y - f.y) * 0.35 + Math.cos(ang) * swirl },
            { x: f.x + (t.x - f.x) * 0.72 + Math.sin(ang) * swirl * 0.5, y: f.y + (t.y - f.y) * 0.72 - Math.cos(ang) * swirl * 0.5 },
          ],
        });
      }, detMs + i * 55);
    }
  } else if (mode === 'timebridge') {
    // TIMEBRIDGE: Wide, glowing golden time-streams sweeping horizontally across the entire viewport!
    for (let i = 0; i < 8; i++) {
      schedule(() => {
        const w = vw(), h = vh(), c = center();
        const leftToRight = i % 2 === 0;
        const laneY = Math.max(96, Math.min(h - 64, h * (0.2 + 0.62 * ((i * 0.618) % 1))));
        const sx = leftToRight ? 24 : w - 24;
        const ex = leftToRight ? w - 24 : 24;
        void fly({
          from: { x: sx, y: laneY, r: 7 },
          to: () => ({ x: ex, y: h - laneY * 0.65, r: 7 }),
          tone: 'gold',
          duration: 1450 + (i % 3) * 150,
          impact: i % 3 === 0 ? 'small' : undefined,
          via: () => [
            { x: c.x - (leftToRight ? 120 : -120), y: c.y - 70 },
            { x: c.x + (leftToRight ? 120 : -120), y: c.y + 70 },
          ],
        });
      }, detMs + i * 130);
    }
  } else {
    // CONSTELLATION: 8 outer Fibonacci star-anchors fire converging beams into the Heart, then radiate a sigil ring!
    for (let i = 0; i < 8; i++) {
      schedule(() => {
        const w = vw(), h = vh(), c = center();
        const ang = i * 2.399963 + 0.5;
        const rX = w * (0.30 + 0.16 * ((i * 0.618) % 1));
        const rY = h * (0.26 + 0.16 * (((i + 2) * 0.618) % 1));
        const sx = Math.max(28, Math.min(w - 28, c.x + Math.cos(ang) * rX));
        const sy = Math.max(64, Math.min(h - 32, c.y + Math.sin(ang) * rY));
        void fly({
          from: { x: sx, y: sy, r: 8 },
          to: () => { const cur = center(); return { x: cur.x, y: cur.y, r: 5 }; },
          tone: i % 2 === 0 ? 'gold' : 'teal',
          duration: 920,
          impact: i === 7 ? 'big' : 'small',
          via: (f, t) => [
            { x: f.x + (t.x - f.x) * 0.45 + Math.sin(ang) * 110, y: f.y + (t.y - f.y) * 0.45 - Math.cos(ang) * 110 },
            { x: t.x - Math.sin(ang) * 60, y: t.y + Math.cos(ang) * 60 },
          ],
        });
      }, detMs + i * 115);
    }
  }

  return () => {
    cancelled = true;
    for (const id of timers) clearTimeout(id);
  };
}
