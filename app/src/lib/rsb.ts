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

export type RsbTone = 'heads-up' | 'gentle' | null;
export type RsbTier = 'quiet' | 'whisper' | 'remembered';

export const RSB_REMEMBERED_COOLDOWN_MS = 120_000;
export const RSB_URGENT_COOLDOWN_MS = 25_000;

export type Change = {
  receiptId: string | null;
  memoryId: string;
  triggerId: string;
  entity: string;
  reason: string;
  why?: string | null;
  tone?: RsbTone;
  before: number | null;
  after: number | null;
  direction: 'raise' | 'lower' | 'undo';
  at: number | null;
};

const text = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : null);
const nonEmptyText = (v: unknown) => {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export function normalizeRsbTone(v: unknown): RsbTone {
  if (typeof v !== 'string') return null;
  const norm = v.trim().toLowerCase();
  if (norm === 'heads-up') return 'heads-up';
  if (norm === 'gentle') return 'gentle';
  return null;
}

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

/** One receipt or preview row; rows without both memory ids or zero-delta / missing-score no-ops are dropped. */
export function change(row: Record<string, unknown>): Change | null {
  const memoryId = text(row.memory_id);
  const triggerId = text(row.trigger_id);
  if (!memoryId || !triggerId) return null;

  const undoOf = nonEmptyText(row.undo_of);
  const why = nonEmptyText(row.why);
  const tone = normalizeRsbTone(row.tone);
  const before = number(row.old_score) ?? q32(row.old_stability_q);
  const after = number(row.new_score) ?? q32(row.new_stability_q);

  const isUndo = undoOf !== null || row.direction === 'undo';
  const isLower = !isUndo && (row.direction === 'lower' || (before !== null && after !== null && after < before));
  const hasPositiveDelta = before !== null && after !== null && after > before;
  const isRaise = !isUndo && !isLower && (hasPositiveDelta || why !== null);

  // Guard against zero-delta (before === after) or missing scores without an explicit judge `why` or `undo_of`.
  if (!isUndo && !isLower && !isRaise) return null;

  return {
    receiptId: text(row.receipt_id),
    memoryId,
    triggerId,
    entity: text(row.shared_entity) ?? '',
    reason: text(row.reason) ?? '',
    why,
    tone,
    before,
    after,
    direction: isUndo ? 'undo' : isLower ? 'lower' : 'raise',
    at: number(row.timestamp_ms),
  };
}

export function changes(rows: readonly Record<string, unknown>[]): Change[] {
  // An undo row names the raise it reverted; that raise no longer counts as something that came back.
  const undone = new Set(rows.map(r => nonEmptyText(r.undo_of)).filter((id): id is string => id !== null));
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

export type RsbTierInput = {
  before?: number | null;
  after?: number | null;
  why?: string | null;
  tone?: RsbTone | string | null;
  hasConstraint?: boolean;
  hasConflict?: boolean;
  retrievabilityJump?: number | null;
  lastRememberedAt?: number;
  nowMs?: number;
  preview?: boolean;
  reducedMotion?: boolean;
};

/**
 * Deterministic 3-tier emotional gating for Retroactive Salience Backfill:
 * - `'remembered'` (Tier 2): 4.4s chiaroscuro opening. Enforces a 120s cooldown across turns,
 *   overridden down to 25s strictly for urgent `'heads-up'` safety/conflict recalls.
 * - `'whisper'` (Tier 1): gentle field pulse when `ratio >= 1.25 || hasWhy` (including when Tier 2 is on cooldown).
 * - `'quiet'` (Tier 0): silent orb gold settle + badge increment for minor boosts (`< 1.25x` with no `why`) or zero-delta.
 */
export function classifyRsbTier(input: RsbTierInput): RsbTier {
  const before = typeof input.before === 'number' && Number.isFinite(input.before) ? input.before : null;
  const after = typeof input.after === 'number' && Number.isFinite(input.after) ? input.after : null;
  const hasWhy = nonEmptyText(input.why) !== null;

  if (!input.preview && before !== null && after !== null && after < before) {
    return 'quiet';
  }
  if (!input.preview && before !== null && after !== null && after === before && !hasWhy) {
    return 'quiet';
  }

  const hasDelta = before !== null && after !== null && after > before;
  if (!input.preview && !hasDelta && !hasWhy) {
    return 'quiet';
  }

  const ratio =
    before !== null && after !== null
      ? before > 0
        ? after / before
        : after > 0
          ? Infinity
          : 1
      : 1;

  const tone = normalizeRsbTone(input.tone);
  const isSafetyOrConflict = Boolean(input.hasConstraint) || Boolean(input.hasConflict);
  const isUrgentHeadsUp = tone === 'heads-up' || isSafetyOrConflict;

  if (input.reducedMotion) {
    return ratio >= 1.25 || hasWhy || isUrgentHeadsUp ? 'whisper' : 'quiet';
  }

  const jump = typeof input.retrievabilityJump === 'number' && Number.isFinite(input.retrievabilityJump) ? input.retrievabilityJump : 0;
  const qualifiesRemembered =
    Boolean(input.preview) ||
    isUrgentHeadsUp ||
    ratio >= 1.4 ||
    (hasWhy && (ratio >= 1.25 || before === null || after === null)) ||
    jump >= 0.35;

  if (qualifiesRemembered) {
    const now = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
    const last = typeof input.lastRememberedAt === 'number' && Number.isFinite(input.lastRememberedAt) ? input.lastRememberedAt : 0;
    const requiredCooldown = isUrgentHeadsUp ? RSB_URGENT_COOLDOWN_MS : RSB_REMEMBERED_COOLDOWN_MS;
    if (input.preview || last <= 0 || now - last >= requiredCooldown) {
      return 'remembered';
    }
  }

  if (ratio >= 1.25 || hasWhy || isUrgentHeadsUp) {
    return 'whisper';
  }

  return 'quiet';
}

// Lightweight cross-room RSB context & lockstep 3.35s handoff coordination
// (keeps `bus.ts` types untouched while bridging `why`, `tone`, and `rsbHandoff` between Home and Talk).
export type RsbMomentMeta = {
  why?: string | null;
  tone?: RsbTone;
  tier?: RsbTier;
};

export type RsbHandoffDetail = {
  triggerId: string;
  memoryId: string;
  receiptId: string | null;
};

const momentMetaByKey = new Map<string, RsbMomentMeta>();
const handoffListeners = new Set<(detail: RsbHandoffDetail) => void>();

export function rsbMetaKey(memoryId: string, triggerId: string, receiptId?: string | null): string {
  return receiptId ? `r:${receiptId}` : `m:${memoryId}:${triggerId}`;
}

export function stashRsbMomentMeta(
  ids: { memoryId: string; triggerId: string; receiptId?: string | null },
  meta: RsbMomentMeta
): void {
  if (momentMetaByKey.size > 128) {
    const oldest = momentMetaByKey.keys().next().value;
    if (oldest !== undefined) momentMetaByKey.delete(oldest);
  }
  momentMetaByKey.set(rsbMetaKey(ids.memoryId, ids.triggerId, receiptIdOf(ids.receiptId)), meta);
  momentMetaByKey.set(`m:${ids.memoryId}:${ids.triggerId}`, meta);
}

function receiptIdOf(v?: string | null): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

export function readRsbMomentMeta(ids: {
  memoryId: string;
  triggerId: string;
  receiptId?: string | null;
}): RsbMomentMeta | undefined {
  const rid = receiptIdOf(ids.receiptId);
  return (rid ? momentMetaByKey.get(`r:${rid}`) : undefined) ?? momentMetaByKey.get(`m:${ids.memoryId}:${ids.triggerId}`);
}

export function emitRsbHandoff(detail: RsbHandoffDetail): void {
  for (const fn of handoffListeners) {
    try {
      fn(detail);
    } catch {
      // Listener errors never interrupt scene choreography.
    }
  }
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent<RsbHandoffDetail>('rsbHandoff', { detail }));
  }
}

export function onRsbHandoff(fn: (detail: RsbHandoffDetail) => void): () => void {
  handoffListeners.add(fn);
  return () => {
    handoffListeners.delete(fn);
  };
}
