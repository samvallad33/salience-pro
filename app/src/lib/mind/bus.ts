// One engine per window, and the wires between the field and the chat. Home owns
// the engine; Talk, What came back and the receipt watcher speak through here.
// Field and chat are linked only by ids the owner returns, never by matching words.
import {SvelteMap} from 'svelte/reactivity';
import type {MindEngine, FieldMemory} from './engine';
import type {OwnerMemory, OwnerStatus, PlanStatus, H2skSignals} from '../desktop/runtime';

let engine: MindEngine | null = null;
/** Saves made by Talk: their raises are Talk's to show, and they are not "another AI". */
const ownSaves = new Set<string>();
let busy = 0;

export const mind = {
  attach(e: MindEngine) { engine = e; },
  detach() { engine = null; },
  get engine() { return engine; },
  begin() { busy++; },
  end(savedId?: string) { if (savedId) ownSaves.add(savedId); busy = Math.max(0, busy - 1); },
  get busy() { return busy > 0; },
  isOwn(id: string) { return ownSaves.has(id); },
  /** An import's saves: their raises are history settling in, never one flight each. */
  own(ids: string[]) { ids.forEach(id => ownSaves.add(id)); },
};

/** A Backfill raise, as the moment runner plays it. */
export type CameBackMoment = {
  memoryId: string;
  triggerId: string;
  entity: string;
  before: number | null;
  after: number | null;
  receiptId: string | null;
  source: 'talk' | 'other';
  old?: OwnerMemory | null;
  trigger?: OwnerMemory | null;
  h2sk?: H2skSignals;
  previewMode?: 'embrace' | 'alert' | 'eureka' | 'timebridge' | 'constellation';
};
/** A quiet line the field adds to the chat thread. */
export type ChatEvent = { kind: 'away' | 'other' | 'raised'; text: string; memoryId?: string; receiptId?: string };
type Events = {
  /** A provider choice applies to every mounted view before another turn. */
  aiChanged: OwnerStatus;
  /** field → chat: the memory under the cursor, or null. */
  peek: { memory: OwnerMemory; pinned: boolean } | null;
  /** field → chat: light the bubble that saved this memory. */
  hover: string | null;
  /** anything → chat: fill the composer and focus it. */
  compose: string;
  /** anything → Home: change room. */
  goto: { tab: 'talk' | 'came' | 'connections'; receiptId?: string; memoryId?: string };
  /** field → chat: a quiet line in the thread. */
  event: ChatEvent;
  /** Talk or the watcher → Home's moment runner. */
  cameBack: CameBackMoment;
  /** Home → What came back, when a raise lands while it is open. */
  arrival: CameBackMoment;
  /** the menu → Talk: start a new conversation (the memory stays). */
  newChat: true;
  /** the menu → Talk: talk without saving anything, or go back to remembering. */
  offRecord: boolean;
  /** the menu → Talk: open the chooser of AIs. */
  choose: true;
  /** onboarding → Talk: the first thing the person asked to be remembered, sent as their first message. */
  firstWords: string;
  /** the menu → Home: open Bring your memories. */
  bring: true;
  /** an import → Home: N memories just came home; light the tab once. */
  imported: number;
  /** anything → Home: open Salience Pro (the price, the checkout, the key). */
  pro: true;
  /** Free or Pro changed (a turn counted, Pro unlocked or ended): everyone showing it refreshes. */
  plan: PlanStatus;
  /** the menu → the overview: bring one of its sections into view. */
  section: 'who' | 'try' | 'ais' | 'came';
  /** the orientation → Talk: show (or take away) the labelled example of something coming back. Nothing is saved. */
  example: boolean;
  /** the menu → Talk: open the list of your chats. */
  chats: true;
  /** the menu (or anywhere) → Home: open Settings. */
  settings: true;
  /** Settings → Talk: every chat was deleted from this Mac; start over with a new one. */
  chatsCleared: true;
  /** Your universe → Talk: a moment was undone there (its receipt id), so Talk shows it undone too. */
  undone: string;
  /** Talk → Home: replay an RSB moment and capture a 60fps WebGPU video clip of the ignition. */
  recordMoment: CameBackMoment;
  /** Anywhere → Home: open #1 Cryptographic Proof-of-Care modal for a memory. */
  proofOfCare: OwnerMemory;
  /** Anywhere → Home: open #9 3D Belief Evolution Tree (optional initial topic/entity). */
  beliefTree: string | null;
  /** Anywhere → Home: open #5 Event-Locked Time Capsule Stars studio. */
  capsules: true;
  /** Talk or Capsule Studio → Home: detonate a decrypted sapphire Time Capsule star in the sky. */
  capsuleUnlocked: { id: string; title: string; message: string; unlockedBy: string };
  /** Anywhere → Home: open #7 Floating Guardian Orb (Document Picture-in-Picture). */
  guardianOrb: true;
};
type Listener<K extends keyof Events> = (v: Events[K]) => void;
const listeners = new Map<keyof Events, Set<Listener<never>>>();
export function on<K extends keyof Events>(k: K, fn: Listener<K>): () => void {
  const set = listeners.get(k) ?? new Set();
  set.add(fn as Listener<never>);
  listeners.set(k, set);
  return () => { set.delete(fn as Listener<never>); };
}
let pendingCompose: string | null = null;
let pendingEvents: ChatEvent[] = [];
let pendingSection: Events['section'] | null = null;
export function emit<K extends keyof Events>(k: K, v: Events[K]) {
  const set = listeners.get(k);
  if (!set?.size) {
    if (k === 'compose') pendingCompose = v as string;
    if (k === 'event') pendingEvents = [...pendingEvents, v as ChatEvent].slice(-5);
    if (k === 'section') pendingSection = v as Events['section'];
    return;
  }
  set.forEach(fn => (fn as Listener<K>)(v));
}
/** A section asked for while the overview was still opening. */
export function takeSection(): Events['section'] | null { const v = pendingSection; pendingSection = null; return v; }
/** A compose sent while Talk was not on screen waits for it to mount. */
export function takeCompose(): string | null { const v = pendingCompose; pendingCompose = null; return v; }
/** Lines the field wanted to say while Talk was not on screen. */
export function takeEvents(): ChatEvent[] { const v = pendingEvents; pendingEvents = []; return v; }

/** Where the person was in Your universe, so returning from Talk opens the same place. */
export const universeMemo: { view: string; entity: string | null; picked: string | null } = { view: 'overview', entity: null, picked: null };

/** Memory content by id, filled from the field list and lookups, for peeks, dots and cards. Reactive, so a late lookup fills in what is already on screen. */
export const memories = new SvelteMap<string, OwnerMemory>();
export function cache(list: OwnerMemory[]) { for (const m of list) memories.set(m.id, m); }
/** Keep earlier wording available to receipts while retiring it from Explore. */
export function supersede(id:string,nextId:string){if(id===nextId)return;const old=memories.get(id);if(old)memories.set(id,{...old,supersededBy:nextId});engine?.forget(id);}
export function activeMemories(){return [...memories.values()].filter(m=>!m.supersededBy&&!m.importInvalidated);}
export function invalidateImport(batch:string,invalidated:boolean){for(const m of memories.values())if(m.importBatch===batch||m.importBatch?.startsWith(batch+':')){memories.set(m.id,{...m,importInvalidated:invalidated});if(invalidated)engine?.forget(m.id);}}
/**
 * Saves made by Talk carry the exact tag `companion`, and Stara's own writes carry `companion-link`
 * (the trigger of a raise she picked), `companion-filing`, `companion-asked` or `companion-answered`
 * (companion.rs); none is "another AI".
 */
const TALK_TAGS = ['companion', 'companion-link', 'companion-filing', 'companion-asked', 'companion-answered'];
export function isTalkSave(id: string) { return mind.isOwn(id) || !!memories.get(id)?.tags.some(t => TALK_TAGS.includes(t)); }

/** Receipts the person has seen on What came back, kept per viewer. */
const SEEN = 'vestige.came.seen.v1';
let seenSet: Set<string> | null = null;
function loadSeen(): Set<string> | null {
  if (seenSet) return seenSet;
  try { const raw = localStorage.getItem(SEEN); if (raw) seenSet = new Set(JSON.parse(raw) as string[]); } catch { /* private window: nothing is unseen */ }
  return seenSet;
}
function keepSeen() { try { localStorage.setItem(SEEN, JSON.stringify([...(seenSet ?? [])])); } catch { /* per-viewer convenience only */ } }
/** First run: everything already in the store counts as seen, so nothing floods in. */
export function seedSeen(ids: string[]) { if (!loadSeen()) { seenSet = new Set(ids); keepSeen(); } }
/** Forget seen keys for receipts the owner no longer lists, so the store never grows without bound. */
export function pruneSeen(current: string[]) {
  const s = loadSeen();
  if (!s) return;
  const live = new Set(current);
  seenSet = new Set([...s].filter(id => live.has(id)));
  keepSeen();
}
export function isSeen(id: string) { return loadSeen()?.has(id) ?? true; }
export function markSeen(ids: string[]) { const s = loadSeen() ?? new Set<string>(); ids.forEach(id => s.add(id)); seenSet = s; keepSeen(); }

export const NARROW = 900;
/** Where the Talk column starts (CSS px); 0 when the window is narrow and Talk covers it. */
export function panelLeft(): number {
  const w = innerWidth;
  return w < NARROW ? 0 : w - Math.min(600, Math.round(w * 0.42));
}
/** The ✦ in the What came back tab, where light that came back docks. */
export function tabAnchor(): {x: number; y: number; r: number} | null {
  const r = document.querySelector('.tab-orb')?.getBoundingClientRect();
  return r ? {x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2} : null;
}

export function asField(m: OwnerMemory | {id: string; content?: string; nodeType?: string; tags?: string[]; createdAt?: string; retentionStrength?: number}): FieldMemory {
  return {
    id: m.id,
    createdAt: m.createdAt ?? new Date().toISOString(),
    retention: typeof m.retentionStrength === 'number' ? m.retentionStrength : 1,
    tags: m.tags ?? [],
    nodeType: m.nodeType ?? 'note',
  };
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** The question a memory invites, put in the composer for the person to edit and send. */
export const askAbout = (m: OwnerMemory) => `What should I keep in mind about "${clip(m.content, 70)}"?`;
export const ago = (iso: string) => {
  const d = (Date.now() - Date.parse(iso)) / 1000;
  if (!Number.isFinite(d)) return '';
  if (d < 90) return 'just now';
  if (d < 5400) return `${Math.round(d / 60)} min ago`;
  if (d < 129600) return `${Math.round(d / 3600)} h ago`;
  return `${Math.round(d / 86400)} days ago`;
};
