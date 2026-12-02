import type {TurnEnvelope} from './instant';
import {localModelLabel,saveSelectedModel,BUILTIN_MODELS,VOICE_MODEL,activeModelId} from './local-model';
import {withDeadline} from './deadline';

export const MODEL='Gemma 4 26B · hosted';

export interface ModelRouteConfig {
 model: string;
 maxTokens: number;
 temperature: number;
 enableThinking: boolean;
 gearName: 'Gear1_Micro' | 'Gear2_DailyHype' | 'Gear3_PrecisionMemory' | 'Gear4_DeepEmpathyRsb';
}

export interface ThinkingGateOptions {
 hasMemorySlate?: boolean;
 chatterTurn?: boolean;
 candidateCount?: number;
}

/**
 * Deterministic thinking gate driven strictly by Vestige's recall & salience metadata:
 * OFF for phatic chatter / empty-universe greetings (~1-2s);
 * ON whenever a non-chatter turn has an active Strata memory slate to adjudicate,
 * multi-cluster synthesis (>= 3), contested/superseded facts, or high surprisal (s0 >= 0.82),
 * REGARDLESS of message word/character length (so 2-4 word moments like "I'm tired" or "i wanna quit" get full Gemma 4 deliberation).
 */
export function shouldEnableThinking(
 envelope: TurnEnvelope,
 _promptChars = 0,
 options?: ThinkingGateOptions
): boolean {
 if (options?.chatterTurn === true) return false;
 if (options?.hasMemorySlate === true || (options?.candidateCount ?? 0) > 0) return true;
 const clusterCount = new Set([
  ...(envelope.came_back ?? []).map(c => c.id),
  ...(envelope.reconsolidated_neighbors ?? []).map(n => n.node_id),
 ]).size;
 const hasConflict =
  (envelope.h2sk_context?.superseded_graveyard?.length ?? 0) > 0 ||
  (envelope.rsb_receipts ?? []).some(r => r.trigger === 'BeliefSupersession' || Boolean(r.superseded_fact));
 const heavyQuery = (envelope.initial_surprisal_s0 ?? 0) >= 0.82;
 return clusterCount >= 3 || hasConflict || heavyQuery;
}

export function selectModelAndBudget(
 envelope: TurnEnvelope,
 promptChars = 0,
 options?: ThinkingGateOptions
): ModelRouteConfig {
 const enableThinking = shouldEnableThinking(envelope, promptChars, options);
 const hasActiveMemoryContext = Boolean(
  !options?.chatterTurn &&
   (options?.hasMemorySlate ||
    (options?.candidateCount ?? 0) > 0 ||
    (envelope.came_back?.length ?? 0) > 0 ||
    (envelope.rsb_receipts?.length ?? 0) > 0)
 );

 // GEAR 1: Ultra-fast non-thinking path ONLY for genuine chatter ("hey", "ok sounds good")
 // or empty-universe micro check-ins with zero memories to adjudicate.
 if (
  !hasActiveMemoryContext &&
  (options?.chatterTurn === true ||
   (envelope.engagement_move === 'MicroMirror' && envelope.vocal_register !== 'MaxHype'))
 ) {
  return {
   model: '@cf/google/gemma-4-26b-a4b-it',
   maxTokens: 450,
   temperature: 0.65,
   enableThinking: false,
   gearName: 'Gear1_Micro'
  };
 }

 // GEAR 4: Gemma 4 26B with expanded token budget for deep emotional HoldSpace OR RSB continuity across time
 if (
  envelope.engagement_move === 'HoldSpace' ||
  envelope.engagement_move === 'RsbContinuityCallback' ||
  (envelope.rsb_receipts && envelope.rsb_receipts.length > 0)
 ) {
  return {
   model: '@cf/google/gemma-4-26b-a4b-it',
   maxTokens: envelope.h2sk_context.max_sentences >= 3 ? 650 : 600,
   temperature: 0.62,
   enableThinking,
   gearName: 'Gear4_DeepEmpathyRsb'
  };
 }

 // GEAR 3: Gemma 4 26B for MemoryCallback, active came_back, superseded_graveyard, OR active subtext slate
 if (
  hasActiveMemoryContext ||
  envelope.engagement_move === 'MemoryCallback' ||
  (envelope.came_back && envelope.came_back.length > 0) ||
  (envelope.h2sk_context.superseded_graveyard && envelope.h2sk_context.superseded_graveyard.length > 0)
 ) {
  return {
   model: '@cf/google/gemma-4-26b-a4b-it',
   maxTokens: 650,
   temperature: 0.68,
   enableThinking,
   gearName: 'Gear3_PrecisionMemory'
  };
 }

 // GEAR 2 (Default): Gemma 4 26B for CuriousBridge, WarmEngaged, and MaxHype ("LETS GOOOOO!!!!!")
 return {
  model: '@cf/google/gemma-4-26b-a4b-it',
  maxTokens: 550,
  temperature: envelope.vocal_register === 'MaxHype' ? 0.78 : 0.72,
  enableThinking,
  gearName: 'Gear2_DailyHype'
 };
}

export type VoiceProviderKind = 'stara-cloud' | 'byok-api' | 'local-ollama' | 'browser-webgpu' | 'quote';

export interface ByokConfig {
 providerPreset: 'openrouter' | 'groq' | 'openai' | 'custom';
 endpoint: string;
 key: string;
 model: string;
}

export interface OllamaConfig {
 endpoint: string;
 model: string;
}

export function getVoiceProvider(): VoiceProviderKind {
 try {
  const p = localStorage.getItem('stara.voice.provider');
  if (p === 'byok-api' || p === 'local-ollama' || p === 'browser-webgpu' || p === 'quote' || p === 'stara-cloud') return p;
  const legacy = localStorage.getItem('stara.web.provider');
  if (legacy === 'hosted') return 'stara-cloud';
  if (legacy === 'quote') return 'quote';
  if (legacy === 'qwen') return 'browser-webgpu';
  if (!legacy) return 'quote';
  return 'stara-cloud';
 } catch {
  return 'quote';
 }
}

export function setVoiceProvider(kind: VoiceProviderKind) {
 try {
  localStorage.setItem('stara.voice.provider', kind);
  if (kind === 'browser-webgpu') {
   localStorage.setItem('stara.web.provider', 'qwen');
   selected = true;
   quoteSelected = false;
  } else if (kind === 'quote') {
   localStorage.setItem('stara.web.provider', 'quote');
   selected = true;
   quoteSelected = true;
  } else {
   localStorage.setItem('stara.web.provider', 'hosted');
   selected = false;
   quoteSelected = false;
  }
 } catch {}
}

export function getByokConfig(): ByokConfig {
 try {
  return {
   providerPreset: (localStorage.getItem('stara.voice.byok.preset') as ByokConfig['providerPreset']) ?? 'openrouter',
   endpoint: localStorage.getItem('stara.voice.byok.endpoint') ?? 'https://openrouter.ai/api/v1/chat/completions',
   key: localStorage.getItem('stara.voice.byok.key') ?? '',
   model: localStorage.getItem('stara.voice.byok.model') ?? 'meta-llama/llama-3.3-70b-instruct:free'
  };
 } catch {
  return {
   providerPreset: 'openrouter',
   endpoint: 'https://openrouter.ai/api/v1/chat/completions',
   key: '',
   model: 'meta-llama/llama-3.3-70b-instruct:free'
  };
 }
}

export function setByokConfig(cfg: Partial<ByokConfig>) {
 try {
  if (cfg.providerPreset) localStorage.setItem('stara.voice.byok.preset', cfg.providerPreset);
  if (cfg.endpoint !== undefined) localStorage.setItem('stara.voice.byok.endpoint', cfg.endpoint);
  if (cfg.key !== undefined) localStorage.setItem('stara.voice.byok.key', cfg.key);
  if (cfg.model !== undefined) localStorage.setItem('stara.voice.byok.model', cfg.model);
 } catch {}
}

export function getOllamaConfig(): OllamaConfig {
 try {
  return {
   endpoint: localStorage.getItem('stara.voice.ollama.endpoint') ?? 'http://localhost:11434/v1/chat/completions',
   model: localStorage.getItem('stara.voice.ollama.model') ?? 'qwen2.5:7b'
  };
 } catch {
  return {
   endpoint: 'http://localhost:11434/v1/chat/completions',
   model: 'qwen2.5:7b'
  };
 }
}

export function setOllamaConfig(cfg: Partial<OllamaConfig>) {
 try {
  if (cfg.endpoint !== undefined) localStorage.setItem('stara.voice.ollama.endpoint', cfg.endpoint);
  if (cfg.model !== undefined) localStorage.setItem('stara.voice.ollama.model', cfg.model);
 } catch {}
}

export function localModel(){
 const vp = getVoiceProvider();
 return vp === 'browser-webgpu' || vp === 'quote';
}

export function isQuoteMode(){
 if(quoteSelected!==undefined)return quoteSelected;
 return getVoiceProvider() === 'quote';
}

export function currentModel(){
 const vp = getVoiceProvider();
 if (vp === 'quote') return 'Instant local · Rust memory';
 if (vp === 'browser-webgpu') return localModelLabel() + ' · on this device';
 if (vp === 'byok-api') {
  const cfg = getByokConfig();
  return `${cfg.model || 'BYOK Model'} · ${cfg.providerPreset.toUpperCase()}`;
 }
 if (vp === 'local-ollama') {
  const cfg = getOllamaConfig();
  return `${cfg.model || 'Local Model'} · Ollama`;
 }
 return MODEL;
}

export async function selectModel(local:boolean,id?:string,options?:{cpu?:boolean}){
 if(requests)throw new Error('Wait for the current reply, or cancel it, before changing AI.');
 if(local){
  const model=await(await import('./model-library')).resolveLocalModel(id);
  await (await import('./qwen')).loadQwen(model,options);
  saveSelectedModel(model);
  setVoiceProvider('browser-webgpu');
 } else {
  await (await import('./qwen')).unloadQwen();
  setVoiceProvider('stara-cloud');
 }
 const instant=false;
 selected=local;
 quoteSelected=instant;
}

let selected:boolean|undefined;
let quoteSelected:boolean|undefined;
let requests=0;

export async function selectInstant(){
 if(requests)throw new Error('Wait for the current reply, or cancel it, before changing AI.');
 (await import('./automatic-voice')).setAutomaticVoice(false);
 await (await import('./qwen')).unloadQwen();
 setVoiceProvider('quote');
 selected=true;
 quoteSelected=true;
 (await import('./automatic-voice')).setAutomaticVoice(true,{start:false});
}

export function isLocalModel(){return selected??localModel();}
export const ready=()=>true;
export async function loadModel(){return true;}

export async function chromeBuiltinAiAvailable(): Promise<boolean> {
 try {
  const lm = (globalThis as unknown as {
   LanguageModel?: { availability?: () => Promise<string> };
  }).LanguageModel;
  if (!lm?.availability) return false;
  const status = await lm.availability();
  return status === 'available' || status === 'readily';
 } catch {
  return false;
 }
}

export async function chromeBuiltinGenerate(
 messages: { role: string; content: string }[],
 onChunk?: (text: string) => void
): Promise<string> {
 const lm = (globalThis as unknown as {
  LanguageModel?: {
   create: (opts?: { systemPrompt?: string }) => Promise<{
    promptStreaming?: (text: string) => AsyncIterable<string>;
    prompt: (text: string) => Promise<string>;
    destroy?: () => void;
   }>;
  };
 }).LanguageModel;
 if (!lm?.create) throw new Error('Chrome Built-in LanguageModel API unavailable.');
 const systemMsg = messages.find(m => m.role === 'system')?.content ?? '';
 const userMsg = messages.filter(m => m.role !== 'system').map(m => m.content).join('\n');
 const session = await lm.create(systemMsg ? { systemPrompt: systemMsg } : undefined);
 try {
  if (session.promptStreaming) {
   let full = '';
   for await (const chunk of session.promptStreaming(userMsg)) {
    full = chunk.startsWith(full) ? chunk : full + chunk;
    onChunk?.(full);
   }
   return full;
  }
  return await session.prompt(userMsg);
 } finally {
  session.destroy?.();
 }
}

export type ShieldKind = 'ghost' | 'airgap' | 'byok';

export interface ShieldInfo {
 kind: ShieldKind;
 badge: string;
 label: string;
 description: string;
}

export function getCurrentShieldInfo(): ShieldInfo {
 const vp = getVoiceProvider();
 if (vp === 'browser-webgpu' || vp === 'local-ollama' || vp === 'quote') {
  return {
   kind: 'airgap',
   badge: '🛡️ Air-Gapped Shield',
   label: '100% Offline',
   description: 'Zero bytes leave your machine. Neural weights and memory ledger run locally on your device.'
  };
 }
 if (vp === 'byok-api') {
  return {
   kind: 'byok',
   badge: '⚡ Ghost Shield (BYOK)',
   label: 'Differential Privacy Coat',
   description: 'Personal names & PII scrubbed in Rust WASM (<0.1ms) before transit. Keys stored strictly in local device memory.'
  };
 }
 return {
  kind: 'ghost',
  badge: '⚡ Ghost Shield',
  label: 'Differential Privacy Coat',
  description: 'Personal names & PII scrubbed in Rust WASM (<0.1ms) before edge transit; emotional situation preserved; real names restored on return.'
 };
}

export async function generate(
 messages:{role:string;content:string}[],
 schema?:unknown,
 options?:{stop?:string[];maxTokens?:number;publish?:boolean;temperature?:number;model?:string;enableThinking?:boolean;proToken?:string}
){
 requests++;
 try {
  const vp = getVoiceProvider();

  // 1. In-browser WebGPU
  if (vp === 'browser-webgpu') {
   return await (await import('./qwen')).qwenGenerate(
    messages as {role:'system'|'user'|'assistant';content:string}[],
    schema,
    options
   );
  }

  // 2. Bring Your Own Key (OpenRouter / Groq / OpenAI / Custom)
  if (vp === 'byok-api') {
   const byok = getByokConfig();
   if (!byok.key.trim()) {
    throw new Error('No API key configured. Please enter your API key in Settings.');
   }
   const endpoint = byok.endpoint.trim() || 'https://openrouter.ai/api/v1/chat/completions';
   const modelName = byok.model.trim() || 'meta-llama/llama-3.3-70b-instruct:free';
   const temp = options?.temperature ?? 0.7;
   const maxTokens = options?.maxTokens ?? (schema ? 600 : 350);

   const {response, body} = await withDeadline(async signal => {
    const payload: Record<string, unknown> = {
     model: modelName,
     messages,
     temperature: temp,
     max_tokens: maxTokens,
     ...(schema ? {response_format: {type: 'json_object'}} : {})
    };
    const res = await fetch(endpoint, {
     method: 'POST',
     headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${byok.key.trim()}`
     },
     body: JSON.stringify(payload),
     signal
    });
    const parsed = await res.json().catch(() => ({error: 'Could not parse response from custom provider.'}));
    return {response: res, body: parsed};
   }, 15000, 'Your custom AI provider did not answer in time. Please try again.');

   if (!response.ok) {
    const msg = (body as any)?.error?.message || (body as any)?.error || 'Custom provider returned an error.';
    throw new Error(String(msg));
   }
   const text = (body as any)?.choices?.[0]?.message?.content;
   if (typeof text !== 'string') throw new Error('Custom provider returned an empty reply.');
   return text;
  }

  // 3. Local Ollama / LM Studio (Direct localhost)
  if (vp === 'local-ollama') {
   const ollama = getOllamaConfig();
   const endpoint = ollama.endpoint.trim() || 'http://localhost:11434/v1/chat/completions';
   const modelName = ollama.model.trim() || 'qwen2.5:7b';
   const temp = options?.temperature ?? 0.7;
   const maxTokens = options?.maxTokens ?? (schema ? 600 : 350);

   const {response, body} = await withDeadline(async signal => {
    const payload: Record<string, unknown> = {
     model: modelName,
     messages,
     temperature: temp,
     max_tokens: maxTokens,
     ...(schema ? {response_format: {type: 'json_object'}} : {})
    };
    const res = await fetch(endpoint, {
     method: 'POST',
     headers: {'Content-Type': 'application/json'},
     body: JSON.stringify(payload),
     signal
    });
    const parsed = await res.json().catch(() => ({error: 'Could not connect to local Ollama daemon.'}));
    return {response: res, body: parsed};
   }, 15000, 'Local Ollama did not answer in time. Make sure Ollama or LM Studio is running.');

   if (!response.ok) {
    const msg = (body as any)?.error?.message || (body as any)?.error || 'Local Ollama returned an error.';
    throw new Error(String(msg));
   }
   const text = (body as any)?.choices?.[0]?.message?.content;
   if (typeof text !== 'string') throw new Error('Local Ollama returned an empty reply.');
   return text;
  }

  // 4. Stara Cloud (Default 4-Gear Router on Cloudflare Workers AI)
  const {response, body} = await withDeadline(async signal => {
   const payload: Record<string, unknown> = {
    messages,
    schema,
    temperature: options?.temperature,
    max_tokens: options?.maxTokens,
    model: options?.model,
    thinking: options?.enableThinking === true
   };
   const res = await fetch('/api/generate', {
    method: 'POST',
    credentials: 'omit',
    headers: {
     'Content-Type': 'application/json',
     ...(options?.proToken ? { 'X-Stara-Pro-Token': options.proToken } : {})
    },
    body: JSON.stringify(payload),
    signal
   });
   const parsed = await res.json().catch(() => ({error: 'Stara could not connect. Please try again.'}));
   return {response: res, body: parsed};
  }, 40000, 'Stara could not reach the hosted AI in time. Your memories have not changed. Please try again.');

  if (!response.ok || typeof (body as any).text !== 'string') {
   throw Object.assign(new Error((body as any).error ?? 'Stara could not finish that thought.'), {
    code: response.status === 429 ? 'hosted_quota' : 'hosted_unavailable'
   });
  }
  return (body as any).text;
 } finally {
  requests--;
 }
}

if(typeof location!=='undefined'){
 if(typeof localStorage!=='undefined'&&location.hostname!=='stara.test'&&!new URLSearchParams(location.search).has('model')&&!new URLSearchParams(location.search).has('provider')&&!new URLSearchParams(location.search).has('mode')){
  try{
   if(!localStorage.getItem('stara.web.v62-hosted')&&!localStorage.getItem('stara.voice.provider')){
    localStorage.setItem('stara.web.provider','hosted');
    localStorage.setItem('stara.web.v62-hosted','1');
    selected=false;
    quoteSelected=false;
   }
  }catch{}
 }
 if(new URLSearchParams(location.search).get('mode')==='quotes'||new URLSearchParams(location.search).get('mode')==='instant'){
  saveSelectedModel(VOICE_MODEL);selected=true;quoteSelected=true;
  try{localStorage.setItem('stara.web.provider','quote');localStorage.setItem('stara.voice.provider','quote');}catch{}
 }
 const requested=BUILTIN_MODELS.find(model=>model.id===new URLSearchParams(location.search).get('model'));
 if(requested){
  saveSelectedModel(requested);selected=true;quoteSelected=false;
  try{localStorage.setItem('stara.web.provider','qwen');localStorage.setItem('stara.voice.provider','browser-webgpu');}catch{}
 }
 if(new URLSearchParams(location.search).get('provider')==='local'){
  selected=true;quoteSelected=false;
  try{localStorage.setItem('stara.web.provider','qwen');localStorage.setItem('stara.voice.provider','browser-webgpu');}catch{}
 }
}
