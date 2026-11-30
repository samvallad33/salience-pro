// Stateless hosted inference only. Zero prompt/reply storage, zero AI Gateway logging,
// zero model training (direct Cloudflare Workers AI zero-data-retention binding), zero cookies.
// Enforces strict same-origin checks and cryptographic ECDSA P-256 Pro lease differentiation.
import { sha256Hex, verifyProLease } from '../../src/lib/web/pro-lease';

interface DB {
  prepare(query: string): { bind(...args: unknown[]): { first<T>(): Promise<T | null> } };
}
interface Env {
  AI: { run(model: string, input: unknown): Promise<{ response?: unknown }> };
  LIMITS: DB;
  AI_FREE_CONFIRMED?: string;
  POLAR_ORGANIZATION_ID?: string;
  POLAR_BENEFIT_ID?: string;
}
type Context = { request: Request; env: Env };

type RsbTier = 'quiet' | 'whisper' | 'remembered';
type RsbTone = 'heads-up' | 'gentle';
interface RsbSignal {
  tier?: RsbTier;
  tone?: RsbTone;
}

const VALID_RSB_TIERS = new Set<RsbTier>(['quiet', 'whisper', 'remembered']);
const VALID_RSB_TONES = new Set<RsbTone>(['heads-up', 'gentle']);

const headers = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
  Vary: 'Origin',
  'X-Robots-Tag': 'noindex, nofollow',
};
const error = (message: string, status: number, code?: string) =>
  Response.json({ error: message, ...(code ? { code } : {}) }, { status, headers });

function unwrapSchemaRoot(schema: unknown): Record<string, any> | null {
  if (!schema || typeof schema !== 'object') return null;
  const obj = schema as Record<string, any>;
  if (obj.schema && typeof obj.schema === 'object') return obj.schema as Record<string, any>;
  if (obj.json_schema && typeof obj.json_schema === 'object') {
    const inner = obj.json_schema as Record<string, any>;
    return (inner.schema && typeof inner.schema === 'object' ? inner.schema : inner) as Record<string, any>;
  }
  return obj;
}

function defaultForSchemaProp(prop: Record<string, any> | undefined): unknown {
  if (!prop || typeof prop !== 'object') return null;
  if (Array.isArray(prop.enum) && prop.enum.length > 0) return prop.enum[0];
  switch (prop.type) {
    case 'array':
      return [];
    case 'string':
      return '';
    case 'boolean':
      return false;
    case 'integer':
    case 'number':
      return 0;
    case 'object':
      return {};
    default:
      return null;
  }
}

/**
 * Compact deterministic JSON repair & schema guard used when Workers AI `json_schema`
 * constrained decoding times out or wraps JSON in fences/truncated tails.
 * Returns canonical serialized JSON if repair succeeds, or `null` if unrecoverable.
 */
function repairAndGuardJson(raw: string, rawSchema: unknown): string | null {
  const schemaRoot = unwrapSchemaRoot(rawSchema);
  let candidate = raw.trim();
  if (!candidate) return null;

  // Strip Markdown ```json ... ``` fences if present.
  const fenceMatch = candidate.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/i);
  if (fenceMatch && fenceMatch[1]?.trim()) {
    candidate = fenceMatch[1].trim();
  }

  const firstBrace = candidate.indexOf('{');
  if (firstBrace === -1) return null;
  const lastBrace = candidate.lastIndexOf('}');
  let slice = lastBrace > firstBrace ? candidate.slice(firstBrace, lastBrace + 1) : candidate.slice(firstBrace);

  const tryParse = (txt: string): Record<string, unknown> | null => {
    try {
      const val = JSON.parse(txt);
      return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };

  let parsed = tryParse(slice);
  if (!parsed) {
    // Deterministic structural repair: strip trailing commas and close unclosed strings/brackets/braces.
    let cleaned = slice.replace(/,\s*([}\]])/g, '$1');
    const stack: ('}' | ']')[] = [];
    let inStr = false;
    let esc = false;
    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (inStr) {
        if (esc) {
          esc = false;
        } else if (ch === '\\') {
          esc = true;
        } else if (ch === '"') {
          inStr = false;
        }
      } else if (ch === '"') {
        inStr = true;
      } else if (ch === '{') {
        stack.push('}');
      } else if (ch === '[') {
        stack.push(']');
      } else if ((ch === '}' || ch === ']') && stack.at(-1) === ch) {
        stack.pop();
      }
    }
    if (inStr) cleaned += '"';
    cleaned = cleaned.replace(/[,:\s]+$/, '');
    while (stack.length > 0) {
      cleaned += stack.pop();
    }
    cleaned = cleaned.replace(/,\s*([}\]])/g, '$1');
    parsed = tryParse(cleaned);
  }

  if (!parsed) return null;

  if (schemaRoot) {
    const props =
      schemaRoot.properties && typeof schemaRoot.properties === 'object'
        ? (schemaRoot.properties as Record<string, Record<string, any>>)
        : {};
    const required = Array.isArray(schemaRoot.required)
      ? (schemaRoot.required.filter((k: unknown) => typeof k === 'string') as string[])
      : [];
    for (const key of required) {
      if (!(key in parsed) || parsed[key] === undefined) {
        parsed[key] = defaultForSchemaProp(props[key]);
      }
    }
    if (schemaRoot.additionalProperties === false && Object.keys(props).length > 0) {
      for (const key of Object.keys(parsed)) {
        if (!(key in props)) delete parsed[key];
      }
    }
  }

  return JSON.stringify(parsed);
}

export async function onRequestPost({ request, env }: Context) {
  if (env.AI_FREE_CONFIRMED !== 'true') {
    return error('Stara’s free AI service is being activated. Please try again shortly.', 503);
  }
  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite && secFetchSite !== 'same-origin') {
    return error('Please open Stara directly to continue.', 403);
  }
  const origin = request.headers.get('origin');
  const expectedOrigin = new URL(request.url).origin;
  if (!origin || origin !== expectedOrigin) {
    return error('Open Stara directly to continue.', 403);
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return error('That message could not be read.', 400);
  }
  if (raw.length > 32000) return error('Please send a shorter message.', 413);

  let body: {
    messages?: { role: string; content: string }[];
    schema?: unknown;
    temperature?: number;
    model?: string;
    max_tokens?: number;
    thinking?: boolean;
    rsb?: RsbSignal;
  };
  try {
    body = JSON.parse(raw);
  } catch {
    return error('That message could not be read.', 400);
  }
  if (
    !body ||
    typeof body !== 'object' ||
    !Array.isArray(body.messages) ||
    !body.messages.length ||
    body.messages.length > 12 ||
    body.messages.some(
      m => !m || !['system', 'user', 'assistant'].includes(m.role) || typeof m.content !== 'string'
    )
  ) {
    return error('That message could not be read.', 400);
  }

  // Strict zero-PII validation on optional `rsb` cadence/tone signal: only closed enum tokens allowed.
  let rsbTier: RsbTier = 'quiet';
  let rsbTone: RsbTone | undefined;
  if (body.rsb !== undefined) {
    if (!body.rsb || typeof body.rsb !== 'object' || Array.isArray(body.rsb)) {
      return error('That message could not be read.', 400);
    }
    const rsbKeys = Object.keys(body.rsb);
    if (rsbKeys.some(k => k !== 'tier' && k !== 'tone')) {
      return error('That message could not be read.', 400);
    }
    if (body.rsb.tier !== undefined) {
      if (!VALID_RSB_TIERS.has(body.rsb.tier)) {
        return error('That message could not be read.', 400);
      }
      rsbTier = body.rsb.tier;
    }
    if (body.rsb.tone !== undefined) {
      if (!VALID_RSB_TONES.has(body.rsb.tone)) {
        return error('That message could not be read.', 400);
      }
      rsbTone = body.rsb.tone;
    }
  }

  // Verify optional cryptographic ECDSA P-256 Pro lease token before checking quotas.
  const proTokenHeader = request.headers.get('X-Stara-Pro-Token');
  const proClaims = proTokenHeader
    ? await verifyProLease(proTokenHeader, {
        expectedOrg: env.POLAR_ORGANIZATION_ID ?? null,
        expectedBen: env.POLAR_BENEFIT_ID ?? null,
      })
    : null;

  const day = new Date().toISOString().slice(0, 10);
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  const ipHash = await sha256Hex(`${day}:${ip}`);

  async function reserve(key: string, limit: number) {
    return env.LIMITS.prepare(
      'INSERT INTO request_limits (key, count) VALUES (?1, 1) ON CONFLICT(key) DO UPDATE SET count = count + 1 WHERE count < ?2 RETURNING count'
    )
      .bind(key, limit)
      .first<{ count: number }>();
  }

  try {
    // Fail closed before inference if quota storage is unavailable.
    if (proClaims) {
      if (!(await reserve(`pro:${day}:${proClaims.sub}`, 2000))) {
        return error(
          'Your Salience Pro hosted AI daily safety allowance is used. Your selected on-device model can still run without a daily chat limit.',
          429,
          'hosted_quota'
        );
      }
      if (!(await reserve(`pro-ip:${day}:${ipHash}`, 2500))) {
        return error(
          'Hosted AI’s daily safety allowance for this connection is used. Your selected on-device model can still run without a daily chat limit.',
          429,
          'hosted_quota'
        );
      }
    } else {
      // Strict Free tier server-side cap (60/day per IP): stops Incognito/storage-clear infinite hosted abuse.
      if (!(await reserve(`free:${day}:${ipHash}`, 60))) {
        return error(
          'Hosted AI’s free allowance for this connection is used. Upgrade to Salience Pro or use your selected on-device model to keep chatting without a daily limit.',
          429,
          'hosted_quota'
        );
      }
    }
    if (!(await reserve(`global:${day}`, 100000))) {
      return error(
        'Hosted AI’s shared free allowance is used. Your selected on-device model can still run without a daily chat limit.',
        429,
        'hosted_quota'
      );
    }

    const start = Date.now();
    // Calibrate default temperature by zero-PII RSB tone/tier:
    // - `0.56` for `heads-up` safety/constraint turns,
    // - `0.64` for `gentle` + `remembered` turns,
    // - `0.72` otherwise.
    const calibratedDefaultTemp =
      rsbTone === 'heads-up'
        ? 0.56
        : rsbTier === 'remembered' && rsbTone === 'gentle'
          ? 0.64
          : 0.72;
    const temp =
      typeof body.temperature === 'number' && Number.isFinite(body.temperature)
        ? Math.max(0.05, Math.min(0.9, body.temperature))
        : calibratedDefaultTemp;
    const enableThinking = body.thinking === true;
    const baseMaxTokens =
      typeof body.max_tokens === 'number' && Number.isFinite(body.max_tokens)
        ? Math.max(256, Math.min(800, Math.round(body.max_tokens)))
        : 600;
    // 90% OFF (fast ~1-3s), 10% ON with strict +200 thought-token ceiling when Vestige's deterministic gate triggers.
    const maxTokens = enableThinking ? Math.min(1000, baseMaxTokens + 200) : baseMaxTokens;

    const primaryModel = '@cf/google/gemma-4-26b-a4b-it';

    const extractText = (res: any): string | undefined => {
      if (!res) return undefined;
      if (typeof res.response === 'string') return res.response;
      if (res.response && typeof res.response === 'object') return JSON.stringify(res.response);
      const choiceContent = res.choices?.[0]?.message?.content;
      if (typeof choiceContent === 'string' && choiceContent.trim()) return choiceContent;
      return undefined;
    };

    const stripThink = (s: string) => s.replace(/<think>[\s\S]*?<\/think>\s*/gi, '').trim();

    const runWithTimeout = (modelId: string, input: Record<string, unknown>, ms: number) =>
      Promise.race([
        env.AI.run(modelId, input),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms)
        ),
      ]);

    let rawText: string | undefined;
    let usedModel = primaryModel;
    let lastError: unknown;

    const hasSchema = Boolean(body.schema && typeof body.schema === 'object');
    const schemaRoot = hasSchema ? unwrapSchemaRoot(body.schema) : null;
    const schemaKeys =
      schemaRoot?.properties && typeof schemaRoot.properties === 'object'
        ? Object.keys(schemaRoot.properties as Record<string, unknown>).slice(0, 12)
        : [];
    const attempts = hasSchema ? [true, false] : [false];

    for (const useSchema of attempts) {
      try {
        // Never combine json_schema constrained decoding with <think> tokens; keep fallback fast too.
        const useThinking = !useSchema && enableThinking && attempts.length === 1;
        const effectiveMessages =
          hasSchema && !useSchema
            ? [
                {
                  role: 'system',
                  content: `Output ONLY a single valid JSON object${
                    schemaKeys.length ? ` with keys (${schemaKeys.join(', ')})` : ''
                  }. Do not include markdown fences or extra commentary.`,
                },
                ...body.messages,
              ]
            : body.messages;
        const effectiveTemp = hasSchema && !useSchema ? Math.min(temp, 0.25) : temp;
        const input: Record<string, unknown> = {
          messages: effectiveMessages,
          max_tokens: maxTokens,
          temperature: effectiveTemp,
          chat_template_kwargs: { enable_thinking: useThinking },
          ...(useSchema ? { response_format: { type: 'json_schema', json_schema: body.schema } } : {}),
        };
        const output = await runWithTimeout(primaryModel, input, 16000);
        const extracted = extractText(output);
        if (extracted !== undefined) {
          const cleaned = stripThink(extracted);
          if (cleaned) {
            if (hasSchema) {
              const repaired = repairAndGuardJson(cleaned, body.schema);
              if (repaired !== null) {
                rawText = repaired;
                usedModel = primaryModel;
                break;
              }
              if (useSchema) {
                // Trigger compact deterministic retry before falling back to raw free text.
                continue;
              }
            }
            rawText = cleaned;
            usedModel = primaryModel;
            break;
          }
        }
      } catch (err) {
        lastError = err;
      }
    }

    if (rawText === undefined) {
      // Never log prompts, replies, or raw upstream error strings that could echo user text.
      const errCode = /timeout/i.test(String(lastError))
        ? 'timeout'
        : (String(lastError).match(/\b[45]\d{2,3}\b/)?.[0] ?? 'upstream_error');
      console.warn('Workers AI inference failed with sanitized code:', errCode);
      return error('Stara could not finish that thought. Please try again.', 502);
    }

    return Response.json(
      {
        text: rawText,
        model: usedModel,
        max_tokens: maxTokens,
        cadence: rsbTier,
        ms: Date.now() - start,
      },
      { headers }
    );
  } catch (cause) {
    // Never log messages, memories or request bodies.
    const code = String(cause).match(/\b5\d{3}\b/)?.[0] ?? 'unknown';
    console.warn('AI infrastructure failure code:', code);
    return error(
      'The free AI service is busy or today’s allowance is used. Your memories have not changed. Please try again later.',
      503
    );
  }
}
