import { quote_turn, analyze_turn, verify_turn_response, scrub_personal_identifiers, restore_personal_identifiers } from './instant-core/salience_web_core';
import { getWasmCore } from './wasm-init';
import { VOICE_MODEL, activeModelId } from './local-model';
import { qwenReady, cancelQwen } from './qwen';
import { generate } from './model';
import type { OwnerMemory } from '../desktop/runtime';

export type PrivacyCoatMapping = {
  real_term: string;
  alias: string;
};

export type ScrubbedPayload = {
  scrubbed_text: string;
  mappings: PrivacyCoatMapping[];
};

export async function scrubPersonalIdentifiers(
  text: string,
  knownNames: string[] = [],
  userName?: string | null
): Promise<ScrubbedPayload> {
  await getWasmCore();
  const raw = scrub_personal_identifiers(
    JSON.stringify({
      text,
      known_names: knownNames,
      user_name: userName ?? undefined
    })
  );
  return JSON.parse(raw);
}

export async function restorePersonalIdentifiers(
  text: string,
  mappings: PrivacyCoatMapping[] = []
): Promise<string> {
  if (!mappings || mappings.length === 0) return text;
  await getWasmCore();
  const raw = restore_personal_identifiers(
    JSON.stringify({
      text,
      mappings
    })
  );
  return JSON.parse(raw);
}

export type QuoteAnswer = {
  reply: string;
  memory: string;
  kind: string;
  tags: string[];
  health: boolean;
  came_back: { id: string; reason: string }[];
  quotes: string[];
  reconsolidated_neighbors?: {
    node_id: string;
    stability_before: number;
    stability_after: number;
    trigger_origin_id: string;
  }[];
  initial_surprisal_s0?: number;
};

export type RsbBackfillReceipt = {
  trigger: 'OutcomeResolution' | 'AffectSpikeOrDrop' | 'BeliefSupersession' | 'GhostLinkBridge';
  origin_node_id: string;
  origin_quote: string;
  origin_timestamp: number;
  fsrs_stability_before: number;
  fsrs_stability_after: number;
  superseded_fact: string | null;
  blake3_receipt_hash: string;
};

export type H2skCompiledContext = {
  fenced_memory_block: string;
  max_sentences: number;
  allow_question: boolean;
  required_anchors: string[];
  superseded_graveyard: string[];
};

export type TurnEnvelope = {
  salient_anchors: string[];
  exact_handles: string[];
  time_arrow: 'Past' | 'PresentOngoing' | 'Future';
  affect_valence: number;
  affect_arousal: number;
  vocal_register: 'MaxHype' | 'WarmEngaged' | 'ChillCasual' | 'QuietGrounded';
  engagement_move: 'MicroMirror' | 'HoldSpace' | 'RsbContinuityCallback' | 'MemoryCallback' | 'CuriousBridge';
  rsb_receipts: RsbBackfillReceipt[];
  h2sk_context: H2skCompiledContext;
  banned_openers: string[];
  banned_clauses: string[];
  memory: string;
  kind: string;
  tags: string[];
  health: boolean;
  came_back: { id: string; reason: string }[];
  quotes: string[];
  reconsolidated_neighbors?: {
    node_id: string;
    stability_before: number;
    stability_after: number;
    trigger_origin_id: string;
  }[];
  initial_surprisal_s0?: number;
};

export type VerificationResult = {
  passed: boolean;
  violations: string[];
  cleaned_reply: string;
  receipt_hash: string;
};

type VoiceStyle = 'plain' | 'gentle' | 'curious';
let cachedStyle: VoiceStyle | undefined,
  voiceBusy = false;

function applyPhrasing(answer: QuoteAnswer, style: VoiceStyle) {
  const opening = answer.came_back.length
    ? 'Something you shared may matter here:'
    : style === 'gentle'
      ? 'Let’s take this a step at a time.'
      : style === 'curious'
        ? 'Let’s explore what you said.'
        : 'You said:';
  const question =
    style === 'gentle'
      ? 'What would help you most right now?'
      : style === 'curious'
        ? 'What feels most important to you here?'
        : 'What would you like to explore about that?';
  answer.reply =
    opening + ' ' + answer.quotes.join(' ') + ' ' + question;
}

export function instantVoice(
  answer: QuoteAnswer,
  message: string,
  preferences: { tone?: string; length?: string } = {}
) {
  if (
    preferences.tone ||
    preferences.length ||
    activeModelId() !== VOICE_MODEL.id ||
    !qwenReady()
  )
    return false;
  const used = !!cachedStyle;
  if (cachedStyle) applyPhrasing(answer, cachedStyle);
  if (!voiceBusy) {
    voiceBusy = true;
    void optionalVoice({ ...answer }, message, preferences).finally(() => (voiceBusy = false));
  }
  return used;
}

export function prepareInstant() {
  return getWasmCore();
}

export async function quoteAnswer(
  message: string,
  records: OwnerMemory[],
  preferences: {
    user?: string;
    tone?: string;
    length?: string;
    avoid?: string[];
    turn_count?: number;
    merkle_head?: string;
  } = {}
): Promise<QuoteAnswer> {
  await prepareInstant();
  return JSON.parse(
    quote_turn(
      JSON.stringify({
        message,
        ...preferences,
        records: records.map(({ id, content, tags }) => ({ id, content, tags }))
      })
    )
  );
}

export async function sourceMetadata(message: string, records: OwnerMemory[]) {
  const { memory, kind, tags, health, came_back } = await quoteAnswer(message, records);
  return { memory, kind, tags, health, came_back };
}

export async function analyzeTurn(
  message: string,
  records: (OwnerMemory & {
    importance?: number;
    supersededBy?: string;
    supersedes?: string;
    reviewCount?: number;
    retentionStrength?: number;
  })[],
  options: {
    user?: string;
    tone?: string;
    length?: string;
    avoid?: string[];
    turn_count?: number;
    merkle_head?: string;
    assistant_history?: string[];
    user_history?: string[];
    now_ms?: number;
  } = {}
): Promise<TurnEnvelope> {
  await prepareInstant();
  const nowMs = options.now_ms ?? Date.now();
  return JSON.parse(
    analyze_turn(
      JSON.stringify({
        message,
        user: options.user ?? '',
        tone: options.tone ?? '',
        length: options.length ?? '',
        avoid: options.avoid ?? [],
        turn_count: options.turn_count ?? 0,
        merkle_head: options.merkle_head ?? 'genesis',
        assistant_history: options.assistant_history ?? [],
        user_history: options.user_history ?? [],
        now_ms: nowMs,
        records: records.map(r => {
          const createdMs = Date.parse(r.createdAt || '');
          return {
            id: r.id,
            content: r.content,
            tags: r.tags ?? [],
            stability: Math.max(1.0, r.importance ?? 1.0),
            timestamp: Number.isFinite(createdMs) ? Math.floor(createdMs / 1000) : 0,
            superseded: !!r.supersededBy
          };
        })
      })
    )
  );
}

export async function verifyTurnResponse(
  envelope: TurnEnvelope,
  candidate: string
): Promise<VerificationResult> {
  await prepareInstant();
  return JSON.parse(
    verify_turn_response(
      JSON.stringify({
        envelope,
        candidate
      })
    )
  );
}

export async function optionalVoice(
  answer: QuoteAnswer,
  message: string,
  preferences: { tone?: string; length?: string } = {}
) {
  if (preferences.tone || preferences.length) return false;
  if (activeModelId() !== VOICE_MODEL.id || !qwenReady()) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>(resolve => {
    timer = setTimeout(() => {
      cancelQwen();
      resolve(null);
    }, 1200);
  });
  try {
    // hardcode-scan: protocol (JSON response schema for phrasing style selection)
    const raw = await Promise.race([
      generate(
        [
          {
            role: 'system',
            content:
              'Choose the most appropriate phrasing style for this message. Return JSON only: {"style":"plain"}, {"style":"gentle"}, or {"style":"curious"}. Do not write facts or advice.'
          },
          { role: 'user', content: message.slice(0, 600) }
        ],
        {
          type: 'object',
          additionalProperties: false,
          properties: { style: { type: 'string', enum: ['plain', 'gentle', 'curious'] } },
          required: ['style']
        }
      ),
      deadline
    ]);
    if (!raw) return false;
    const style = JSON.parse(raw).style;
    if (!['plain', 'gentle', 'curious'].includes(style)) return false;
    cachedStyle = style;
    applyPhrasing(answer, style);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
