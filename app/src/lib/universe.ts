// Your universe as one scene: people, places, topics and things settle into a calm
// four-sector celestial atlas, each constellation's memories unfold along a pure
// chronological ribbon, and a recorded Backfill event can be replayed from its trigger
// to the exact memories its receipts name. Everything here is a pure projection of what
// the owner returned: no counts, names or dates are made up, and nothing is written.
import type { OwnerMemory } from './desktop/runtime';
import { identities, isHandle, type Change } from './rsb';

export type Kind = 'person' | 'place' | 'thing' | 'topic';
export type Anchor = { tag: string; name: string; kind: Kind; count: number; x: number; y: number };
export type Point = { id: string; x: number; y: number; t: number | null };
/** One recorded Backfill event: a trigger and the receipts it produced, kept together. */
export type SalienceEvent = {
  triggerId: string;
  entity: string;
  at: number | null;
  changes: Change[];
  raised: string[];
  lowered: string[];
  undone: string[];
};

export type RelaxBounds = {
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
  passes?: number;
  badgeChars?: number;
  haloRadius?: number;
};

/** person:Maya -> Maya; a key=value tag (preference:topic=Thai food) is named by its value. */
export const nameOf = (tag: string) => {
  const value = tag.includes(':') ? tag.slice(tag.indexOf(':') + 1) : tag;
  return value.includes('=') ? value.slice(value.indexOf('=') + 1) : value;
};
export const kindOf = (tag: string): Kind =>
  tag.startsWith('person:') ? 'person' : tag.startsWith('place:') ? 'place' : /^(food|file|service|symbol):/.test(tag) ? 'thing' : 'topic';

/** FNV-1a: the same tag lands in the same place on every launch. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** Every identity in the live records, with how many memories carry it, biggest first. */
export function tally(memories: readonly OwnerMemory[]): { tag: string; count: number }[] {
  const by = new Map<string, number>();
  for (const m of memories) for (const t of new Set(identities(m.tags))) by.set(t, (by.get(t) ?? 0) + 1);
  return [...by].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/**
 * Pill bounding-box + satellite sub-star halo dimensions for a constellation anchor.
 * Width scales with visible label characters + count/drift badge; height covers the
 * ~76px star-and-pill stack plus its surrounding satellite sub-star halo.
 */
export function pillBounds(
  name: string,
  count: number,
  opts?: { badgeChars?: number; haloRadius?: number; scale?: number }
): { width: number; height: number; halo: number } {
  const scale = opts?.scale ?? 1;
  const visibleChars = Math.min(20, Math.max(3, name.trim().length));
  const badgeChars = opts?.badgeChars ?? (String(Math.max(1, count)).length + 2);
  const subCount = Math.min(6, Math.max(0, count));
  const halo = (opts?.haloRadius ?? (subCount > 1 ? 18 + subCount * 4.5 : 14)) * scale;
  const pillW = (visibleChars * 7.6 + badgeChars * 6.8 + 30) * scale;
  const haloW = halo * 2 + 28 * scale;
  return {
    width: Math.max(96 * scale, pillW, haloW),
    height: 76 * scale + halo * 0.62,
    halo,
  };
}

/**
 * Pure 2D capsule/pill + sub-star halo collision relaxation within stage bounds.
 * Models the Minkowski sum of two horizontal pill+halo footprints so wide labels
 * glide vertically past each other and drifting outer-rim stars spread tangentially
 * along viewport boundaries instead of piling up on edges.
 */
export function relaxPositions<T extends { x: number; y: number; name: string; count: number; aside?: boolean }>(
  items: readonly T[],
  bounds: RelaxBounds = {}
): T[] {
  if (items.length === 0) return [];
  const minX = bounds.minX ?? 56;
  const maxX = bounds.maxX ?? 944;
  const minY = bounds.minY ?? 52;
  const maxY = bounds.maxY ?? 548;
  const passes = bounds.passes ?? 32;
  const spanX = Math.max(160, maxX - minX);
  const spanY = Math.max(140, maxY - minY);
  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;
  // Gracefully adapt footprint on compact mobile viewports while preserving full 76px+halo clearance on desktop.
  const densityScale = Math.min(
    1,
    Math.max(0.62, Math.min(spanX / 760, spanY / 440))
  );

  const out = items.map(item => ({ ...item }));
  const dims = out.map(item =>
    pillBounds(item.name, item.count, {
      badgeChars: bounds.badgeChars,
      haloRadius: bounds.haloRadius,
      scale: densityScale,
    })
  );
  const targets = out.map(item => ({ x: item.x, y: item.y }));

  const clampItem = (idx: number) => {
    const it = out[idx];
    if (it.aside) return;
    const hw = Math.min(spanX * 0.42, dims[idx].width * 0.5);
    const hh = Math.min(spanY * 0.42, dims[idx].height * 0.5);
    const loX = minX + hw, hiX = maxX - hw;
    const loY = minY + hh, hiY = maxY - hh;
    it.x = loX <= hiX ? Math.min(hiX, Math.max(loX, it.x)) : midX;
    it.y = loY <= hiY ? Math.min(hiY, Math.max(loY, it.y)) : midY;
  };

  for (let i = 0; i < out.length; i++) clampItem(i);

  for (let pass = 0; pass < passes; pass++) {
    let moved = false;
    // Gentle early home-tether preserves semantic sector structure while allowing full separation on final passes.
    const tether = pass < passes - 8 ? 0.035 * (1 - pass / passes) : 0;
    if (tether > 0) {
      for (let i = 0; i < out.length; i++) {
        if (out[i].aside) continue;
        out[i].x += (targets[i].x - out[i].x) * tether;
        out[i].y += (targets[i].y - out[i].y) * tether;
      }
    }

    for (let i = 0; i < out.length; i++) {
      if (out[i].aside) continue;
      const a = out[i];
      const hwA = dims[i].width * 0.5;
      const hhA = dims[i].height * 0.5;
      for (let j = i + 1; j < out.length; j++) {
        if (out[j].aside) continue;
        const b = out[j];
        const hwB = dims[j].width * 0.5;
        const hhB = dims[j].height * 0.5;

        const dx = b.x - a.x;
        const dy = b.y - a.y;

        // Minkowski sum of two horizontal capsules (pills + sub-star halos):
        // cap radius R = hhA + hhB, spine half-span S = max(0, hwA - hhA) + max(0, hwB - hhB).
        const capR = hhA + hhB;
        const spineS = Math.max(0, hwA - hhA) + Math.max(0, hwB - hhB);
        if (Math.abs(dx) >= spineS + capR || Math.abs(dy) >= capR) continue;

        const clampedDx = Math.max(-spineS, Math.min(spineS, dx));
        let rx = dx - clampedDx;
        let ry = dy;
        let dist = Math.hypot(rx, ry);

        if (dist >= capR) continue;

        if (dist < 1e-3) {
          const tieAngle = (((i * 7 + j * 13) % 12) / 12) * Math.PI * 2;
          rx = Math.cos(tieAngle);
          ry = Math.sin(tieAngle);
          dist = 1;
        }

        const overlap = (capR - dist) * 0.54;
        const ux = rx / dist;
        const uy = ry / dist;

        a.x -= ux * overlap;
        a.y -= uy * overlap;
        b.x += ux * overlap;
        b.y += uy * overlap;
        moved = true;
      }
    }

    for (let i = 0; i < out.length; i++) clampItem(i);
    if (!moved && tether === 0) break;
  }

  return out;
}

const SECTOR_CENTERS: Record<Kind, { x: number; y: number }> = {
  person: { x: 308, y: 192 }, // top-left
  place: { x: 692, y: 192 },  // top-right
  topic: { x: 308, y: 408 },  // bottom-left
  thing: { x: 692, y: 408 },  // bottom-right
};

/**
 * Balanced 4-Sector Semantic Atlas on a canonical 1000x600 sky stage:
 * `person` top-left, `place` top-right, `topic` bottom-left, `thing`/other bottom-right,
 * with organic dual-FNV-1a celestial dispersion across the full stage (no center donut hole)
 * followed by pill bounding-box + sub-star halo relaxation.
 */
export function layout(tags: readonly { tag: string; count: number }[], limit = 12): Anchor[] {
  const cx = 500, cy = 300;
  const slice = tags.slice(0, limit);
  const seeded: Anchor[] = slice.map(({ tag, count }) => {
    const kind = kindOf(tag);
    const name = nameOf(tag);
    const sector = SECTOR_CENTERS[kind] ?? SECTOR_CENTERS.thing;
    const hAngle = hash(tag);
    const hRad = hash(`${tag}#atlas-r`);
    const hDrift = hash(`${tag}#atlas-d`);

    const theta = ((hAngle % 3600) / 3600) * Math.PI * 2;
    // Area-uniform disk sampling + organic cross-meridian drift so sectors blend like real star clouds.
    const r = Math.sqrt(0.08 + 0.92 * ((hRad % 10000) / 10000));
    const driftX = (((hDrift & 0xffff) / 0xffff) - 0.5) * 68;
    const driftY = ((((hDrift >>> 16) & 0xffff) / 0xffff) - 0.5) * 48;
    // Prominent constellations gravitate gently toward the inner sky meridian so the center stays alive.
    const centerPull = Math.min(0.28, Math.log2(1 + Math.max(1, count)) * 0.055);

    const baseX = sector.x + Math.cos(theta) * 215 * r + driftX;
    const baseY = sector.y + Math.sin(theta) * 132 * r + driftY;
    const x = baseX + (cx - baseX) * centerPull;
    const y = baseY + (cy - baseY) * centerPull;

    return { tag, name, kind, count, x, y };
  });

  return relaxPositions(seeded, { minX: 56, maxX: 944, minY: 52, maxY: 548, passes: 36 });
}

/**
 * When a memory's moment was: the original moment an import kept (its validFrom) when that is
 * earlier than the save, else when it was saved. Null when neither reads as a date.
 */
export function moment(m: Pick<OwnerMemory, 'createdAt' | 'validFrom'> & { importSource?: { createdAt: string | null } }): number | null {
  if (m.importSource) {
    const original = m.importSource.createdAt ? Date.parse(m.importSource.createdAt) : NaN;
    return Number.isFinite(original) ? original : null;
  }
  const saved = Date.parse(m.createdAt);
  const valid = m.validFrom ? Date.parse(m.validFrom) : Number.NaN;
  if (Number.isFinite(valid) && (!Number.isFinite(saved) || valid < saved)) return valid;
  return Number.isFinite(saved) ? saved : null;
}

const time = (m: OwnerMemory) => moment(m);

/**
 * One person's memories along a gentle arc, oldest on the left. Order is by recorded time with the
 * id as a tie-break; spacing is even so close dates stay readable. Undated ones sit apart on the right.
 */
export function ribbon(memories: readonly OwnerMemory[]): Point[] {
  const dated = memories.filter(m => time(m) !== null).sort((a, b) => time(a)! - time(b)! || a.id.localeCompare(b.id));
  const undated = memories.filter(m => time(m) === null).sort((a, b) => a.id.localeCompare(b.id));
  const n = dated.length;
  const points: Point[] = dated.map((m, i) => {
    const u = n === 1 ? 0.5 : i / (n - 1);
    const x = 90 + u * 740;
    const y = 470 - Math.sin(u * Math.PI) * 150 - u * 40;
    return { id: m.id, x, y, t: time(m) };
  });
  undated.forEach((m, i) => points.push({ id: m.id, x: 900, y: 150 + i * 46, t: null }));
  return points;
}

/** Group receipts by the trigger that produced them, never by a shared name or day. Newest first. */
export function events(changes: readonly Change[]): SalienceEvent[] {
  const by = new Map<string, SalienceEvent>();
  for (const c of changes) {
    const e = by.get(c.triggerId) ?? { triggerId: c.triggerId, entity: c.entity, at: c.at, changes: [], raised: [], lowered: [], undone: [] };
    e.changes.push(c);
    if (c.at !== null && (e.at === null || c.at > e.at)) e.at = c.at;
    const list = c.direction === 'raise' ? e.raised : c.direction === 'lower' ? e.lowered : e.undone;
    if (!list.includes(c.memoryId)) list.push(c.memoryId);
    by.set(c.triggerId, e);
  }
  return [...by.values()].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
}

/** The plain sentence for an event, from its data alone. */
export function sentence(e: SalienceEvent): string {
  // A raise Stara picked joins on her handle, which names nobody, so the note is not "about" it.
  const about = isHandle(e.entity) ? '' : ` about ${nameOf(e.entity)}`;
  const n = e.raised.length;
  const parts: string[] = [];
  if (n) parts.push(`brought ${n === 1 ? 'an earlier memory' : `${n} earlier memories`} back into focus`);
  if (e.lowered.length) parts.push(`eased ${e.lowered.length === 1 ? 'an older memory' : `${e.lowered.length} older memories`} back`);
  if (!parts.length && e.undone.length) return `A change from your note${about} was undone.`;
  return `Your new note${about} ${parts.join(' and ')}.`;
}

/** A display value between the recorded before and after; never written anywhere. */
export function between(before: number | null, after: number | null, t: number): number | null {
  if (before === null || after === null) return t < 0.5 ? before : after;
  return before + (after - before) * Math.min(1, Math.max(0, t));
}

/** Halo radius for a stability in days: grows gently, so a big raise reads but never swamps. */
export function halo(stability: number | null): number {
  if (stability === null || !(stability > 0)) return 7;
  return 7 + Math.min(16, Math.log2(1 + stability) * 2.4);
}

/**
 * Halo size for one memory in a replay, relative to the biggest recorded "after" in the same update,
 * so the change reads at a glance: the display only, from the two recorded values.
 */
export function glow(before: number | null, after: number | null, t: number, peak: number): { r: number; o: number } {
  const v = between(before, after, t);
  if (v === null || !(peak > 0)) return { r: 14, o: 0.6 };
  const k = Math.min(1, Math.max(0, v / peak));
  return { r: 8 + 30 * k * k, o: 0.35 + 0.65 * k };
}

/** Labels for a set of moments: months across a long span, days when they are close together. */
export function dated(times: readonly (number | null)[]): (ms: number | null) => string {
  const known = times.filter((x): x is number => x !== null);
  const span = known.length ? Math.max(...known) - Math.min(...known) : 0;
  const close = span < 60 * 86_400_000;
  return ms => ms === null ? 'Undated' : close
    ? new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : month(ms);
}

/** "June 2021", or a calm fallback. */
export function month(ms: number | null): string {
  if (ms === null) return 'Undated';
  return new Date(ms).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

/** The words that float above the trigger in the scene, from the event's data alone. */
export function learned(e: SalienceEvent): string {
  const what = isHandle(e.entity) ? 'something you said' : `something you learned about ${nameOf(e.entity)}`;
  const What = what[0].toUpperCase() + what.slice(1);
  const n = e.raised.length, m = e.lowered.length;
  if (n && m) return `${What} brought ${n === 1 ? 'an earlier memory' : `${n} earlier memories`} back into focus and eased ${m === 1 ? 'another' : `${m} others`} back.`;
  if (n) return `${What} brought ${n === 1 ? 'an earlier memory' : `${n} earlier memories`} back into focus.`;
  if (m) return `${What} eased ${m === 1 ? 'an earlier memory' : `${m} earlier memories`} back.`;
  return `A change from ${what} was undone.`;
}

export type Xy = { x: number; y: number };

/** The point a fraction `t` (0 to 1) of the way along a polyline, by length. */
export function along(line: readonly Xy[], t: number): Xy {
  if (!line.length) return { x: 0, y: 0 };
  if (line.length === 1) return { ...line[0] };
  const lens = line.slice(1).map((p, i) => Math.hypot(p.x - line[i].x, p.y - line[i].y));
  const total = lens.reduce((a, b) => a + b, 0);
  let left = Math.min(1, Math.max(0, t)) * total;
  for (let i = 0; i < lens.length; i++) {
    if (left <= lens[i] || i === lens.length - 1) {
      const k = lens[i] ? Math.min(1, left / lens[i]) : 0;
      return { x: line[i].x + (line[i + 1].x - line[i].x) * k, y: line[i].y + (line[i + 1].y - line[i].y) * k };
    }
    left -= lens[i];
  }
  return { ...line[line.length - 1] };
}

/** How far along a polyline (0 to 1, by length) the point nearest to `p` lies: a drag on the timeline. */
export function nearest(line: readonly Xy[], p: Xy): number {
  if (line.length < 2) return 1;
  const lens = line.slice(1).map((q, i) => Math.hypot(q.x - line[i].x, q.y - line[i].y));
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  let best = Infinity, at = 0, walked = 0;
  for (let i = 0; i < lens.length; i++) {
    const a = line[i], b = line[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const k = lens[i] ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (lens[i] ** 2))) : 0;
    const d = Math.hypot(a.x + dx * k - p.x, a.y + dy * k - p.y);
    if (d < best) { best = d; at = (walked + lens[i] * k) / total; }
    walked += lens[i];
  }
  return at;
}

/** Keep a block of text of width `w` over `x` inside the window, with a margin. */
export function within(x: number, w: number, width: number, margin = 24): number {
  return Math.min(Math.max(margin, x - w / 2), Math.max(margin, width - w - margin));
}

/**
 * Pure chronological formatter: one day shows recorded times under a day caption; one calendar year
 * shows month+day under a year caption; multi-year spans precompute exact year-boundary flags up front
 * so calling `label(ms, i)` in any order during Svelte renders never mutates shared closure state.
 */
export function chrono(times: readonly (number | null)[]): { label: (ms: number | null, i: number) => string; caption: string | null } {
  const known = times.filter((x): x is number => x !== null);
  if (!known.length) return { label: () => 'Undated', caption: null };
  const day = (ms: number) => new Date(ms).toDateString();
  const sameDay = known.every(ms => day(ms) === day(known[0]));
  if (sameDay) {
    const caption = new Date(known[0]).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    return { caption, label: ms => ms === null ? 'Undated' : new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) };
  }
  const years = new Set(known.map(ms => new Date(ms).getFullYear()));
  if (years.size === 1) {
    return { caption: String([...years][0]), label: ms => ms === null ? 'Undated' : new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) };
  }

  // Precompute year-boundary booleans purely up front — zero state mutation inside `label`.
  const seenYears = new Set<number>();
  const yearBoundaries: readonly boolean[] = times.map(ms => {
    if (ms === null) return false;
    const y = new Date(ms).getFullYear();
    if (seenYears.has(y)) return false;
    seenYears.add(y);
    return true;
  });
  const earliestForYear = new Map<number, number>();
  for (const ms of known) {
    const y = new Date(ms).getFullYear();
    const prev = earliestForYear.get(y);
    if (prev === undefined || ms < prev) earliestForYear.set(y, ms);
  }

  return {
    caption: null,
    label: (ms, i) => {
      if (ms === null) return 'Undated';
      const showYear = i >= 0 && i < yearBoundaries.length
        ? yearBoundaries[i]
        : earliestForYear.get(new Date(ms).getFullYear()) === ms;
      return new Date(ms).toLocaleDateString(
        undefined,
        showYear ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' }
      );
    },
  };
}

/** What a memory is, from its recorded type and tags only. Ambiguous stays neutral. */
export type MemoryKind = 'event' | 'preference' | 'fact' | 'neutral';
export function memoryKind(m: { nodeType: string; tags: readonly string[] }): MemoryKind {
  if (m.tags.some(t => t.startsWith('preference:')) || m.nodeType === 'preference') return 'preference';
  if (m.nodeType === 'event' || m.nodeType === 'experience') return 'event';
  if (m.nodeType === 'fact' || m.nodeType === 'note') return 'fact';
  return 'neutral';
}

/**
 * Who and what gets a place across the four sectors: people, places, topics and things each keep
 * seats so the most-mentioned names never crowd out every place, topic or thing.
 */
export function balanced(tags: readonly { tag: string; count: number }[], seats = { person: 7, place: 4, thing: 3 }): { tag: string; count: number }[] {
  const picked: { tag: string; count: number }[] = [];
  for (const kind of ['person', 'place', 'thing'] as const) {
    picked.push(...tags.filter(t => kindOf(t.tag) === kind).slice(0, seats[kind]));
  }
  const total = seats.person + seats.place + seats.thing;
  for (const t of tags) {
    if (picked.length >= total) break;
    if (!picked.includes(t)) picked.push(t);
  }
  return picked;
}

// hardcode-scan: protocol (Strata internal bookkeeping and system receipt tag formats)
const NOISE = /^(\d{4}(-\d{2}){0,2}|OP-[A-Z0-9-]+|op-(receipt|permit|rule)-.*|codebase:.*|symbol:rsb-.*|situation:.*|applies:.*|filed-memory:.*|asked-word:.*|maybe:.*|word:.*|means:.*|companion-filing|companion-link|companion-asked|companion-answered|companion|imported|verified|VERIFIED|COMPLETE|test-failure|operator-stop|operator-permit|decision|correction|fact|event|note|pattern|concept)$/;

export function machine(m: { tags?: string[] }): boolean {
  // hardcode-scan: protocol (Strata system-generated tag identifiers)
  return (m.tags ?? []).some(t => /^(op-(receipt|permit|rule)-.+|operator-stop|operator-permit|companion-link|companion-filing|companion-asked|companion-answered)$/.test(t));
}

/**
 * What the person talks about most across their whole store, ranked by how many memories carry each
 * tag (the owner's exact counts), people, places, things and topics alike. Bookkeeping tags are left out.
 */
export function topics(byTag: Record<string, number> | null | undefined): { tag: string; count: number }[] {
  if (!byTag) return [];
  return Object.entries(byTag)
    .filter(([tag, n]) => typeof n === 'number' && n > 0 && !NOISE.test(tag) && tag.trim().length > 1)
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
