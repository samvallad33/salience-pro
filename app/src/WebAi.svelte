<script lang="ts">
 import {onMount} from 'svelte';
 import {owner,type OwnerStatus} from './lib/desktop/runtime';
 import {persona} from './lib/persona.svelte';
 import {
  isLocalModel,
  selectModel,
  selectInstant,
  getVoiceProvider,
  setVoiceProvider,
  getByokConfig,
  setByokConfig,
  getOllamaConfig,
  setOllamaConfig,
  type VoiceProviderKind,
  type ByokConfig,
  type OllamaConfig
 } from './lib/web/model';
 import type {Progress} from './lib/web/qwen';
 import {BUILTIN_MODELS,DEFAULT_MODEL,MODEL_BYTES,activeModelId,formatModelSize,type LocalModel} from './lib/web/local-model';
 import {listLocalModels,addLocalModel,removeLocalModel} from './lib/web/model-library';
 import {emit,on,mind} from './lib/mind/bus';
 import {phoneRuntime} from './lib/web/device';

 const phone=phoneRuntime();
 let {onReady,disabled=false}:{onReady?:(status:OwnerStatus)=>void;disabled?:boolean}=$props();

 let provider=$state<VoiceProviderKind>(getVoiceProvider());
 let local=$state(isLocalModel()),activeId=$state(activeModelId());
 let models=$state<LocalModel[]>([...BUILTIN_MODELS]);
 const orderedModels=$derived([...models].sort((a,b)=>a.id===DEFAULT_MODEL.id?-1:b.id===DEFAULT_MODEL.id?1:0));
 let downloaded=$state<string[]>([]);
 let working=$state(false),preparing=$state<string|null>(null);
 let removing=$state<string|null>(null);
 let copying=$state<{loaded:number;total:number}|null>(null);
 let progress=$state<Progress>({phase:'idle',loaded:0,total:MODEL_BYTES});
 let error=$state(''),storageNotice=$state('');
 let diagnostic=$state(''),diagnosticNotice=$state('');
 let copyController:AbortController|undefined;
 let cancel:()=>void=()=>{};

 // BYOK State
 let byok=$state<ByokConfig>(getByokConfig());
 let byokNotice=$state('');

 // Ollama State
 let ollama=$state<OllamaConfig>(getOllamaConfig());
 let ollamaNotice=$state('');

 const percent=$derived(progress.total?Math.min(100,Math.round(progress.loaded/progress.total*100)):0);
 const running=$derived(['download','loading','generating'].includes(progress.phase));

 async function refresh(){
  models=await listLocalModels();
  try{downloaded=await(await import('./lib/web/qwen')).downloadedModels();}catch{}
 }

 async function selectCloud(){
  if(working||disabled)return;
  if(mind.busy){error='Wait for current reply first.';return;}
  byokNotice='';ollamaNotice='';
  setVoiceProvider('stara-cloud');
  provider='stara-cloud';
  await choose(false);
 }

 async function activateInstant(){
  if(working||disabled)return;
  if(mind.busy){error='Wait for current reply first.';return;}
  byokNotice='';ollamaNotice='';error='';
  await selectInstant();
  provider=getVoiceProvider();
  const status=await owner.status();emit('aiChanged',status);onReady?.(status);
 }

 function isSafeEndpoint(raw:string,allowHttpLocal:boolean):boolean{
  try{
   const u=new URL(raw);
   if(u.protocol==='https:')return true;
   if(allowHttpLocal&&u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname))return true;
   return false;
  }catch{return false;}
 }

 async function saveByok(){
  if(working||disabled)return;
  if(mind.busy){error='Wait for the current reply first.';return;}
  byokNotice='';ollamaNotice='';
  if(!byok.key.trim()){
   error='Please enter an API key to use BYOK mode.';
   return;
  }
  if(!byok.model.trim()){
   error='Please enter a model ID (for example, meta-llama/llama-3.3-70b-instruct:free).';
   return;
  }
  const ep=byok.endpoint.trim();
  if(!isSafeEndpoint(ep,true)){
   error='Please enter a valid https:// endpoint URL (or http://localhost for local gateways).';
   return;
  }
  error='';
  setByokConfig({...byok,key:byok.key.trim(),endpoint:ep,model:byok.model.trim()});
  setVoiceProvider('byok-api');
  provider='byok-api';
  byokNotice='BYOK provider activated. Your key is stored strictly on your local device.';
  const status=await owner.status();emit('aiChanged',status);onReady?.(status);
 }

 function useFreeOpenRouterPreset(){
  byok.providerPreset='openrouter';
  byok.endpoint='https://openrouter.ai/api/v1/chat/completions';
  byok.model='meta-llama/llama-3.3-70b-instruct:free';
 }

 function applyByokPreset(preset:'openrouter'|'groq'|'openai'|'custom'){
  byok.providerPreset=preset;
  if(preset==='openrouter'){
   byok.endpoint='https://openrouter.ai/api/v1/chat/completions';
   byok.model='meta-llama/llama-3.3-70b-instruct:free';
  }else if(preset==='groq'){
   byok.endpoint='https://api.groq.com/openai/v1/chat/completions';
   byok.model='llama-3.3-70b-versatile';
  }else if(preset==='openai'){
   byok.endpoint='https://api.openai.com/v1/chat/completions';
   byok.model='gpt-4o-mini';
  }
 }

 async function saveOllama(){
  if(working||disabled)return;
  if(mind.busy){error='Wait for the current reply first.';return;}
  byokNotice='';ollamaNotice='';
  const ep=ollama.endpoint.trim();
  if(!isSafeEndpoint(ep,true)){
   error='Enter a valid local endpoint (e.g. http://localhost:11434/v1/chat/completions or http://localhost:1234/v1/chat/completions).';
   return;
  }
  if(!ollama.model.trim()){
   error='Enter the model name installed in Ollama or LM Studio.';
   return;
  }
  error='';
  setOllamaConfig({endpoint:ep,model:ollama.model.trim()});
  setVoiceProvider('local-ollama');
  provider='local-ollama';
  ollamaNotice=`Local daemon activated (${ep}). For browser CORS with Ollama, start Ollama with OLLAMA_ORIGINS=*`;
  const status=await owner.status();emit('aiChanged',status);onReady?.(status);
 }

 async function choose(value:boolean,id?:string,options?:{cpu?:boolean}){
  if(working||disabled)return;
  if(mind.busy){error='Wait for the current reply or cancel it before changing AI.';return;}
  working=true;preparing=id??null;error='';
  try{
   if(value){const runtime=await import('./lib/web/qwen');cancel=runtime.cancelQwen;}
   await selectModel(value,id,options);
   local=value;activeId=activeModelId();
   provider=getVoiceProvider();
   const status=await owner.status();emit('aiChanged',status);onReady?.(status);await refresh();
  }catch(e){error=e instanceof Error?e.message:String(e);}
  finally{working=false;preparing=null;}
 }

 async function addFile(event:Event){
  const input=event.currentTarget as HTMLInputElement,file=input.files?.[0];if(!file)return;
  if(working||disabled||mind.busy){error='Wait for the current reply or model operation first.';input.value='';return;}
  working=true;error='';copying={loaded:0,total:file.size};copyController=new AbortController();
  try{await addLocalModel(file,(loaded,total)=>copying={loaded,total},copyController.signal);await refresh();storageNotice='Model copied to this browser. Select Prepare to check runtime compatibility.';}
  catch(e){error=e instanceof Error?e.message:String(e);}
  finally{working=false;copying=null;copyController=undefined;input.value='';}
 }

 async function remove(model:LocalModel){
  if(working||disabled||mind.busy)return;
  if(local&&activeId===model.id){error='Choose another model or hosted AI before removing these weights.';return;}
  working=true;error='';
  try{if(model.custom)await removeLocalModel(model);else await(await import('./lib/web/qwen')).removeDownloadedModel(model);removing=null;await refresh();}
  catch(e){error=e instanceof Error?e.message:String(e);}
  finally{working=false;}
 }

 async function persist(){
  try{const granted=await navigator.storage?.persist?.();storageNotice=granted?'Persistent storage granted. Keep exported backups as well.':'The browser did not grant persistent storage. Keep exported backups of your memories.';}
  catch{storageNotice='Persistent storage is unavailable here. Keep exported backups of your memories.';}
 }

 async function copyDiagnostic(){
  try{await navigator.clipboard.writeText(diagnostic);diagnosticNotice='Technical report copied. It contains no messages, memories or raw logs.';}
  catch{diagnosticNotice='Copy is unavailable here. The technical report is shown below.';}
 }

 onMount(()=>{
  let alive=true,off:undefined|(()=>void);
  const changed=on('aiChanged',s=>{
   local=s.provider?.kind==='browser';
   activeId=activeModelId();
   provider=getVoiceProvider();
  });
  void import('./lib/web/qwen').then(runtime=>{if(alive){cancel=runtime.cancelQwen;off=runtime.watchQwen(p=>{progress=p;diagnostic=runtime.qwenDiagnostics();});}});
  void refresh();return()=>{alive=false;off?.();changed();};
 });
</script>

<div class="web-ai">
 <div class="intro">
  <b>{persona.companion}’s Voice &amp; Intelligence Engine</b>
  <p>Your causal memories, Strata ledger, and Reflex gates always run locally in your browser. Choose how {persona.companion} synthesizes her final spoken voice.</p>
 </div>

 <!-- MODE 1: STARA EDGE CLOUD (4-GEAR ROUTER) -->
 <section aria-label="Stara Voice Engine" class="model" class:selected={provider==='stara-cloud'}>
  <h4>Stara Voice Engine · Gemma 4 26B {#if provider==='stara-cloud'}<span>Active (Default)</span>{/if}</h4>
  <p>Instant replies powered by Gemma 4 26B on Cloudflare Edge (0 MB download). Real-time natural dialogue with on-device memory and local privacy protection.</p>
  <button disabled={working||disabled} onclick={()=>void selectCloud()}>
   {provider==='stara-cloud'?'Active (Default)':'Switch to Stara Voice'}
  </button>
 </section>

 <!-- MODE 2: BRING YOUR OWN KEY (BYOK) -->
 <section aria-label="Bring Your Own Key" class="model" class:selected={provider==='byok-api'}>
  <h4>Bring Your Own Key (BYOK) · Infinite Power {#if provider==='byok-api'}<span>Active</span>{/if}</h4>
  <p>Plug in your personal key (OpenRouter, Groq, OpenAI, or custom). Keys are stored strictly on your local device.</p>
  
  <div class="byok-presets">
   <button type="button" class="preset-pill" class:active={byok.providerPreset==='openrouter'} onclick={()=>applyByokPreset('openrouter')}>OpenRouter</button>
   <button type="button" class="preset-pill" class:active={byok.providerPreset==='groq'} onclick={()=>applyByokPreset('groq')}>Groq</button>
   <button type="button" class="preset-pill" class:active={byok.providerPreset==='openai'} onclick={()=>applyByokPreset('openai')}>OpenAI</button>
   <button type="button" class="preset-pill" class:active={byok.providerPreset==='custom'} onclick={()=>applyByokPreset('custom')}>Custom</button>
  </div>

  {#if byok.providerPreset==='openrouter'}
  <div class="field-row">
   <button type="button" class="hint-pill" onclick={()=>useFreeOpenRouterPreset()}>
    ✦ Use Free OpenRouter Model (meta-llama/llama-3.3-70b-instruct:free)
   </button>
  </div>
  {/if}

  <div class="inputs-grid">
   <label>
    <span>API Key</span>
    <input type="password" bind:value={byok.key} placeholder={byok.providerPreset==='openrouter'?'sk-or-v1-...':byok.providerPreset==='groq'?'gsk_...':byok.providerPreset==='openai'?'sk-...':'Your API key'} autocomplete="off" />
   </label>
   <label>
    <span>Model ID</span>
    <input type="text" bind:value={byok.model} placeholder="e.g. meta-llama/llama-3.3-70b-instruct:free" />
   </label>
   {#if byok.providerPreset==='custom'}
   <label>
    <span>Endpoint URL</span>
    <input type="text" bind:value={byok.endpoint} placeholder="https://your-endpoint/v1/chat/completions" />
   </label>
   {/if}
  </div>

  <button class="save-btn" disabled={working||disabled} onclick={()=>void saveByok()}>
   {provider==='byok-api'?'Update BYOK Settings':'Activate BYOK Voice'}
  </button>
  {#if byokNotice}<p class="success-note">{byokNotice}</p>{/if}
 </section>

 <!-- MODE 3: LOCAL OLLAMA / LM STUDIO -->
 <section aria-label="Local Ollama" class="model" class:selected={provider==='local-ollama'}>
  <h4>Local Ollama / LM Studio · Desktop Daemon {#if provider==='local-ollama'}<span>Active</span>{/if}</h4>
  <p>Connects directly from your browser to your local Ollama or LM Studio daemon. Runs 100% offline.</p>
  
  <div class="inputs-grid">
   <label>
    <span>Local Endpoint</span>
    <input type="text" bind:value={ollama.endpoint} placeholder="http://localhost:11434/v1/chat/completions" />
   </label>
   <label>
    <span>Model Name</span>
    <input type="text" bind:value={ollama.model} placeholder="e.g. qwen2.5:7b, llama3.2" />
   </label>
  </div>

  <button class="save-btn" disabled={working||disabled} onclick={()=>void saveOllama()}>
   {provider==='local-ollama'?'Update Ollama Settings':'Activate Local Ollama'}
  </button>
  {#if ollamaNotice}<p class="success-note">{ollamaNotice}</p>{/if}
 </section>

 <!-- MODE 4: IN-BROWSER WEBGPU -->
 {#if orderedModels.length>0}
 <div class="intro" style="margin-top:12px">
  <b>In-Browser Models (100% Offline)</b>
  <p>Run full neural weights directly on your device's GPU inside Chrome. Cached locally in browser storage.</p>
 </div>
 {/if}

 {#each orderedModels as model (model.id)}
  <section aria-label={model.label} class="model" class:selected={provider==='browser-webgpu'&&activeId===model.id}>
   <h4>{model.label}{#if provider==='browser-webgpu'&&activeId===model.id}<span>Selected</span>{/if}</h4>
   <p>{formatModelSize(model.bytes)} · {model.source}{#if !model.custom} · {model.license}{/if}</p>
   {#if model.reasoning}<p>Reasoning option · may take longer to reply. Stara saves only a complete, validated final result.</p>{/if}
   <div class="actions">
    <button disabled={working||disabled} onclick={()=>void choose(true,model.id)}>{preparing===model.id?(progress.phase==='loading'?'Opening model…':`Downloading ${percent}%`):provider==='browser-webgpu'&&activeId===model.id&&progress.phase==='ready'&&progress.modelId===model.id?'Ready':model.custom||downloaded.includes(model.url??'')?'Prepare / use':'Download and use'}</button>
    {#if model.custom||downloaded.includes(model.url??'')}
     <span class="cached">Saved on this device</span>
     {#if removing===model.id}<button disabled={working||disabled} onclick={()=>void remove(model)}>Remove weights</button><button onclick={()=>removing=null}>Keep</button>
     {:else}<button class="muted" disabled={working||disabled} onclick={()=>removing=model.id}>Remove download</button>{/if}
    {/if}
   </div>
   {#if progress.modelId===model.id&&(preparing===model.id||running)}
    {#if progress.phase==='download'}<progress value={progress.loaded} max={progress.total} aria-label={`${model.label} download`}></progress>
    {:else}<progress aria-label="Model is working"></progress>{/if}
    <p role="status">{progress.detail}</p><button class="muted" onclick={()=>cancel()}>Cancel model operation</button>
   {:else if progress.modelId===model.id&&progress.phase==='ready'&&progress.detail}<p>{progress.detail}</p>{/if}
   {#if phone&&model.bytes>750e6&&progress.modelId===model.id&&progress.phase==='error'}<button disabled={working||disabled} onclick={()=>void choose(true,model.id,{cpu:true})}>Try CPU anyway (may be slow)</button>{/if}
  </section>
 {/each}

 <section aria-label="Your GGUF model" class="model">
  <h4>Bring your own GGUF file</h4>
  <p>Compatible GGUF v2/v3 files under 2 GB. Stored strictly in browser cache.</p>
  <label class="file-label file-pill">+ Add local GGUF <input class="sr-file" type="file" accept=".gguf" disabled={working||disabled} onchange={event=>void addFile(event)}/></label>
  {#if copying}<progress value={copying.loaded} max={copying.total} aria-label="Copying your model"></progress><p role="status">Copying {Math.round(copying.loaded/Math.max(copying.total,1)*100)}%</p><button onclick={()=>copyController?.abort()}>Cancel copy</button>{/if}
 </section>

 <section aria-label="Instant Rust Memory Mode" class="model" class:selected={provider==='quote'}>
  <h4>Instant Local · Deterministic Rust Memory {#if provider==='quote'}<span>Active</span>{/if}</h4>
  <p>Zero-download, zero-network WebAssembly memory reflection. Saves and recalls memories instantly offline with zero external LLM calls.</p>
  <button disabled={working||disabled} onclick={()=>void activateInstant()}>
   {provider==='quote'?'Active':'Switch to Instant Rust Memory'}
  </button>
 </section>

 {#if typeof navigator!=='undefined'&&typeof navigator.storage?.persist==='function'}<button class="muted" onclick={()=>void persist()}>Request persistent browser storage</button>{/if}
 <p class="storage">Removing model weights leaves your memories and chats intact. Browser storage can still be cleared; keep exported backups.</p>
 {#if storageNotice}<p role="status">{storageNotice}</p>{/if}
 {#if error}<p role="alert" class="error">{error}</p>{/if}
 {#if progress.phase==='error'&&diagnostic}<details><summary>Model startup details</summary><p>This technical report stays in this tab. It contains no messages, memories, model filenames or raw logs.</p><button onclick={()=>void copyDiagnostic()}>Copy technical report</button>{#if diagnosticNotice}<p role="status">{diagnosticNotice}</p>{/if}<pre>{diagnostic}</pre></details>{/if}
</div>

<style>
 .web-ai{display:grid;gap:18px;min-width:0}
 .file-pill{position:relative;display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;border:1px solid rgba(180,140,255,.35);background:rgba(138,92,255,.12);color:#e8deff;font-size:12.5px;cursor:pointer;transition:border-color .18s,background .18s}
 .file-pill:hover{border-color:rgba(210,185,255,.65);background:rgba(138,92,255,.22);color:#fff}
 .sr-file{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
 .model{border-top:1px solid #b48cff33;padding-top:14px;min-width:0}
 .model.selected{border-top-color:#c8a1ff}
 h4{margin:0;color:#ece4ff;font-size:14px}
 h4 span{display:inline-block;margin-left:10px;color:#bdf1d8;font-size:11px}
 b{color:#ece4ff}
 p{font-size:13px;color:#bcb0ce;line-height:1.5;margin:6px 0;overflow-wrap:anywhere}
 .actions{display:flex;align-items:center;flex-wrap:wrap;gap:4px 14px}
 button,.file-label{all:unset;cursor:pointer;color:#dfccff;font:600 13px system-ui;padding:9px 0;text-decoration:underline;text-underline-offset:4px}
 button:disabled{opacity:.5;cursor:default}
 .muted{color:#b1a4c7}
 .error{color:#ffb3a6}
 .cached{color:#a8ddc3;font-size:11px}
 progress{display:block;accent-color:#b48cff;width:100%;height:5px;margin-top:10px}
 input{display:block;max-width:100%;margin-top:6px;color:#c5b5df;font-size:14px;background:#181126;border:1px solid #4a386b;padding:6px 10px;border-radius:6px;width:100%;box-sizing:border-box}
 .storage{font-size:11.5px}
 details{color:#bcb0ce;font-size:12px}
 summary{cursor:pointer}
 pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px;line-height:1.5;max-height:260px;overflow:auto}
 .byok-presets{display:flex;gap:8px;margin:8px 0;flex-wrap:wrap}
 .preset-pill{padding:4px 10px;background:#2d1f47;border:1px solid transparent;border-radius:12px;font-size:11px;text-decoration:none}
 .preset-pill.active{background:#4b3078;border-color:#c8a1ff;color:#fff}
 .hint-pill{display:inline-block;margin:6px 0;padding:6px 10px;background:linear-gradient(90deg,#3b2759,#211538);border:1px solid #7a54b3;border-radius:8px;color:#f3e8ff;font-size:11px;text-decoration:none}
 .inputs-grid{display:grid;gap:8px;margin:10px 0}
 .inputs-grid label span{font-size:11px;color:#a395be;text-transform:uppercase;letter-spacing:.05em}
 .save-btn{display:inline-block;margin-top:4px;padding:6px 14px;background:#6f44b5;color:#fff;border-radius:6px;text-decoration:none}
 .success-note{color:#a8ddc3;font-size:11.5px}
</style>
