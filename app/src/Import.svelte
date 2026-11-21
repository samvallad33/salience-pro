<script lang="ts">
 // Bring your memories home. Two ways in: Quick Start (paste what another AI
 // remembers) or Deep Import (the original ChatGPT or Claude export, read from
 // its ZIP on this device). The chosen AI proposes memories, the person keeps what
 // is right, and the kept ones are saved oldest first with their original dates.
 import {onMount} from 'svelte';
 import {owner,type OwnerStatus,type Passage,type Draft,type ImportSaved} from './lib/desktop/runtime';
 import {QUICK_START_PROMPT,parseQuickStart,readArchive,passageOf,steps,when,ArchiveError,type Conversation} from './lib/import';
 import {mind,emit} from './lib/mind/bus';
 import {persona} from './lib/persona.svelte';
 import WebImport from './WebImport.svelte';
 let durable=$state(true);

 let {onDone,compact=false}:{onDone?:(saved:ImportSaved|null)=>void;compact?:boolean}=$props();

 type Stage='choose'|'quick'|'deep'|'reading'|'review'|'saving'|'done';
 let stage=$state<Stage>('choose');
 let status=$state<OwnerStatus|null>(null);
 let pasted=$state('');
 let from=$state('ChatGPT');
 let copied=$state(false);
 let archive=$state<Conversation[]|null>(null);
 let archiveName=$state('');
 let howMany=$state(50);
 let consent=$state(false);
 let removed=$state(0);
 let done=$state(0);
 let total=$state(0);
 let drafts=$state<(Draft&{keep:boolean})[]>([]);
 let saved=$state<ImportSaved|null>(null);
 let error=$state('');
 let cancelled=false;

 const today=()=>new Date().toISOString().slice(0,10);
 const local=$derived(status?.provider?.kind==='ollama');
 const reader=$derived(!status?.provider?'':status.provider.kind==='ollama'?`${status.provider.model} on this device`:status.provider.kind==='anthropic'?'Claude (Anthropic)':status.provider.url.replace(/^https?:\/\//,'').split('/')[0]);
 const quick=$derived(parseQuickStart(pasted,from));
 const kept=$derived(drafts.filter(d=>d.keep));
 const span=$derived.by(()=>{
  const dates=kept.map(d=>d.date).filter((d):d is string=>!!d).sort();
  return dates.length?{from:dates[0],to:dates[dates.length-1]}:null;
 });
 const ready=$derived(!!status?.ai&&(local||consent));

 onMount(()=>{void owner.status().then(s=>status=s).catch(()=>{});});

 async function copyPrompt(){
  try{await navigator.clipboard.writeText(QUICK_START_PROMPT);copied=true;setTimeout(()=>copied=false,2500);}
  catch{error='Copy did not work here. Select the prompt and copy it.';}
 }
 async function pick(e:Event){
  const file=(e.currentTarget as HTMLInputElement).files?.[0];
  if(!file)return;
  error='';archive=null;archiveName=file.name;
  try{archive=await readArchive(file);howMany=Math.min(50,archive.length);}
  catch(err){error=err instanceof ArchiveError?err.message:'That file could not be read.';}
 }
 // Step one: the chosen AI proposes memories, a few passages at a time. Nothing is saved yet.
 async function propose(passages:Passage[]){
  error='';cancelled=false;drafts=[];done=0;
  const batches=steps(passages);
  total=batches.length;stage='reading';
  for(const batch of batches){
   if(cancelled)break;
   try{
    const found=await owner.importPropose(batch,today());
    drafts=[...drafts,...found.map(d=>({...d,keep:true}))];
   }catch(err){
    error=err instanceof Error?err.message:String(err);
    if(!drafts.length){stage=archive?'deep':'quick';return;}
    break;
   }
   done++;
  }
  stage='review';
 }
 function fromQuick(){removed=quick.removed;void propose(quick.passages);}
 function fromArchive(){
  if(!archive)return;
  let lost=0;
  const passages=archive.slice(0,howMany).map(c=>{const p=passageOf(c);lost+=p.removed;return p.passage;});
  removed=lost;void propose(passages);
 }
 // Step two: save what the person kept, oldest first. Their raises settle in quietly.
 async function save(){
  const chosen=kept.map(({keep:_,...d})=>d).sort((a,b)=>(a.date??'9999').localeCompare(b.date??'9999'));
  if(!chosen.length)return;
  stage='saving';error='';done=0;total=Math.ceil(chosen.length/200);
  const all:ImportSaved={saved:0,kept:0,failed:[],ids:[],oldest:null,newest:null};
  mind.begin();
  try{
   for(let i=0;i<chosen.length;i+=200){
    const part=await owner.importSave(chosen.slice(i,i+200),today());
    mind.own(part.ids);
    all.saved+=part.saved;all.kept+=part.kept;all.failed.push(...part.failed);all.ids.push(...part.ids);
    all.held=(all.held??0)+(part.held??0);
    all.oldest??=part.oldest;all.newest=part.newest??all.newest;
    done++;
   }
   saved=all;stage='done';
   emit('imported',all.saved);
  }catch(err){
   error=err instanceof Error?err.message:String(err);
   saved=all.ids.length?all:null;stage=saved?'done':'review';
  }finally{mind.end();}
 }
</script>

{#if durable}
 <WebImport {onDone} onAiImport={__WEB__?undefined:()=>durable=false}/>
{:else}
<section class="bring" class:compact aria-label="Bring your memories home">
 {#if stage==='choose'}
  <p class="eyebrow">✦ BRING YOUR MEMORIES HOME</p>
  <h2>Your history doesn’t have to start over.</h2>
  <div class="ways">
   <button class="way" data-first onclick={()=>stage='quick'}>
    <b>Quick Start <em>a minute</em></b>
    <span>Ask your current AI what it remembers about you, then paste its answer here.</span>
   </button>
   <button class="way" onclick={()=>stage='deep'}>
    <b>Deep Import <em>your whole history</em></b>
    <span>Drop the export from ChatGPT or Claude straight in, ZIP and all. Original dates are kept.</span>
   </button>
  </div>
  <p class="fine">Your archive is read on this device. You choose what is kept.</p>

 {:else if stage==='quick'}
  <p class="eyebrow">✦ QUICK START</p>
  <h2>Ask your AI what it remembers.</h2>
  <ol class="how">
   <li>Copy this prompt and send it to ChatGPT, Claude or Gemini.
    <div class="prompt"><pre>{QUICK_START_PROMPT}</pre><button class="ghost small" onclick={()=>void copyPrompt()}>{copied?'Copied ✓':'Copy prompt'}</button></div>
   </li>
   <li><label for="qs-from">Which AI answered?</label>
    <select id="qs-from" bind:value={from}><option>ChatGPT</option><option>Claude</option><option>Gemini</option><option>another AI</option></select>
   </li>
   <li><label for="qs-paste">Paste its answer here.</label>
    <textarea id="qs-paste" bind:value={pasted} rows="7" placeholder="2021-06-12 | event | I took Tessa to the planetarium and she loved the blue star map"></textarea>
   </li>
  </ol>
  {#if pasted.trim()}<p class="soft">{quick.passages.length} {quick.passages.length===1?'memory':'memories'} found{quick.removed?`, ${quick.removed} credential${quick.removed===1?'':'s'} removed`:''}.</p>{/if}
  {@render disclose(quick.passages.length)}
  <div class="row">
   <button class="primary" disabled={!quick.passages.length||!ready} onclick={fromQuick}>Read these memories</button>
   <button class="ghost" onclick={()=>{stage='choose';error='';}}>Back</button>
  </div>

 {:else if stage==='deep'}
  <p class="eyebrow">✦ DEEP IMPORT</p>
  <h2>Bring your whole history.</h2>
  <ul class="sources">
   <li><b>ChatGPT</b> Settings → Data controls → Export data. The email can take a while; Quick Start works meanwhile.</li>
   <li><b>Claude</b> Settings → Privacy → Export data. The download link lasts 24 hours.</li>
  </ul>
  <label class="drop">
   <input type="file" accept=".zip,.json,application/zip,application/json" onchange={pick}/>
   <span>{archiveName||'Choose the export ZIP'}</span>
  </label>
  {#if archive}
   <p class="soft">{archive.length.toLocaleString()} conversations from {archive[0].source}{archive.at(-1)?.date?`, ${when(archive.at(-1)?.date)} to ${when(archive[0].date)}`:''}.</p>
   <div class="row">
    <label for="deep-n">Start with the most recent</label>
    <select id="deep-n" bind:value={howMany}>
     {#each [25,50,100,250,archive.length].filter((n,i,a)=>n<=archive!.length&&a.indexOf(n)===i) as n (n)}<option value={n}>{n===archive.length?`all ${n}`:n} conversations</option>{/each}
    </select>
   </div>
   {@render disclose(howMany)}
  {/if}
  <div class="row">
   <button class="primary" disabled={!archive||!ready} onclick={fromArchive}>Find my memories</button>
   <button class="ghost" onclick={()=>{stage='choose';error='';archive=null;archiveName='';}}>Back</button>
  </div>

 {:else if stage==='reading'}
  <p class="eyebrow">✦ READING YOUR HISTORY</p>
  <h2>{persona.companion} is finding what matters.</h2>
  <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax={total} aria-valuenow={done}><i style:width={`${total?done/total*100:0}%`}></i></div>
  <p class="soft">Step {Math.min(done+1,total)} of {total} · {drafts.length} memories found so far</p>
  <div class="row"><button class="ghost" onclick={()=>cancelled=true}>Stop here and review</button></div>

 {:else if stage==='review'}
  <p class="eyebrow">✦ REVIEW</p>
  <h2>Keep what’s true.</h2>
  {#if removed}<p class="soft">{removed} credential{removed===1?' was':'s were'} removed before anything was read.</p>{/if}
  {#if drafts.length}
   <div class="row tight">
    <button class="ghost small" onclick={()=>drafts=drafts.map(d=>({...d,keep:true}))}>Keep all</button>
    <button class="ghost small" onclick={()=>drafts=drafts.map(d=>({...d,keep:false}))}>Clear</button>
    <span class="fine">{kept.length} of {drafts.length} kept</span>
   </div>
   <ul class="drafts">
    {#each drafts as d,i (d.key+i)}
     <li class:off={!d.keep}>
      <label>
       <input type="checkbox" bind:checked={drafts[i].keep}/>
       <span class="what">{d.memory}</span>
      </label>
      <span class="meta"><span class="date">{when(d.date)}</span>{#each d.tags as t (t)}<span class="tag">{t.slice(t.indexOf(':')+1)}</span>{/each}<span class="src">{d.source}</span></span>
     </li>
    {/each}
   </ul>
  {:else}
   <p class="soft">Nothing in there looked like a memory about your life. Try another source, or start fresh.</p>
  {/if}
  <div class="row">
   <button class="primary" disabled={!kept.length} onclick={()=>void save()}>Bring {kept.length} {kept.length===1?'memory':'memories'} home</button>
   <button class="ghost" onclick={()=>{stage='choose';drafts=[];}}>Start over</button>
  </div>

 {:else if stage==='saving'}
  <p class="eyebrow">✦ MOVING IN</p>
  <h2>Bringing your memories home…</h2>
  <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax={total} aria-valuenow={done}><i style:width={`${total?done/total*100:0}%`}></i></div>

 {:else}
  <p class="eyebrow">✦ HOME</p>
  <h2>Your memories have a home again.</h2>
  {#if saved}
   <p class="lede">{saved.saved} {saved.saved===1?'memory':'memories'} brought home{span?`, from ${when(span.from)} to ${when(span.to)}`:''}.{saved.kept?` ${saved.kept} were already here.`:''}</p>
   <p class="soft">When something new makes one of them matter again, it comes back, with a receipt you can open and undo.</p>
   {#if saved.held}<p class="soft gold">✦ {saved.held} more {saved.held===1?'is':'are'} ready to come home with Salience Pro, kept safe on this device until then. <button class="link" onclick={()=>emit('pro',true)}>Unlock Salience Pro</button></p>{/if}
   {#if saved.failed.length}<p class="err">{saved.failed.length} could not be saved: {saved.failed[0].reason}</p>{/if}
  {/if}
  <div class="row">
   <button class="primary" data-first onclick={()=>onDone?.(saved)}>{compact?'Continue':'Done'}</button>
   {#if !compact}<button class="ghost" onclick={()=>{emit('goto',{tab:'came'});onDone?.(saved);}}>Open Your universe</button>{/if}
  </div>
 {/if}
 {#if error}<p class="err" role="alert">{error}</p>{/if}
</section>
{/if}

{#snippet disclose(count:number)}
 {#if status&&!status.ai}
  <p class="soft">Choose the AI that reads your history first (Vestige menu → Choose your AI).</p>
 {:else if local}
  <p class="ok"><span class="dot" aria-hidden="true"></span>{reader} reads them. Nothing leaves this device.</p>
 {:else if reader}
  <label class="consent"><input type="checkbox" bind:checked={consent}/> Send {count===1?'this':`these ${count}`} to {reader} so it can find your memories. Only what you choose is sent, and nothing is saved until you review it.</label>
 {/if}
{/snippet}

<style>
 .bring{display:grid;gap:12px;color:#ece8fa;font:15.5px/1.55 ui-sans-serif,system-ui,-apple-system,sans-serif}
 .eyebrow{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#b9a3ff;margin:0}
 h2{font-size:clamp(26px,3vw,36px);line-height:1.1;letter-spacing:-.03em;margin:0;color:#fff;font-weight:650;text-wrap:balance}
 .compact h2{font-size:clamp(24px,2.6vw,30px)}
 p{margin:0;color:#c9c2e6}
 .lede{font-size:17px;color:#e4dcff}
 .soft{color:#a9a3c8;font-size:14px}
 .soft.gold{color:#ffe7b0}
 .fine{font-size:12.5px;color:#8e8aa8}
 .ok{display:flex;gap:10px;align-items:center;color:#d8fff6;font-size:14px}
 .dot{width:7px;height:7px;border-radius:50%;background:#6ff3d6;box-shadow:0 0 10px #6ff3d6;flex:none}
 .err{color:#ff9b8a;font-size:14px}
 /* The main action is glowing words over a line of light; every other action is a word. */
 button{cursor:pointer;font:600 14.5px ui-sans-serif,system-ui}
 button:disabled{opacity:.45;cursor:default}
 .primary{all:unset;position:relative;justify-self:start;cursor:pointer;padding:8px 2px;color:#fff;font:600 15.5px ui-sans-serif,system-ui;letter-spacing:.01em;text-shadow:0 0 18px var(--glow,#b48cffaa);transition:text-shadow .2s}
 .primary::after{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;border-radius:2px;background:var(--line,linear-gradient(90deg,#b48cff,#efe4ff 55%,#b48cff00));box-shadow:0 0 12px var(--lineglow,#b48cff)}
 .primary:hover:not(:disabled),.primary:focus-visible{text-shadow:0 0 22px var(--glowhi,#d9c6ff)}
 .primary:disabled{opacity:.45;cursor:default}
 .ghost,.link{all:unset;cursor:pointer;padding:4px 0;color:#cdb8ff;font:500 13px ui-sans-serif,system-ui;text-decoration:underline;text-decoration-color:#cdb8ff44;text-underline-offset:3px;transition:color .2s,text-shadow .2s,text-decoration-color .2s}
 .ghost:hover:not(:disabled),.ghost:focus-visible,.link:hover,.link:focus-visible{color:#fff;text-decoration-color:#fff;text-shadow:0 0 12px #b48cffcc}
 .ghost:disabled{opacity:.45;cursor:default}
 /* Inputs are lines to write on. */
 input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea,select{box-sizing:border-box;width:100%;padding:9px 0;background:transparent;border:0;border-bottom:1px solid #4a3d78;border-radius:0;color:#f4f0ff;font:15px ui-sans-serif,system-ui;transition:border-color .2s,box-shadow .2s}
 input:not([type=checkbox]):not([type=radio]):focus,textarea:focus,select:focus{outline:none;border-bottom-color:#d9c6ff;box-shadow:0 1px 0 0 #b48cff66}
 textarea{resize:vertical;line-height:1.5}
 select{cursor:pointer}
 /* A way in is words beside a thread of light; the thread glows under the cursor. */
 .ways{display:grid;gap:16px}
 .way{all:unset;position:relative;box-sizing:border-box;display:grid;gap:4px;padding:4px 0 4px 20px;cursor:pointer}
 .way::before{content:'';position:absolute;left:0;top:6px;bottom:6px;width:2px;border-radius:2px;background:linear-gradient(#b48cff00,#8a7fb0aa,#b48cff00);transition:box-shadow .3s,background .3s}
 .way:hover::before,.way:focus-visible::before{background:linear-gradient(#b48cff00,#e6dbff,#b48cff00);box-shadow:0 0 12px #b48cff}
 .way b{display:flex;gap:10px;align-items:baseline;color:#fff;font-size:16px}
 .way:hover b,.way:focus-visible b{text-shadow:0 0 14px #b48cffaa}
 .way em{font:600 10px ui-monospace,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;font-style:normal;color:#cdb8ff}
 .way span{color:#a9a3c8;font-size:14px}
 .how{margin:0;padding-left:20px;display:grid;gap:12px}
 .how li{color:#e4dff5}
 .prompt{margin-top:8px;border-left:1px solid #6e5aa8;padding-left:12px}
 .prompt pre{margin:0;max-height:120px;overflow:auto;padding:6px 0;white-space:pre-wrap;font:12.5px/1.5 ui-monospace,Menlo,monospace;color:#cfc8ea}
 label{font-size:14px;color:#e4dff5}
 .how select,.how textarea{margin-top:6px}
 .sources{margin:0;padding-left:18px;display:grid;gap:6px;font-size:14px;color:#c9c2e6}
 .sources b{color:#fff;margin-right:6px}
 .drop{position:relative;display:flex;align-items:center;padding:10px 0;cursor:pointer}
 .drop::after{content:'';position:absolute;left:0;right:0;bottom:0;height:1px;background:repeating-linear-gradient(90deg,#8a6fd0 0 6px,transparent 6px 12px)}
 .drop input{position:absolute;opacity:0;width:1px;height:1px}
 .drop span{color:#e6dbff;font-weight:600;transition:color .2s,text-shadow .2s}
 .drop:hover span,.drop:focus-within span{color:#fff;text-shadow:0 0 14px #b48cffcc}
 .consent{display:flex;gap:10px;align-items:flex-start;font-size:13.5px;color:#d9d0f5}
 .consent input{margin-top:3px}
 .row{display:flex;flex-wrap:wrap;align-items:baseline;gap:10px 22px;margin-top:4px}
 .row.tight{margin:0;gap:6px 16px}
 .row select{width:auto;min-width:0}
 .bar{height:2px;border-radius:2px;background:#2a2346;overflow:hidden}
 .bar i{display:block;height:100%;background:linear-gradient(90deg,#8a5cff,#ffd58a);box-shadow:0 0 10px #ffd58a;transition:width .4s}
 /* Drafts to review: each on its own thread of light. */
 .drafts{list-style:none;margin:0;padding:0;display:grid;gap:12px;max-height:min(46vh,420px);overflow:auto}
 .drafts li{position:relative;display:grid;gap:6px;padding:2px 0 2px 14px}
 .drafts li::before{content:'';position:absolute;left:0;top:4px;bottom:4px;width:1px;background:linear-gradient(#b48cff00,#b48cffaa,#b48cff00)}
 .drafts li.off{opacity:.45}
 .drafts label{display:flex;gap:10px;align-items:flex-start;cursor:pointer}
 .drafts input{margin-top:4px}
 .what{color:#f1ecff;font-size:14.5px}
 .meta{display:flex;flex-wrap:wrap;gap:6px;padding-left:24px;font-size:11.5px}
 .meta span+span::before{content:'·';margin-right:6px;color:#4a4268}
 .date{color:#cdb8ff}
 .tag{color:#ffd58a}
 .src{color:#8e8aa8}
</style>
