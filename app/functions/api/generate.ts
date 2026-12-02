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

const headers = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
  Vary: 'Origin',
  'X-Robots-Tag': 'noindex, nofollow',
};
const error = (message: string, status: number, code?: string) =>
  Response.json({ error: message, ...(code ? { code } : {}) }, { status, headers });

export function stripThinkingBlocks(raw: string): string {
  let s = raw
    // Gemma 4 native thought channel: <|channel>thought\n ... <channel|>
    .replace(/<\|channel>thought[\s\S]*?<channel\|>\s*/gi, '')
    // Legacy Qwen / DeepSeek reasoning tags: <think> ... </think>
    .replace(/<think>[\s\S]*?<\/think>\s*/gi, '')
    .trim();
  // Defensive recovery if an unclosed thought prefix precedes a JSON payload
  if (/^(?:<\|channel>thought|<think>)/i.test(s)) {
    const jsonIdx = s.indexOf('{');
    if (jsonIdx > 0) s = s.slice(jsonIdx).trim();
  }
  return s
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
}

function tryExtractJsonObject(text: string): string | undefined {
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object') return text;
  } catch (directErr) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      const slice = text.slice(start, end + 1);
      try {
        const parsedSlice = JSON.parse(slice);
        if (parsedSlice && typeof parsedSlice === 'object') return slice;
      } catch (sliceErr) {
        void sliceErr;
        return undefined;
      }
    }
    void directErr;
  }
  return undefined;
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
    const temp =
      typeof body.temperature === 'number' && Number.isFinite(body.temperature)
        ? Math.max(0.05, Math.min(0.9, body.temperature))
        : 0.72;
    const enableThinking = body.thinking === true;
    const baseMaxTokens =
      typeof body.max_tokens === 'number' && Number.isFinite(body.max_tokens)
        ? Math.max(256, Math.min(800, Math.round(body.max_tokens)))
        : 600;
    // Fast non-thinking path for chatter/empty turns; expanded +450 thought-token ceiling when Gemma 4 26B deliberates over Strata memories.
    const maxTokens = enableThinking ? Math.min(1400, baseMaxTokens + 450) : baseMaxTokens;

    const primaryModel = '@cf/google/gemma-4-26b-a4b-it';

    const extractText = (res: any): string | undefined => {
      if (!res) return undefined;
      // Prefer OpenAI-compatible choices[0].message.content first so Workers AI's parsed reasoning_content stays out of the user reply.
      const choiceContent = res.choices?.[0]?.message?.content;
      if (typeof choiceContent === 'string' && choiceContent.trim()) return choiceContent;
      if (typeof res.response === 'string' && res.response.trim()) return res.response;
      if (res.response && typeof res.response === 'object') return JSON.stringify(res.response);
      const reasoningFallback = res.choices?.[0]?.message?.reasoning_content;
      if (typeof reasoningFallback === 'string') {
        const cleanedReasoning = stripThinkingBlocks(reasoningFallback);
        const rescuedJson = tryExtractJsonObject(cleanedReasoning);
        if (rescuedJson) return rescuedJson;
      }
      return undefined;
    };

    const runWithTimeout = (modelId: string, input: Record<string, unknown>, ms: number) =>
      Promise.race([
        env.AI.run(modelId, input),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms)
        ),
      ]);

    let rawText: string | undefined;
    let usedModel = primaryModel;
    let usedMaxTokens = maxTokens;
    let lastError: unknown;

    const hasSchema = Boolean(body.schema && typeof body.schema === 'object');
    const attempts: { useSchema: boolean; useThinking: boolean }[] = hasSchema
      ? enableThinking
        ? [
            { useSchema: true, useThinking: true },
            { useSchema: false, useThinking: true },
            { useSchema: true, useThinking: false },
            { useSchema: false, useThinking: false },
          ]
        : [
            { useSchema: true, useThinking: false },
            { useSchema: false, useThinking: false },
          ]
      : enableThinking
        ? [
            { useSchema: false, useThinking: true },
            { useSchema: false, useThinking: false },
          ]
        : [{ useSchema: false, useThinking: false }];

    for (const attempt of attempts) {
      const elapsed = Date.now() - start;
      // Never stack a second slow thinking attempt after a >9s timeout; fall straight through to fast non-thinking JSON.
      if (attempt.useThinking && !attempt.useSchema && hasSchema && elapsed >= 9000) {
        continue;
      }
      if (elapsed >= 34000) {
        break;
      }
      try {
        const attemptMaxTokens = attempt.useThinking
          ? Math.min(1400, baseMaxTokens + 450)
          : baseMaxTokens;
        const input: Record<string, unknown> = {
          messages: body.messages,
          max_tokens: attemptMaxTokens,
          temperature: temp,
          chat_template_kwargs: { enable_thinking: attempt.useThinking },
          ...(attempt.useThinking ? { reasoning_effort: 'low' } : {}),
          ...(attempt.useSchema
            ? { response_format: { type: 'json_schema', json_schema: body.schema } }
            : {}),
        };
        const timeoutMs = attempt.useThinking ? 26000 : 12000;
        const output = await runWithTimeout(primaryModel, input, timeoutMs);
        const extracted = extractText(output);
        if (extracted !== undefined) {
          const cleaned = stripThinkingBlocks(extracted);
          if (cleaned) {
            if (hasSchema) {
              const validJson = tryExtractJsonObject(cleaned);
              if (!validJson) {
                lastError = new Error('Schema attempt produced non-JSON output');
                continue;
              }
              rawText = validJson;
            } else {
              rawText = cleaned;
            }
            usedModel = primaryModel;
            usedMaxTokens = attemptMaxTokens;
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
        max_tokens: usedMaxTokens,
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
