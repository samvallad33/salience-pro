// The sole Tauri import boundary. No arbitrary renderer-selected operation.
import { invoke as nativeInvoke } from '@tauri-apps/api/core';
import { invoke as browserInvoke } from '../web/owner';
async function invoke<T>(command: string, args?: { request?: unknown }): Promise<T> {
  return __WEB__ ? browserInvoke<T>(command, args) : nativeInvoke<T>(command, args);
}
import { exactId, message, type DashboardReads, type Overview, type MemoryDetail, type Receipt } from '../contract';

type ReadCommand = 'dashboard_overview' | 'memory_get' | 'memory_trace' | 'receipt_get';
async function read<T>(command: ReadCommand, id?: string): Promise<T> {
  try { return await invoke<T>(command, id === undefined ? {} : { request: { id } }); }
  catch (error) { throw message(error); }
}

export const desktopReads: DashboardReads = Object.freeze({
  overview: () => read<Overview>('dashboard_overview'),
  memory: (id: string) => read<MemoryDetail>('memory_get', exactId(id, 'mem-')),
  receipt: (id: string) => read<Receipt>('receipt_get', exactId(id, 'eff-')),
  trace: (id: string) => read<never>('memory_trace', exactId(id, 'mem-')),
});

// Consolidated owner status cache & single-flight deduplication so Home and Talk never double-poll.
const STATUS_DEDUPE_MS = 1200;
export const MAX_TURN_HISTORY = 24;
let inflightStatus: Promise<OwnerStatus> | null = null;
let lastStatusValue: OwnerStatus | null = null;
let lastStatusAt = 0;
const statusListeners = new Set<(status: OwnerStatus) => void>();

function notifyOwnerStatus(next: OwnerStatus): void {
  lastStatusValue = next;
  lastStatusAt = Date.now();
  for (const fn of statusListeners) {
    try { fn(next); } catch { /* listener error ignored */ }
  }
}

export function subscribeOwnerStatus(fn: (status: OwnerStatus) => void): () => void {
  statusListeners.add(fn);
  if (lastStatusValue) {
    try { fn(lastStatusValue); } catch { /* ignore */ }
  }
  return () => { statusListeners.delete(fn); };
}

export function cachedOwnerStatus(): OwnerStatus | null {
  return lastStatusValue;
}

async function fetchOwnerStatus(force = false): Promise<OwnerStatus> {
  const now = Date.now();
  if (!force && lastStatusValue && now - lastStatusAt < STATUS_DEDUPE_MS) {
    return lastStatusValue;
  }
  if (inflightStatus) return inflightStatus;
  inflightStatus = ownerCall<OwnerStatus>('owner_status')
    .then(s => {
      notifyOwnerStatus(s);
      return s;
    })
    .finally(() => {
      inflightStatus = null;
    });
  return inflightStatus;
}

function abortCoded(): Coded {
  const err: Coded = new Error('Turn cancelled');
  err.name = 'AbortError';
  err.code = 'aborted';
  return err;
}

function withAbortSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortCoded());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortCoded());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      val => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      err => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export type TurnOptions = {
  companion?: string;
  user?: string | null;
  tone?: string;
  length?: string;
  avoid?: string[];
  askFollowUp?: boolean;
  customInstructions?: string;
  voice?: boolean;
  signal?: AbortSignal;
};

// The user's live store, through the running owner. Read-only; Backfill is
// previewed with dry_run and never applied from here.
type OwnerCommand = 'owner_status' | 'memories_recent' | 'owner_memory' | 'rsb_receipts' | 'rsb_preview' | 'dashboard_open' | 'companion_turn' | 'ai_key_set' | 'ai_key_clear' | 'memories_field' | 'memories_history' | 'local_ai_status' | 'local_ai_progress' | 'agents_status' | 'memory_seal' | 'rsb_undo';
async function ownerCall<T>(command: OwnerCommand, id?: string): Promise<T> {
  try { return await invoke<T>(command, id === undefined ? {} : { request: { id } }); }
  catch (error) { throw message(error); }
}

export const owner = Object.freeze({
  status: (opts?: { force?: boolean }) => fetchOwnerStatus(Boolean(opts?.force)),
  recent: () => ownerCall<{ memories: OwnerMemory[]; total: number }>('memories_recent'),
  field: () => ownerCall<{ memories: OwnerMemory[]; total: number }>('memories_field'),
  history: () => ownerCall<{ memories: OwnerMemory[]; chainRoot: string }>('memories_history'),
  memory: (id: string) => ownerCall<OwnerMemory>('owner_memory', id),
  receipts: () => ownerCall<{ receipts: Record<string, unknown>[] }>('rsb_receipts'),
  preview: (id: string) => ownerCall<BackfillPreview>('rsb_preview', id),
  openDashboard: () => ownerCall<void>('dashboard_open'),
  // The user's own AI key goes to the Keychain through Rust and never comes back.
  // A key is saved for one service (and one address); it is only ever sent there.
  setKey: async (key: string, kind?: ProviderKind, url?: string) => {
    try {
      const ok = await invoke<boolean>('ai_key_set', { request: { key, ...(kind ? { kind } : {}), ...(url ? { url } : {}) } });
      void fetchOwnerStatus(true).catch(() => {});
      return ok;
    } catch (error) { throw message_(error); }
  },
  clearKey: async () => {
    const ok = await ownerCall<boolean>('ai_key_clear');
    void fetchOwnerStatus(true).catch(() => {});
    return ok;
  },
  // Any AI can answer in Talk: a free model on this Mac, Claude, or any OpenAI-compatible service.
  setProvider: async (kind: ProviderKind, url?: string, model?: string) => {
    try {
      const ok = await invoke<boolean>('ai_provider_set', { request: { kind, ...(url ? { url } : {}), ...(model ? { model } : {}) } });
      void fetchOwnerStatus(true).catch(() => {});
      return ok;
    } catch (error) { throw message_(error); }
  },
  localAi: () => ownerCall<LocalAi>('local_ai_status'),
  pullModel: async (model: string) => { try { return await invoke<boolean>('local_ai_pull', { request: { model } }); } catch (error) { throw message_(error); } },
  pullProgress: () => ownerCall<ModelPull | null>('local_ai_progress'),
  // One word from the AI answering now: whether its address, model and key work. Nothing is saved.
  // The app's own settings on this Mac (notifications), and its version.
  prefs: async () => { try { return await invoke<Prefs>('prefs_get'); } catch (error) { throw coded(error); } },
  // Only the choices given change; the rest stay. Health details and the age check are enforced in Rust.
  setPrefs: async (changes: { notify?: boolean; health?: boolean; adult?: boolean }) => { try { return await invoke<Prefs>('prefs_set', { request: changes }); } catch (error) { throw coded(error); } },
  aiTest: async () => { try { return await invoke<AiTest>('ai_test'); } catch (error) { throw coded(error); } },
  // Every AI on this Mac can write into the same Vestige.
  agents: () => ownerCall<AgentLink[]>('agents_status'),
  connectAgent: async (id: string) => { try { return await invoke<boolean>('agents_connect', { request: { id } }); } catch (error) { throw message_(error); } },
  // The paid turn: remember with exact tags, let Backfill raise what matters, reply from it.
  // Off the record (remember false), nothing from the message is saved.
  turn: async (
    message: string,
    history: ChatLine[],
    today: string,
    deep: boolean,
    remember = true,
    names?: TurnOptions
  ) => {
    if (names?.signal?.aborted) throw abortCoded();
    const boundedHistory = history.length > MAX_TURN_HISTORY ? history.slice(-MAX_TURN_HISTORY) : history;
    const extra = {
      ...(names?.companion ? { companion: names.companion } : {}),
      ...(names?.user ? { user: names.user } : {}),
      ...(names?.tone ? { tone: names.tone } : {}),
      ...(names?.length ? { length: names.length } : {}),
      ...(names?.avoid?.length ? { avoid: names.avoid } : {}),
      ...(names?.askFollowUp === false ? { askFollowUp: false } : {}),
      ...(names?.customInstructions?.trim() ? { customInstructions: names.customInstructions.trim() } : {}),
      ...(names?.voice ? { voice: true } : {}),
    };
    try {
      return await withAbortSignal(
        invoke<Turn>('companion_turn', { request: { message, history: boundedHistory, today, deep, remember, ...extra } }),
        names?.signal
      );
    } catch (error) {
      if (error && typeof error === 'object' && (error as Coded).code === 'aborted') throw error;
      throw coded(error);
    }
  },
  // The seal on the person's memory, recomputed from their own signed log. Read-only.
  seal: () => ownerCall<Seal>('memory_seal'),
  // The person's own controls. A correction saves a new version (new id) and keeps the old one in
  // the log; an undo restores the exact earlier stability with its own receipt.
  correct: async (id: string, content: string) => { try { return await invoke<Corrected>('memory_correct', { request: { id, content } }); } catch (error) { throw message_(error); } },
  undo: (receiptId: string) => ownerCall<Record<string, unknown>>('rsb_undo', receiptId),
  // One wrong label off a memory: saved again without it (a new id); the old version stays in the log.
  untag: async (id: string, tag: string) => { try { return await invoke<{ nodeId: string }>('memory_untag', { request: { id, tag } }); } catch (error) { throw message_(error); } },
  // Bring your memories home: the chosen AI proposes memories from passages read on this Mac,
  // then the kept ones are saved oldest first with their original moments.
  // What the person talks about most across the whole store, and one topic's newest memories. Read-only.
  topics: async () => { try { return await invoke<Record<string, number>>('universe_topics'); } catch (error) { throw message_(error); } },
  tagged: async (tag: string) => { try { return await invoke<{ memories: OwnerMemory[]; total?: number }>('memories_tagged', { request: { tag } }); } catch (error) { throw message_(error); } },
  importPropose: async (passages: Passage[], today: string) => { try { return await invoke<Draft[]>('import_propose', { request: { passages, today } }); } catch (error) { throw message_(error); } },
  importSave: async (drafts: Draft[], today: string) => { try { return await invoke<ImportSaved>('import_save', { request: { drafts, today } }); } catch (error) { throw message_(error); } },
  // Free or Salience Pro: what's used and what's waiting. Pro is unlocked by the key in the person's
  // Polar receipt; Polar is asked from Rust, and the key is kept in the Keychain once it's granted.
  plan: async () => { try { return await invoke<PlanStatus>('plan_status'); } catch (error) { throw coded(error); } },
  proActivate: async (key: string, today: string) => { try { return await invoke<ProUnlocked>('pro_activate', { request: { key, today } }); } catch (error) { throw coded(error); } },
  proRefresh: async () => { try { return await invoke<PlanStatus>('pro_refresh'); } catch (error) { throw coded(error); } },
  proSignOut: async () => { try { return await invoke<PlanStatus>('pro_sign_out'); } catch (error) { throw coded(error); } },
  proCheckout: async () => { try { return await invoke<boolean>('pro_checkout'); } catch (error) { throw coded(error); } },
  // Polar's customer portal (the Pro key and the subscription) or the support email, fixed at build time.
  proOpen: async (which: 'portal' | 'support') => { try { return await invoke<boolean>('pro_open', { request: { which } }); } catch (error) { throw coded(error); } },
  // Where to reach a person now: the 988 Lifeline's chat (US) or a helpline anywhere. Fixed in Rust.
  helpOpen: async (which: '988' | 'world') => { try { return await invoke<boolean>('help_open', { request: { which } }); } catch (error) { throw coded(error); } },
});
const message_ = message;
/** The error's words plus its code, so a Free limit reads differently from a failure. */
export type Coded = Error & { code?: string };
function coded(error: unknown): Coded {
  const e: Coded = message(error);
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') e.code = error.code;
  return e;
}
export type PlanStatus = { tier: 'free' | 'pro'; messagesUsed: number; messagesLimit: number; memories: number; memoriesLimit: number; moments: number; momentsLimit: number; held: number; heldImports: number; proAvailable: boolean; activationAvailable?: boolean; displayKey: string | null; email: string | null; leaseEndsMs: number | null };
export type ProUnlocked = { status: PlanStatus; released: { saved: string[]; imported: number; stillHeld: number } };
export type Passage = { key: string; text: string; date: string | null | undefined; source: string; title: string | null; kind: string | null };
export type Draft = { key: string; memory: string; kind: string; tags: string[]; date: string | null; source: string };
export type ImportSaved = { saved: number; kept: number; failed: { key: string; reason: string }[]; ids: string[]; oldest: string | null; newest: string | null; held?: number };
export type ChatLine = { role: 'user' | 'assistant'; text: string };
/** One memory the judge picked and RSB raised: why it matters now, and the exact tags joining it (a needed tag, a name, or a GhostLink chain). Chats saved before the judge carry neither. */
export type H2skSignals = { hasConstraint?: boolean; hasConflict?: boolean; hops?: number; surprisal?: number; retrievabilityJump?: number; vocalRegister?: string; engagementMove?: string };
export type CameBack = { memory_id: string; content: string; shared_entity: string; reason: string; why?: string | null; tone?: 'heads-up' | 'gentle' | null; path?: string[]; old_score: number | null; new_score: number | null; receipt_id: string | null; h2sk?: H2skSignals };
export type Turn = {
  model: string; reply: string; saved: { id: string; memory: string; tags: string[] } | null; save_error: string | null; came_back: CameBack[]; needs?: string[]; used: string[]; held?: { memory: string; kind: string; tags: string[]; atMs: number; situations?: string[]; limit?: string } | null; save_skipped?: string | null;
  /** What Stara asked before guessing: a word of the person's own, or a name that sounds like one she knows. */
  memoryEngine?: 'browser-rust-quote-v1' | 'browser-rust-routing-v1' | 'browser-local-v1' | 'browser-h2sk-v1' | 'vestige-core-v6.2.3-wasm';
  memoryProof?: string;
  voice_error?: string;
  asked?: { Word: string } | { Name: [string, string] } | null;
  /** A word the person just taught her: "gg means good game". */
  learned?: string | null;
  /** The risk the message showed, when Stara put support first: nothing was saved or brought back. */
  crisis?: string | null;
};
export type ProviderKind = 'anthropic' | 'ollama' | 'open_ai' | 'browser';
export type Corrected = { nodeId: string; supersedes: string; receiptId: string; newContentPreview?: string };
export type Seal = { memoryId: string; receiptId: string | null; chainValid: boolean; framesVerified: number; segmentsVerified: number; sealedSegmentsVerified: number; gateAllowed: boolean; locallyVerified: boolean; payloadDigest: string };
export type AgentLink = { id: string; name: string; config: string; installed: boolean; connected: boolean; entry: unknown; how: string; note: string };
export type LocalAi = { running: boolean; models: string[] };
export type AiTest = { model: string; reply: string; ms: number };
/** health: null until the person answers whether health details may be saved. adult: they confirmed 18+. */
export type Prefs = { notify: boolean; health: boolean | null; adult: boolean; version: string };
export type ModelPull = { model: string; status: string; completed: number; total: number; done: boolean; error: string | null };
export type OwnerStatus = { connected: boolean; ai: boolean; name?: string | null; provider?: { kind: ProviderKind; model: string; url: string; hasKey: boolean } | null; health: { status: string; version: string; totalMemories: number; averageRetention: number } | null; error: { code: string; message: string } | null; port: number; dashboard: string; store: string; install: string };
export type OwnerMemory = { id: string; content: string; nodeType: string; tags: string[]; createdAt: string; validFrom?: string | null; retentionStrength: number; source?: string | null; reviewCount?: number; retrievalStrength?: number; supersedes?: string; supersededBy?: string; importBatch?: string; importInvalidated?: boolean; importSource?: { createdAt: string | null; source: string; title: string; sourcePart?: string; charOffset?: number; sourceTimestamp?: string | number } };
export type BackfillChange = { memory_id: string; trigger_id: string; shared_entity: string; reason: string; old_score: number; new_score: number; direction: 'raise' | 'lower' };
export type BackfillPreview = { trigger_id: string; changes: BackfillChange[]; would_change: number; scanned: number; reason?: string };
