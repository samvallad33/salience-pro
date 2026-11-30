// Your chats, kept on this device only. Each conversation is stored the way Talk keeps its thread:
// your words and Stara's replies, but memories only by id (read again from the store, which honors
// a suppress). Deleting a chat removes it from this device; what Vestige remembered stays in Vestige.

export type Chat<L> = { id: string; title: string; named: boolean; pinned: boolean; startedAt: number; updatedAt: number; lines: L[] };
export type Library<L> = { current: string; chats: Chat<L>[] };

const KEY = 'vestige.chats.v2';
/** The single thread Talk kept before there was a history: it becomes the first chat. */
const LEGACY = 'vestige.talk.v1';
export const MAX_CHATS = 200;
export const MAX_LINES = 200;
const MIN_EMERGENCY_LINES = 40;

type Said = { role: string; text: string };

export function newId(now = Date.now()): string {
  return `chat-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function blank<L>(now = Date.now()): Chat<L> {
  return { id: newId(now), title: 'New chat', named: false, pinned: false, startedAt: now, updatedAt: now, lines: [] };
}

/** A chat is titled by the first thing you said in it, until you rename it. */
export function titleOf(lines: readonly Said[]): string {
  const first = lines.find(l => l.role === 'user' && l.text.trim());
  if (!first) return 'New chat';
  const t = first.text.trim().replace(/\s+/g, ' ');
  return t.length > 60 ? `${t.slice(0, 59)}…` : t;
}

export function said(lines: readonly Said[]): boolean {
  return lines.some(l => l.role === 'user' && l.text.trim().length > 0);
}

function read(storage: Storage | undefined, key: string): unknown {
  try { return JSON.parse(storage?.getItem(key) ?? 'null'); } catch { return null; }
}

function valid<L>(v: unknown): v is Library<L> {
  return !!v && typeof v === 'object' && typeof (v as Library<L>).current === 'string' && Array.isArray((v as Library<L>).chats);
}

/** The library, or a new one; the old single thread moves in as the first chat. */
export function load<L extends Said>(storage: Storage | undefined = globalThis.localStorage, now = Date.now()): Library<L> {
  const saved = read(storage, KEY);
  if (valid<L>(saved) && saved.chats.length) {
    const chats = saved.chats.filter(c => c && typeof c.id === 'string' && Array.isArray(c.lines));
    const current = chats.some(c => c.id === saved.current) ? saved.current : chats[0]?.id;
    if (current) return { current, chats };
  }
  const legacy = read(storage, LEGACY);
  const first = blank<L>(now);
  if (Array.isArray(legacy) && legacy.length) {
    first.lines = (legacy as L[]).slice(-MAX_LINES);
    first.title = titleOf(first.lines);
  }
  return { current: first.id, chats: [first] };
}

/** Newest-touched first, pinned chats kept, at most MAX_CHATS; only chats with something said are kept besides the open one. */
export function prune<L extends Said>(lib: Library<L>): Library<L> {
  const keep = lib.chats.filter(c => c.id === lib.current || c.pinned || said(c.lines));
  const ordered = [...keep].sort((a, b) => b.updatedAt - a.updatedAt);
  const kept = ordered.filter((c, i) => i < MAX_CHATS || c.pinned || c.id === lib.current);
  return { current: lib.current, chats: kept.map(c => ({ ...c, lines: c.lines.slice(-MAX_LINES) })) };
}

function tryWrite<L extends Said>(storage: Storage, lib: Library<L>): boolean {
  try {
    storage.setItem(KEY, JSON.stringify(lib));
    return true;
  } catch {
    return false;
  }
}

/**
 * Save library to localStorage with deterministic quota-overflow recovery:
 * 1. Write pruned library directly.
 * 2. On QuotaExceededError, clear legacy key, then drop oldest unpinned archived threads one by one.
 * 3. If still over quota, drop oldest pinned archived threads, and finally cap line count on the active thread
 *    so the person's active conversation is never silently lost.
 */
export function save<L extends Said>(lib: Library<L>, storage: Storage | undefined = globalThis.localStorage): void {
  if (!storage) return;
  const base = prune(lib);
  if (tryWrite(storage, base)) {
    try { storage.removeItem(LEGACY); } catch { /* ignore */ }
    return;
  }

  try { storage.removeItem(LEGACY); } catch { /* ignore */ }
  if (tryWrite(storage, base)) return;

  const working = [...base.chats];
  // Step 1: Drop oldest unpinned archived threads first (working is sorted newest-first by prune).
  while (working.length > 1) {
    let dropIdx = -1;
    for (let i = working.length - 1; i >= 0; i--) {
      if (working[i].id !== base.current && !working[i].pinned) {
        dropIdx = i;
        break;
      }
    }
    if (dropIdx < 0) break;
    working.splice(dropIdx, 1);
    if (tryWrite(storage, { current: base.current, chats: working })) return;
  }

  // Step 2: Drop oldest pinned non-current threads if storage is still completely full.
  while (working.length > 1) {
    let dropIdx = -1;
    for (let i = working.length - 1; i >= 0; i--) {
      if (working[i].id !== base.current) {
        dropIdx = i;
        break;
      }
    }
    if (dropIdx < 0) break;
    working.splice(dropIdx, 1);
    if (tryWrite(storage, { current: base.current, chats: working })) return;
  }

  // Step 3: Trim active thread's oldest lines down to MIN_EMERGENCY_LINES so recent turns survive.
  const active = working[0];
  if (active && active.lines.length > MIN_EMERGENCY_LINES) {
    const trimmed = { ...active, lines: active.lines.slice(-MIN_EMERGENCY_LINES) };
    tryWrite(storage, { current: base.current, chats: [trimmed] });
  }
}

/** Snapshot already on disk, never the unsaved continuation visible in Talk. */
export function savedChat<L extends Said>(id: string, storage: Storage | undefined = globalThis.localStorage): Chat<L> | null {
  const saved = read(storage, KEY);
  return valid<L>(saved) ? saved.chats.find(c => c.id === id) ?? null : null;
}

/** Rename, pin, delete and undo-delete must not turn saving back on. With
 * saving off, apply those actions only to the previously saved transcript. */
export function saveManagement<L extends Said>(
  lib: Library<L>,
  keepNew: boolean,
  restored?: Chat<L>,
  storage: Storage | undefined = globalThis.localStorage
): void {
  if (keepNew) {
    save(lib, storage);
    return;
  }
  const saved = read(storage, KEY);
  const previous = new Map((valid<L>(saved) ? saved.chats : []).map(c => [c.id, c]));
  if (restored) previous.set(restored.id, restored);
  if (!previous.size) return;
  const kept = lib.chats
    .filter(c => previous.has(c.id))
    .map(c => {
      const before = previous.get(c.id)!;
      return { ...before, title: c.named ? c.title : titleOf(before.lines), named: c.named, pinned: c.pinned };
    });
  if (!kept.length) {
    clear(storage);
    return;
  }
  const current = kept.some(c => c.id === lib.current) ? lib.current : kept[0].id;
  save({ current, chats: kept }, storage);
}

/** Forget every chat on this device (memories stay in Vestige). */
export function clear(storage: Storage | undefined = globalThis.localStorage): void {
  try { storage?.removeItem(KEY); storage?.removeItem(LEGACY); } catch { /* nothing kept */ }
}

/** Today, Yesterday, Previous 7 days, Previous 30 days, then by month. Pinned first. */
export function grouped<L>(chats: readonly Chat<L>[], now = Date.now()): { label: string; chats: Chat<L>[] }[] {
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  const today = day.getTime(), DAY = 86_400_000;
  const label = (t: number) =>
    t >= today ? 'Today'
      : t >= today - DAY ? 'Yesterday'
        : t >= today - 7 * DAY ? 'Previous 7 days'
          : t >= today - 30 * DAY ? 'Previous 30 days'
            : new Date(t).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const out: { label: string; chats: Chat<L>[] }[] = [];
  const pinned = chats.filter(c => c.pinned).sort((a, b) => b.updatedAt - a.updatedAt);
  if (pinned.length) out.push({ label: 'Pinned', chats: pinned });
  for (const c of chats.filter(c => !c.pinned).sort((a, b) => b.updatedAt - a.updatedAt)) {
    const l = label(c.updatedAt);
    const g = out.find(x => x.label === l) ?? (out.push({ label: l, chats: [] }), out[out.length - 1]);
    g.chats.push(c);
  }
  return out;
}

/** Chats whose title or words contain the search, ignoring case. */
export function search<L extends Said>(chats: readonly Chat<L>[], query: string): Chat<L>[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...chats];
  return chats.filter(c => c.title.toLowerCase().includes(q) || c.lines.some(l => l.text.toLowerCase().includes(q)));
}

/** A chat as plain text, to copy or keep elsewhere. */
export function transcript<L extends Said>(chat: Chat<L>, me = 'You', companion = 'Stara'): string {
  const when = new Date(chat.startedAt).toLocaleString();
  const body = chat.lines
    .filter(l => l.role === 'user' || l.role === 'assistant')
    .map(l => `${l.role === 'user' ? me : companion}: ${l.text}`)
    .join('\n\n');
  return `${chat.title}\n${when}\n\n${body}\n`;
}
