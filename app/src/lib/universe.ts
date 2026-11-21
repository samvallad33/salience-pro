// Your universe as one scene: people and places are anchors at stable spots,
// a person's memories unfold on a chronological ribbon, and a recorded Backfill
// event can be replayed from its trigger to the exact memories its receipts
// name. Everything here is a pure projection of what the owner returned:
// no counts, names or dates are made up, and nothing is written.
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
 * Anchors on a 1000x600 stage around the heart. The angle comes from the tag itself, so an anchor
 * never moves when another is added; rings by kind, then a few bounded nudges keep labels apart.
 */
export function layout(tags: readonly { tag: string; count: number }[], limit = 12): Anchor[] {
  const cx = 500, cy = 300;
  const anchors: Anchor[] = tags.slice(0, limit).map(({ tag, count }) => {
    const h = hash(tag);
    const kind = kindOf(tag);
    const angle = (h % 3600) / 3600 * Math.PI * 2;
    const ring = kind === 'person' ? 190 : kind === 'place' ? 250 : kind === 'topic' ? 205 : 220;
    const wobble = ((h >>> 12) % 40) - 20;
    return { tag, name: nameOf(tag), kind, count, x: cx + Math.cos(angle) * (ring + wobble) * 1.45, y: cy + Math.sin(angle) * (ring + wobble) * 0.72 };
  });
  // Bounded collision resolution: pairs closer than a label's width push apart along their line.
  for (let pass = 0; pass < 24; pass++) {
    let moved = false;
    for (let i = 0; i < anchors.length; i++) for (let j = i + 1; j < anchors.length; j++) {
      const a = anchors[i], b = anchors[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      const need = 120;
      if (d < need) {
        const push = (need - d) / 2;
        const ux = dx / d || 1, uy = dy / d;
        a.x -= ux * push; a.y -= uy * push * 0.6; b.x += ux * push; b.y += uy * push * 0.6;
        moved = true;
      }
    }
    for (const a of anchors) { a.x = Math.min(930, Math.max(70, a.x)); a.y = Math.min(560, Math.max(60, a.y)); }
    if (!moved) break;
  }
  return anchors;
}

/**
 * When a memory's moment was: the original moment an import kept (its validFrom) when that is
 * earlier than the save, else when it was saved. Null when neither reads as a date.
 */
export function moment(m: Pick<OwnerMemory, 'createdAt' | 'validFrom'> & {importSource?:{createdAt:string|null}}): number | null {
  if(m.importSource){const original=m.importSource.createdAt?Date.parse(m.importSource.createdAt):NaN;return Number.isFinite(original)?original:null;}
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
 * Labels that say something: one day shows the recorded times under a day caption; a few months
 * show the day; a longer span shows the year where it changes. Undated stays undated.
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
  // Across years: the year shows on the first moment of each year, the day on every one.
  let seen = new Set<number>();
  return {
    caption: null,
    label: (ms, i) => {
      if (i === 0) seen = new Set();
      if (ms === null) return 'Undated';
      const y = new Date(ms).getFullYear();
      const first = !seen.has(y);
      seen.add(y);
      return new Date(ms).toLocaleDateString(undefined, first ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' });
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
 * Who and what gets a place around the heart: people, places and things each keep their own seats,
 * so the most-mentioned names never crowd out every place and thing. Unused seats go to whoever is next.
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

/** Tags that are the system talking, not the person: date stamps, gate codes, bookkeeping. */
const NOISE = /^(\d{4}(-\d{2}){0,2}|OP-[A-Z0-9-]+|op-(receipt|permit|rule)-.*|codebase:.*|symbol:rsb-.*|situation:.*|applies:.*|filed-memory:.*|asked-word:.*|maybe:.*|word:.*|means:.*|companion-filing|companion-link|companion-asked|companion-answered|companion|imported|verified|VERIFIED|COMPLETE|test-failure|operator-stop|operator-permit|decision|correction|fact|event|note|pattern|concept)$/;

/**
 * A memory the system wrote about itself, not something the person said: the gate's stop receipts,
 * permits and rules, the links Stara writes as the trigger of a raise she picked, and the filings
 * she writes after a save, and the notes of what she asked and whether it was answered.
 */
export function machine(m: { tags?: string[] }): boolean {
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
