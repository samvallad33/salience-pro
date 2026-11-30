// Reading Backfill output exactly as the owner returns it. Nothing here makes
// up a score: a field the owner did not send stays null and renders as "—".
const Q32 = 2 ** 32;

/** The tag prefixes Backfill joins on (vestige-mcp tools/backfill.rs). */
export const IDENTITY_PREFIXES = ['person:', 'place:', 'food:', 'file:', 'service:', 'symbol:'];

export function identities(tags: readonly string[]): string[] {
  return tags.filter(t => IDENTITY_PREFIXES.some(p => t.startsWith(p) && t.trim().length > p.length));
}

/** The one handle every Companion save carries (companion.rs HANDLE_PREFIX): it joins a raise Stara picked, and it names nobody. */
export const HANDLE_PREFIX = 'symbol:rsb-';
export const isHandle = (tag: string) => tag.startsWith(HANDLE_PREFIX);

export type Change = {
  receiptId: string | null;
  memoryId: string;
  triggerId: string;
  entity: string;
  reason: string;
  before: number | null;
  after: number | null;
  direction: 'raise' | 'lower' | 'undo';
  at: number | null;
};

const text = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : null);
function number(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}
/** Stability in days from an exact Q32.32 integer, sent as a number or a decimal string. */
function q32(v: unknown): number | null {
  const n = number(v);
  return n === null ? null : n / Q32;
}

/** One receipt or preview row; rows without both memory ids are dropped. */
export function change(row: Record<string, unknown>): Change | null {
  const memoryId = text(row.memory_id);
  const triggerId = text(row.trigger_id);
  if (!memoryId || !triggerId) return null;
  const before = number(row.old_score) ?? q32(row.old_stability_q);
  const after = number(row.new_score) ?? q32(row.new_stability_q);
  const lowered = row.direction === 'lower' || (before !== null && after !== null && after < before);
  return {
    receiptId: text(row.receipt_id),
    memoryId,
    triggerId,
    entity: text(row.shared_entity) ?? '',
    reason: text(row.reason) ?? '',
    before,
    after,
    direction: text(row.undo_of) ? 'undo' : lowered ? 'lower' : 'raise',
    at: number(row.timestamp_ms),
  };
}

export function changes(rows: readonly Record<string, unknown>[]): Change[] {
  // An undo row names the raise it reverted; that raise no longer counts as something that came back.
  const undone = new Set(rows.map(r => text(r.undo_of)).filter((id): id is string => id !== null));
  return rows
    .map(change)
    .filter((c): c is Change => c !== null)
    .map(c => (c.receiptId && undone.has(c.receiptId) ? { ...c, direction: 'undo' as const } : c))
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
}

export function score(n: number | null): string {
  if (n === null) return '—';
  return n >= 100 ? n.toFixed(0) : n.toFixed(2);
}
