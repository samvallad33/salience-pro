<script lang="ts">
 // Choose the AI Stara thinks with: a free model on this device (Ollama), Claude with the person's own
 // key, or any OpenAI-compatible service (OpenRouter, OpenAI, LM Studio…). Each key is kept in the
 // Keychain for exactly one service and address, and only ever sent there. After a switch, the AI is
 // asked for one word, so the person sees at once that the address, model and key work.
 import {onMount} from 'svelte';
 import WebAi from './WebAi.svelte';
 import {owner,type OwnerStatus,type LocalAi,type ModelPull,type AiTest,type Coded} from './lib/desktop/runtime';
 import {on} from './lib/mind/bus';

 let {onReady,done=false}:{onReady?:(s:OwnerStatus)=>void;done?:boolean}=$props();

 const FREE_MODEL='qwen2.5:1.5b';
 const DOWNLOADS=[{id:FREE_MODEL,label:'Qwen 2.5 1.5B'},{id:'deepseek-r1:1.5b',label:'DeepSeek R1 1.5B'}];
 let downloadModel=$state(FREE_MODEL);
 let status=$state<OwnerStatus|null>(null);
 let local=$state<LocalAi|null>(null);
 let pulling=$state<ModelPull|null>(null);
 let picked=$state('');
 let key=$state('');
 let error=$state('');
 let working=$state(false);
 let tested=$state<AiTest|null>(null);
 // Another service: one of the presets fills the address and says what its key looks like.
 type Preset={id:string;name:string;url:string;model:string;key:string;where:string};
 const PRESETS:Preset[]=[
  {id:'openrouter',name:'OpenRouter',url:'https://openrouter.ai/api',model:'e.g. openai/gpt-5-mini or anthropic/claude-sonnet-4.5',key:'sk-or-v1-…',where:'Make a key at openrouter.ai/keys. One key reaches hundreds of models.'},
  {id:'openai',name:'OpenAI',url:'https://api.openai.com',model:'e.g. gpt-5-mini',key:'sk-proj-…',where:'Make a key at platform.openai.com/api-keys.'},
  {id:'lmstudio',name:'LM Studio',url:'http://localhost:1234',model:'the model loaded in LM Studio',key:'no key needed',where:'Start the local server in LM Studio. Nothing leaves this device.'},
  {id:'other',name:'Another',url:'',model:'model name',key:'key for this service (if it needs one)',where:'Any service that speaks the OpenAI chat API works.'},
 ];
 let preset=$state<Preset|null>(null);
 let otherUrl=$state('');
 let otherModel=$state('');
 let otherKey=$state('');

 const best=$derived(local?.models.includes(FREE_MODEL)?FREE_MODEL:local?.models[0]??'');
 const pct=$derived(pulling&&pulling.total?Math.round(pulling.completed/pulling.total*100):0);
 const said=(e:unknown)=>e instanceof Error?e.message:String(e);
 const answering=$derived(!status?.provider?'':status.provider.kind==='ollama'?`${status.provider.model} on this device`:status.provider.kind==='anthropic'?'Claude':`${status.provider.model} · ${host(status.provider.url)}`);
 function host(url:string){try{return new URL(url).host;}catch{return url;}}

 async function refresh(){status=await owner.status().catch(()=>status);}
 async function checkLocal(){local=await owner.localAi().catch(()=>null);if(!picked&&best)picked=best;}
 /** The switch took: ask the AI for one word, then hand the fresh status back. */
 async function settle(){
  await refresh();
  tested=null;
  try{tested=await owner.aiTest();}catch(e){error=`The AI didn't answer: ${(e as Coded).message}`;return;}
  // Keep web preparation/test results visible until Done is pressed. Closing
  // this panel automatically makes a successful model load look like a crash.
  if(status&&(!__WEB__||!done))onReady?.(status);
 }
 async function run(job:()=>Promise<unknown>){
  if(working)return;
  working=true;error='';tested=null;
  try{await job();await settle();}catch(e){error=said(e);}finally{working=false;}
 }
 const useModel=(model:string)=>run(()=>owner.setProvider('ollama',undefined,model));
 const saveClaude=()=>run(async()=>{await owner.setKey(key.trim(),'anthropic');key='';await owner.setProvider('anthropic');});
 const useOther=()=>run(async()=>{
  const url=otherUrl.trim();
  // A key typed here belongs to this address only; the Claude key is never sent to it.
  if(otherKey.trim())await owner.setKey(otherKey.trim(),'open_ai',url);
  otherKey='';
  await owner.setProvider('open_ai',url,otherModel.trim());
 });
 const test=()=>run(async()=>{});
 function webPrepared(next:OwnerStatus){status=next;tested=null;if(!done)onReady?.(next);}
 function choose(p:Preset){preset=p;otherUrl=p.url;otherModel='';error='';tested=null;}

 let watching=$state(false);
 async function download(){
  error='';
  if(watching)return;
  try{
   const model=downloadModel;
   await owner.pullModel(model);
   watching=true;
   const watch=async()=>{
    pulling=await owner.pullProgress().catch(()=>pulling);
    if(pulling?.error){error=pulling.error;pulling=null;watching=false;return;}
    if(pulling?.done){pulling=null;watching=false;await checkLocal();await useModel(model);return;}
    setTimeout(()=>void watch(),700);
   };
   void watch();
  }catch(e){error=said(e);}
 }

 onMount(()=>{void refresh();void checkLocal();return on('aiChanged',s=>{status=s;tested=null;});});
</script>

<div class="chooser">
 {#if status?.ai&&answering}
  <p class="now"><span class="dot" aria-hidden="true"></span><span>Answering now: <b>{answering}</b></span>
   <button class="textlink" disabled={working} onclick={()=>void test()}>{working?'Asking…':'Test it'}</button></p>
 {/if}
 {#if tested}<p class="ok" role="status">✓ Connected. {tested.model} answered “{tested.reply}” in {(tested.ms/1000).toFixed(1)} s.</p>{/if}
 {#if error}<p class="err" role="alert">{error}</p>{/if}

 {#if __WEB__}
 <WebAi onReady={webPrepared} disabled={working}/>
 {:else}
 <div class="opt">
  <b>Free on this device</b>
  <span>Runs privately with Ollama. No key, and nothing leaves your computer.</span>
  {#if local?.running&&local.models.length}
   <span class="pickrow">
    <select bind:value={picked} aria-label="Model on this device">{#each local.models as m (m)}<option value={m}>{m}</option>{/each}</select>
    <button class="textlink" disabled={working||!picked} onclick={()=>void useModel(picked)}>Use it</button>
   </span>
  {/if}
  {#if pulling}
   <span class="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style:width={`${pct}%`}></i></span>
   <span>{pulling.status} · {pct}%</span>
  {:else if local?.running}
   <span class="pickrow"><select aria-label="Model to download" bind:value={downloadModel}>{#each DOWNLOADS as model}<option value={model.id}>{model.label}</option>{/each}</select><button class="textlink" disabled={working||watching||local.models.includes(downloadModel)} onclick={()=>void download()}>Download selected model</button></span>
   <span>Every model installed in Ollama appears above, including your own GGUF models imported into Ollama.</span>
  {:else if local&&!local.running}
   <span>Open Ollama (free from ollama.com), then <button class="textlink" onclick={()=>void checkLocal()}>check again</button>.</span>
  {/if}
 </div>

 <div class="opt">
  <b>Claude</b>
  <span>Your own Anthropic key. It is only ever sent to api.anthropic.com.</span>
  <form class="keyform" onsubmit={(e)=>{e.preventDefault();void saveClaude();}}>
   <input type="password" bind:value={key} placeholder="sk-ant-…" autocomplete="off" spellcheck="false" aria-label="Anthropic key"/>
   <button class="textlink" type="submit" disabled={working||key.trim().length<20}>Connect</button>
  </form>
 </div>

 <div class="opt">
  <b>Another service</b>
  <span>OpenRouter, OpenAI, LM Studio, or anything that speaks the OpenAI chat API.</span>
  <span class="presets" role="group" aria-label="Service">
   {#each PRESETS as p (p.id)}<button class="preset" class:on={preset?.id===p.id} aria-pressed={preset?.id===p.id} onclick={()=>choose(p)}>{p.name}</button>{/each}
  </span>
  {#if preset}
   <form class="keyform other" onsubmit={(e)=>{e.preventDefault();void useOther();}}>
    <label><span>Address</span><input bind:value={otherUrl} placeholder="https://…" autocomplete="off" spellcheck="false"/></label>
    <label><span>Model</span><input bind:value={otherModel} placeholder={preset.model} autocomplete="off" spellcheck="false"/></label>
    <label class="wide"><span>Key</span><input type="password" bind:value={otherKey} placeholder={preset.key} autocomplete="off" spellcheck="false"/></label>
    <p class="hint wide">{preset.where} A key typed here is kept in your Keychain for this address only. Your Claude key never goes to another service.</p>
    <button class="primary" type="submit" disabled={working||!otherUrl.trim()||!otherModel.trim()}>{working?'Connecting…':`Connect ${preset.id==='other'?'it':preset.name}`}</button>
   </form>
  {/if}
 </div>
 <p class="hint">Keys stay in your device’s Keychain and go only to the AI you chose.</p>
 {/if}
 {#if done&&status?.ai}<p><button class="textlink" onclick={()=>status&&onReady?.(status)}>Done</button></p>{/if}
</div>

<style>
 /* No boxes: each choice sits beside a thread of light; inputs are lines to write on; actions are words. */
 .chooser{display:grid;gap:16px;font-size:13.5px;color:#d9d4ef}
 .now{display:flex;align-items:baseline;gap:10px;margin:0;color:#c9c3e2}
 .now b{color:#fff;font-weight:600}
 .dot{flex:none;width:6px;height:6px;border-radius:50%;background:#5ce0a0;box-shadow:0 0 10px #5ce0a0;align-self:center}
 .ok{margin:0;color:#a8f0d0}
 .err{margin:0;color:#ffb3a6}
 .hint{margin:0;font-size:12px;color:#8f89ad;line-height:1.5}
 .opt{position:relative;display:grid;gap:6px;padding:2px 0 2px 16px}
 .opt::before{content:'';position:absolute;left:0;top:4px;bottom:4px;width:1px;background:linear-gradient(#b48cff00,#b48cff88,#b48cff00)}
 .opt b{color:#efe8ff;font-size:14px}
 .opt>span{color:#9d98b8;font-size:12.5px}
 .pickrow{display:flex;gap:16px;align-items:baseline}
 .presets{display:flex;flex-wrap:wrap;gap:4px 18px;margin-top:2px}
 .preset{all:unset;cursor:pointer;font:600 12.5px ui-sans-serif,system-ui;color:#a9a3c8;padding:2px 0;border-bottom:1px solid transparent;transition:color .2s,border-color .2s,text-shadow .2s}
 .preset:hover,.preset:focus-visible{color:#fff}
 .preset.on{color:#fff;border-bottom-color:#b48cff;text-shadow:0 0 12px #b48cff88}
 .keyform{display:grid;grid-template-columns:1fr auto;align-items:end;gap:14px;margin:4px 0 0}
 .keyform.other{grid-template-columns:1fr;gap:12px}
 .keyform .wide{grid-column:1/-1}
 .keyform label{display:grid;gap:2px;font-size:11px;color:#77729a;letter-spacing:.08em;text-transform:uppercase;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
 input,select{all:unset;box-sizing:border-box;width:100%;padding:7px 0;border-bottom:1px solid #4a3d78;color:#efecfa;font:13px ui-monospace,Menlo,monospace;text-transform:none;letter-spacing:0;transition:border-color .2s}
 select{cursor:pointer;flex:1;min-width:0}
 input:focus,select:focus{border-bottom-color:#d9c6ff}
 input::placeholder{color:#5f5a7a}
 .textlink{all:unset;cursor:pointer;flex:none;font:500 12.5px ui-sans-serif,system-ui;color:#cdb8ff;text-decoration:underline;text-decoration-color:#cdb8ff44;text-underline-offset:3px;transition:color .2s,text-shadow .2s}
 .textlink:hover:not(:disabled),.textlink:focus-visible{color:#fff;text-shadow:0 0 12px #b48cffcc}
 .textlink:disabled{opacity:.4;cursor:default}
 .primary{all:unset;position:relative;justify-self:start;cursor:pointer;padding:6px 1px;color:#fff;font:600 13.5px ui-sans-serif,system-ui;text-shadow:0 0 16px #b48cffaa}
 .primary::after{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;border-radius:2px;background:linear-gradient(90deg,#b48cff,#efe4ff 55%,#b48cff00);box-shadow:0 0 10px #b48cff}
 .primary:hover:not(:disabled),.primary:focus-visible{text-shadow:0 0 22px #d9c6ff}
 .primary:disabled{opacity:.45;cursor:default}
 .bar{display:block;height:2px;border-radius:2px;background:#2a2346;overflow:hidden}
 .bar i{display:block;height:100%;background:linear-gradient(90deg,#8a5cff,#efe4ff);box-shadow:0 0 10px #b48cff;transition:width .5s ease}
</style>
