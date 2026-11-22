// Bring your memories home. Everything here runs on this Mac: a Quick Start
// list pasted from another AI, or the original export archive from ChatGPT or
// Claude, read straight from its ZIP. Only the passages the person chooses go
// to the AI they chose, and only after they agree to it.
import { unzipSync, strFromU8 } from 'fflate';
import type { Passage } from './desktop/runtime';

/** The prompt to paste into the other AI. Dates only when it really knows them. */
export const QUICK_START_PROMPT = `I'm bringing a copy of my existing AI memories into Vestige, my personal memory system.

Please list the memories and personal context you can actually access about me. Include preferences, important people, relationships, experiences, goals, projects, recurring concerns, corrections, and instructions I've given you.

Use one distinct memory per line. Include the original date only when you genuinely know it, otherwise write "date unknown." Preserve meaningful details and distinguish things I explicitly said from conclusions you inferred.

Do not invent memories, dates, conversations, or relationships. Do not claim to have examined conversations you cannot access. Exclude passwords, API keys, and other credentials.

Format each line as:
[known date or unknown] | [fact / preference / event / instruction] | [memory]

Tell me when the list is complete, and mention any limitations in what you were able to access.`;

const MAX_PASSAGE = 6000;
const MAX_CALL = 11_000;

// hardcode-scan: protocol (API key and secret token prefix formats for credential redaction)
const SECRET = /(sk-(?:ant-|proj-|svcacct-|admin-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|A(?:KIA|SIA)[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|(?:sk|rk)_live_[A-Za-z0-9]{10,}|(?:password|passcode|api[_ ]?key)\s*[:=]\s*\S+)/gi;

/** Remove anything credential-shaped; says how many were removed. */
export function scrub(text: string): { text: string; removed: number } {
  let removed = 0;
  const clean = text.replace(SECRET, () => { removed++; return '[removed]'; });
  return { text: clean, removed };
}

/** A calendar date YYYY-MM-DD from a Date, an ISO string or epoch seconds. */
export function day(value: unknown): string | undefined {
  let ms: number | undefined;
  if (typeof value === 'number' && Number.isFinite(value)) ms = value > 1e12 ? value : value * 1000;
  else if (typeof value === 'string' && value.trim()) ms = Date.parse(value);
  if (ms === undefined || !Number.isFinite(ms)) return undefined;
  const iso = new Date(ms).toISOString().slice(0, 10);
  return iso >= '1900-01-01' && ms <= Date.now() ? iso : undefined;
}

function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const KINDS = ['fact', 'preference', 'event', 'instruction'];

/** Quick Start: one memory per line, in the prompt's `date | kind | memory` form or plain. */
export function parseQuickStart(text: string, from = 'another AI'): { passages: Passage[]; removed: number } {
  const { text: clean, removed } = scrub(text);
  const passages: Passage[] = [];
  for (const raw of clean.split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim();
    if (line.length < 4) continue;
    const parts = line.split('|').map(p => p.trim().replace(/^\[|\]$/g, '').trim());
    let date: string | undefined, kind: string | undefined, memory = line;
    if (parts.length >= 3) {
      date = /^\d{4}-\d{2}-\d{2}$/.test(parts[0]) ? day(parts[0]) : undefined;
      const k = parts[1].toLowerCase();
      kind = KINDS.includes(k) ? k : undefined;
      memory = parts.slice(2).join(' | ');
    }
    // The other AI's closing remarks are not memories.
    if (/^(?:that(?:'s| is)|this is|the list is)\b.*\b(?:complete|full list|end of)|^(?:limitations?|note)\s*:/i.test(memory)) continue;
    if (memory.replace('[removed]', '').trim().length < 4) continue;
    passages.push({ key: `pasted:${hash(memory)}`, text: memory.slice(0, MAX_PASSAGE), date, source: `pasted from ${from}`, title: null, kind: kind ?? null });
  }
  return { passages, removed };
}

/** One conversation from an export: what the person said, in order. */
export type Conversation = {
  key: string;
  title: string;
  date?: string;
  source: 'ChatGPT' | 'Claude';
  said: string[];
};

type GptNode = { message?: { author?: { role?: string }; content?: { parts?: unknown[]; content_type?: string }; create_time?: number | null } | null; parent?: string | null };
type GptConversation = { id?: string; conversation_id?: string; title?: string; create_time?: number; current_node?: string; mapping?: Record<string, GptNode> };
type ClaudeMessage = { sender?: string; text?: string; content?: { type?: string; text?: string }[]; created_at?: string };
type ClaudeConversation = { uuid?: string; name?: string; created_at?: string; chat_messages?: ClaudeMessage[] };

/** ChatGPT keeps every branch; only the one that ends at `current_node` happened. */
function fromChatGpt(c: GptConversation): Conversation | null {
  const mapping = c.mapping ?? {};
  const said: string[] = [];
  const seen = new Set<string>();
  let id = c.current_node;
  while (id && mapping[id] && !seen.has(id)) {
    seen.add(id);
    const m = mapping[id].message;
    if (m?.author?.role === 'user') {
      const text = (m.content?.parts ?? []).filter((p): p is string => typeof p === 'string').join('\n').trim();
      if (text) said.unshift(text);
    }
    id = mapping[id].parent ?? undefined;
  }
  const key = c.conversation_id ?? c.id;
  if (!key || !said.length) return null;
  return { key: `chatgpt:${key}`, title: c.title?.trim() || 'Untitled conversation', date: day(c.create_time), source: 'ChatGPT', said };
}

function fromClaude(c: ClaudeConversation): Conversation | null {
  const said = (c.chat_messages ?? [])
    .filter(m => m.sender === 'human')
    .map(m => (m.text?.trim() || (m.content ?? []).filter(b => b.type === 'text').map(b => b.text ?? '').join('\n')).trim())
    .filter(Boolean);
  if (!c.uuid || !said.length) return null;
  return { key: `claude:${c.uuid}`, title: c.name?.trim() || 'Untitled conversation', date: day(c.created_at), source: 'Claude', said };
}

/** Which AI made this export, by its shape. */
export function conversationsFrom(data: unknown): Conversation[] | null {
  if (!Array.isArray(data) || !data.length) return null;
  const first = data[0] as Record<string, unknown>;
  if (first && typeof first === 'object' && 'mapping' in first) {
    return (data as GptConversation[]).map(fromChatGpt).filter((c): c is Conversation => !!c);
  }
  if (first && typeof first === 'object' && 'chat_messages' in first) {
    return (data as ClaudeConversation[]).map(fromClaude).filter((c): c is Conversation => !!c);
  }
  return null;
}

export class ArchiveError extends Error {}

/** Read an export archive (the ZIP as downloaded, or its conversations JSON). Newest first. */
export async function readArchive(file: File): Promise<Conversation[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const texts: string[] = [];
  const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (zipped) {
    let files: Record<string, Uint8Array>;
    try {
      // ChatGPT names it conversations.json (newer exports split it into numbered files); Claude too.
      files = unzipSync(bytes, { filter: f => /(^|\/)conversations[^/]*\.json$/i.test(f.name) });
    } catch {
      throw new ArchiveError('That ZIP could not be opened. Try the file exactly as it downloaded.');
    }
    for (const name of Object.keys(files).sort()) texts.push(strFromU8(files[name]));
  } else {
    texts.push(new TextDecoder().decode(bytes));
  }
  if (!texts.length) throw new ArchiveError('This archive has no conversations file. Use the export from ChatGPT or Claude.');
  const all: Conversation[] = [];
  for (const text of texts) {
    let data: unknown;
    try { data = JSON.parse(text); } catch { throw new ArchiveError('The conversations file in this archive is damaged.'); }
    const found = conversationsFrom(data);
    if (!found) throw new ArchiveError('This archive is not a ChatGPT or Claude export we can read.');
    all.push(...found);
  }
  const unique = [...new Map(all.map(c => [c.key, c])).values()];
  return unique.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}

/** A conversation as one passage: what the person said, scrubbed and bounded. */
export function passageOf(c: Conversation): { passage: Passage; removed: number } {
  const { text, removed } = scrub(c.said.join('\n'));
  return { passage: { key: c.key, text: text.slice(0, MAX_PASSAGE), date: c.date ?? null, source: c.source, title: c.title.slice(0, 120), kind: null }, removed };
}

/** Group passages into steps the AI can read in one call. */
export function steps(passages: Passage[]): Passage[][] {
  const out: Passage[][] = [];
  let current: Passage[] = [];
  let size = 0;
  for (const p of passages) {
    if (current.length && (size + p.text.length > MAX_CALL || current.length >= 25)) { out.push(current); current = []; size = 0; }
    current.push(p);
    size += p.text.length;
  }
  if (current.length) out.push(current);
  return out;
}

/** "June 2021", or "date unknown". */
export function when(date?: string | null): string {
  if (!date) return 'date unknown';
  const d = new Date(`${date}T12:00:00Z`);
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
