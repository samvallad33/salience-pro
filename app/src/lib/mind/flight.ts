// Light that travels between the field and the chat as a real DOM orb, so it can
// cross the glass and land exactly on a tab, a bubble or an orb. The target is
// re-read every frame: a resize or a gliding orb mid-flight still gets hit.
export type Tone = 'gold' | 'violet' | 'teal';
export type Spot = { x: number; y: number; r: number };
type Pt = { x: number; y: number };

const still = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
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
