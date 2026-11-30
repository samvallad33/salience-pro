<script lang="ts">
 // The first time someone opens Stara they meet their companion, not a setup wizard.
 // Calm velvet glass beside the beating heart: Stara (who asks what to call you and what to hold),
 // optional AI selection on desktop, and where your memories start.
 import {onMount,tick} from 'svelte';
 import {owner,type OwnerStatus,type LocalAi} from './lib/desktop/runtime';
 import {persona,savePersona} from './lib/persona.svelte';
 import {motion} from './lib/motion.svelte';
 import {emit,mind} from './lib/mind/bus';
 import Import from './Import.svelte';
 import Pro from './Pro.svelte';

 let step=$state(0);
 // The first screen's second door: Salience Pro, before anything else.
 let unlocking=$state(false);
 let status=$state<OwnerStatus|null>(null);
 let local=$state<LocalAi|null>(null);
 let name=$state(persona.user??'');
 let remember=$state('');
 let picked=$state('');
 let working=$state(false);
 let error=$state('');
 let bringing=$state(false);
 // Stara is for adults; someone under 18 is shown where to find support instead.
 let under18=$state(false);
 // Optional health & allergy boundary preference, deferred into a secondary disclosure in Step 1.
 let health=$state<boolean|null>(null);
 let consentOpen=$state(false);

 /** Starting confirms the person is 18 or older; kept in Rust, which checks it on every turn. */
 async function adult(next:()=>void){
  await owner.setPrefs({adult:true}).catch(()=>{});
  next();
 }

 let panel:HTMLElement|undefined=$state();
 const total=__WEB__?3:4;
 const still=$derived(motion.reduced);

 const memoriesHeld=$derived(status?.health?.totalMemories??0);
 const answering=$derived(!status?.ai||!status.provider?'':status.provider.kind==='ollama'?`${status.provider.model} on this device`:status.provider.kind==='anthropic'?'Claude':status.provider.model);
 /** A headline arrives word by word, each word landing in light, as Stara's replies do. */
 const words=(text:string,offset=0)=>text.split(' ').map((w,k)=>({w,d:`${0.08+(offset+k)*0.06}s`}));

 async function go(n:number){
  step=n;error='';
  mind.engine?.wake();
  await tick();
  panel?.querySelector<HTMLElement>('[data-first]')?.focus();
 }

 /** Typing here is felt in the heart: a soft beat per key, like the composer in Talk. */
 function feel(ev:Event){
  mind.engine?.setIdle(false);
  const r=(ev.currentTarget as HTMLElement|null)?.getBoundingClientRect();
  if(r)mind.engine?.keystroke(r.top+r.height/2);
 }

 async function useLocal(){
  if(!picked)return;
  working=true;error='';
  try{await owner.setProvider('ollama',undefined,picked);status=await owner.status({force:true});}
  catch(e){error=e instanceof Error?e.message:String(e);}
  finally{working=false;}
 }

 async function begin(chooseOther=false){
  if(working)return;
  working=true;error='';
  try{
   // Persist health preference if selected before Talk mounts or the optional first message runs.
   if(health!==null)await owner.setPrefs({health}).catch(()=>{});
   savePersona({user:name,onboarded:true});
   emit('goto',{tab:'talk'});
   const first=remember.trim();
   if(chooseOther){
    emit('choose',true);
    if(first)emit('compose',first);
   }
   else if(first)emit('firstWords',first);
   else mind.engine?.takeIn();
   bringing=false;
  }catch(e){error=e instanceof Error?e.message:String(e);}
  finally{working=false;}
 }

 onMount(()=>{
  void owner.status().then(s=>{status=s;if(!name&&s.name)name=s.name;}).catch(()=>{});
  void owner.localAi().then(l=>{local=l;picked=l.models[0]??'';}).catch(()=>{});
  void tick().then(()=>panel?.querySelector<HTMLElement>('[data-first]')?.focus());
 });
</script>

{#snippet headline(text:string)}
 {@const lines=text.split('\n')}
 <h1 aria-label={lines.join(' ')}>{#each lines as ln, li (li)}{#if li>0}<br/>{/if}{#if still}{ln}{:else}{#each words(ln,li*6) as x, k (k)}<span class="w" style:--d={x.d} aria-hidden="true">{x.w}</span>{' '}{/each}{/if}{/each}</h1>
{/snippet}

<section class="welcome" bind:this={panel} aria-label="Welcome to Stara">
 <ol class="path" aria-label={`Step ${step+1} of ${total}`}>
  {#each Array(total) as _,k (k)}<li class:on={k===step} class:done={k<step}><i></i></li>{/each}
 </ol>

 {#key `${step}:${unlocking}:${bringing}`}
  <div class="screen">
   {#if step===0&&under18}
    <p class="eyebrow">✦ WELCOME</p>
    {@render headline('Stara is for adults.')}
    <p>Stara is made for people 18 and older, so it can’t be used here.</p>
    <p>If you need someone to talk to, you can reach a person any time, free and confidential: call or text 988 in the US, or find a helpline wherever you are.</p>
    <div class="row">
     <button class="primary" data-first onclick={()=>void owner.helpOpen('world').catch(()=>{})}>Find a helpline near you</button>
     <button class="ghost" onclick={()=>under18=false}>Back</button>
    </div>
   {:else if step===0&&unlocking}
    <Pro compact onDone={()=>{unlocking=false;void go(1);}}/>
   {:else if step===0}
    <p class="eyebrow">✦ RETROACTIVE SALIENCE</p>
    {@render headline('Search waits for you to remember.\nStara wakes up first.')}
    <p class="lede">Notes force you to guess what will matter someday. Search fails because you cannot look up what you forgot.</p>
    <p>Mention a friend’s fear, an allergy, or a quiet boundary once. Months later, when your plans touch it again, Stara brings that moment back right when it matters.</p>
    <ol class="stars" aria-label="What Stara does">
     <li><i></i><b>Zero organizing:</b> No folders, no tags, no predicting the future. Just talk or speak naturally.</li>
     <li><i></i><b>Timely recall:</b> Forgotten boundaries and connections surface gently when plans meet them.</li>
     <li><i></i><b>Private on your device:</b> Deterministic local memory with cryptographic receipts and 1-tap Undo.</li>
    </ol>
    <div class="choices">
     <button class="choice" data-first onclick={()=>void adult(()=>void go(1))}>
      <b>Start Free</b>
      <span>Try Stara in seconds. Nothing to install, no card needed.</span>
     </button>
     <button class="choice pro" onclick={()=>void adult(()=>unlocking=true)}>
      <b>Unlock Salience Pro <em>$20/month</em></b>
      <span>Unlimited remembered moments, full history import, zero limits.</span>
     </button>
    </div>
    <p class="fine">Your memories stay on this device. Stara is for adults (18+): by starting, you confirm you’re 18 or older. <button class="ghost" onclick={()=>under18=true}>I’m under 18</button></p>

   {:else if step===1}
    <p class="eyebrow">✦ MEET STARA</p>
    {@render headline(`Hi, I’m ${persona.companion}.`)}
    <p class="lede">Calm working memory that watches your back.</p>
    <p>Tell me anything in plain words—people you care about, plans, or small moments. When an older detail matters again, I’ll bring it back gently.</p>
    <form onsubmit={(e)=>{e.preventDefault();void go(2);}}>
     <label for="ob-name">What would you like me to call you? <span>Optional</span></label>
     <input id="ob-name" data-first bind:value={name} oninput={feel} maxlength="40" autocomplete="given-name" placeholder="Your name"/>
     <label for="ob-remember">Anything you’d like me to hold for you first? <span>Optional</span></label>
     <textarea id="ob-remember" bind:value={remember} oninput={feel} rows="2" maxlength="1000" placeholder="For example: My daughter Mia is allergic to peanuts, or Alex loves quiet coffee shops."></textarea>

     <details class="consent-details" bind:open={consentOpen}>
      <summary>
       <span>Privacy &amp; health boundary options</span>
       <span class="consent-pill">{health===true?'Remembering health details':health===false?'Skipping health details':'Optional'}</span>
      </summary>
      <div class="consent-body">
       <p class="ask">May {persona.companion} remember health details, allergies, and personal boundaries on this device so she can look out for you later? You can change this anytime in Settings.</p>
       <div class="row compact-row" role="group" aria-label="Health details">
        <button type="button" class="ghost" class:picked={health===true} aria-pressed={health===true} onclick={()=>health=true}>Yes, remember them</button>
        <button type="button" class="ghost" class:picked={health===false} aria-pressed={health===false} onclick={()=>health=false}>No, leave them out</button>
       </div>
      </div>
     </details>

     <div class="row">
      <button class="primary" type="submit">Continue</button>
      <button class="ghost" type="button" onclick={()=>void go(0)}>Back</button>
     </div>
    </form>

   {:else if !__WEB__ && step===2}
    <p class="eyebrow">✦ YOUR AI</p>
    {@render headline(`Choose how ${persona.companion} thinks.`)}
    <p class="lede">Any AI works. Stara’s local memory engine remembers for it the same way.</p>
    {#if status?.ai&&answering}
     <p class="ready"><span class="dot" aria-hidden="true"></span><span>{persona.companion} will talk using <b>{answering}</b>.</span></p>
    {/if}
    {#if local?.running&&local.models.length}
     <div class="opt">
      <b>Free on this device</b>
      <span>Runs privately with Ollama. No key, and nothing leaves your computer.</span>
      <div class="row">
       <label class="sr" for="ob-model">Model on this device</label>
       <select id="ob-model" bind:value={picked}>{#each local.models as m (m)}<option value={m}>{m}</option>{/each}</select>
       <button class="ghost" disabled={working||!picked} onclick={()=>void useLocal()}>{working?'Switching…':'Use this one'}</button>
      </div>
     </div>
    {:else if local?.running}
     <div class="opt">
      <b>Free on this device</b>
      <span>Ollama is running, with no model yet. Download a free one next (about 6.6 GB), then everything you say stays on this device.</span>
      <div class="row"><button class="ghost" onclick={()=>begin(true)}>Set up the free model</button></div>
     </div>
    {:else if local}
     <p class="soft">To run a free AI on this device, open Ollama (free from ollama.com). Or use another AI below.</p>
    {/if}
    {#if error}<p class="err" role="alert">{error}</p>{/if}
    <div class="row">
     <button class="primary" data-first disabled={!status?.ai} onclick={()=>void go(3)}>Continue</button>
     <button class="ghost" onclick={()=>begin(true)}>Use another AI (Claude, OpenAI and more)</button>
    </div>
    {#if !status?.ai}<p class="fine">Choose an AI first, or pick another one to set it up in Talk. Anything you asked {persona.companion} to remember waits there for you.</p>{/if}
    <div class="row"><button class="ghost" onclick={()=>void go(1)}>Back</button></div>

   {:else if bringing}
    <Import compact onDone={()=>begin()}/>
    <div class="row"><button class="ghost" onclick={()=>bringing=false}>Back</button></div>

   {:else}
    <p class="eyebrow">✦ YOUR MEMORY UNIVERSE</p>
    {@render headline(`Where should we start${name.trim()?`, ${name.trim()}`:''}?`)}
    {#if memoriesHeld>0}
     <p class="lede">Your universe already holds {memoriesHeld.toLocaleString()} {memoriesHeld===1?'memory':'memories'}. {persona.companion} can use them from your first message.</p>
    {:else}
     <p class="lede">Your universe begins here. Zero setup, zero folders.</p>
    {/if}
    <div class="choices">
     <button class="choice" data-first onclick={()=>begin()}>
      <b>Start fresh</b>
      <span>Begin from our first conversation. Every memory stays privately on this device.</span>
     </button>
     <button class="choice" onclick={()=>bringing=true}>
      <b>Bring your memories home</b>
      <span>Import what ChatGPT or Claude remembers about you, or bring your notes. Original dates stay intact so past moments connect naturally.</span>
     </button>
    </div>
    <div class="row"><button class="ghost" onclick={()=>void go(__WEB__?1:2)}>Back</button></div>
   {/if}
  </div>
 {/key}
</section>

<style>
 /* Dark velvet glass scrim with feathered left edge — stays legible whether WebGPU orbs are active or not. */
 .welcome{position:fixed;top:0;right:0;bottom:0;width:min(640px,46vw);z-index:20;isolation:isolate;box-sizing:border-box;display:flex;flex-direction:column;justify-content:flex-start;padding:40px 48px 48px 56px;overflow-y:auto;color:#ece8fa;font:15.5px/1.6 ui-sans-serif,system-ui,-apple-system,sans-serif}
 .welcome::before,
 :global(html.gpu) .welcome::before{
  content:'';
  position:fixed;
  top:0;
  right:0;
  bottom:0;
  width:min(640px,46vw);
  z-index:-1;
  pointer-events:none;
  background:linear-gradient(180deg,rgba(7,5,16,0.76),rgba(5,4,12,0.88));
  -webkit-backdrop-filter:blur(20px) saturate(1.15);
  backdrop-filter:blur(20px) saturate(1.15);
  -webkit-mask-image:linear-gradient(90deg,transparent 0px,rgba(0,0,0,0.58) 44px,#000 96px);
  mask-image:linear-gradient(90deg,transparent 0px,rgba(0,0,0,0.58) 44px,#000 96px);
 }

 /* Progress stars on one thread */
 .path{position:relative;margin:0 0 24px 0;display:flex;align-items:center;list-style:none;padding:0}
 .path li{position:relative;width:34px;height:12px;display:grid;place-items:center}
 .path li:first-child{width:12px}
 .path li+li::before{content:'';position:absolute;right:6px;top:50%;width:28px;height:1px;background:#3b2f63;transition:background .5s,box-shadow .5s}
 .path li.done+li::before,.path li.on::before{background:linear-gradient(90deg,#cdb8ff,#e6dbff);box-shadow:0 0 8px #b48cff}
 .path li:first-child.on::before{display:none}
 .path i{position:relative;z-index:1;margin-left:auto;width:6px;height:6px;border-radius:50%;background:#3b2f63;transition:background .4s,box-shadow .4s,transform .4s}
 .path li:first-child i{margin:0}
 .path li.done i{background:#cdb8ff;box-shadow:0 0 8px #b48cff}
 .path li.on i{background:#fff;transform:scale(1.5);box-shadow:0 0 12px #d9c6ff,0 0 26px #8a5cff;animation:star 2.4s ease-in-out infinite}
 @keyframes star{50%{box-shadow:0 0 16px #fff,0 0 36px #b48cff}}

 .screen{display:grid;gap:16px;max-width:540px;animation:rise .5s cubic-bezier(.2,.7,.1,1) both}
 @keyframes rise{from{opacity:0;transform:translateY(10px)}}
 .eyebrow{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#b9a3ff;margin:0}
 h1{font-size:clamp(32px,4vw,50px);line-height:1.06;letter-spacing:-.032em;margin:0;font-weight:650;color:#fff;text-wrap:balance;text-shadow:0 0 36px #8a5cff44}
 .w{display:inline-block;animation:word .7s ease-out both;animation-delay:var(--d)}
 @keyframes word{0%{opacity:0;filter:blur(3px);transform:translateY(4px);text-shadow:0 0 22px #c9b0ff}50%{opacity:1;filter:none;transform:none;text-shadow:0 0 18px #b48cffaa}100%{text-shadow:0 0 36px #8a5cff44}}
 .lede{font-size:19px;color:#e6dcff;margin:0;text-shadow:0 0 16px #8a5cff33}
 p{margin:0;color:#cec7e8}
 .soft{color:#a9a3c8;font-size:15px}
 .fine{font-size:12.5px;color:#9792b2}

 .stars{list-style:none;margin:4px 0 2px;padding:0 0 0 22px;position:relative;display:grid;gap:10px}
 .stars::before{content:'';position:absolute;left:4px;top:7px;bottom:7px;width:1px;background:linear-gradient(#b48cff00,#b48cffaa 15%,#b48cff66 85%,#b48cff00)}
 .stars li{position:relative;font-size:14.5px;color:#e0d9f7}
 .stars i{position:absolute;left:-22px;top:7px;width:9px;height:9px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff 0,#c9b0ff 45%,#3a2470 100%);box-shadow:0 0 10px #b48cff;animation:lit .7s ease-out both}
 .stars li:nth-child(1) i{animation-delay:.35s}.stars li:nth-child(2) i{animation-delay:.5s}.stars li:nth-child(3) i{animation-delay:.65s}
 @keyframes lit{0%{opacity:0;transform:scale(.3)}60%{opacity:1;transform:scale(1.5);box-shadow:0 0 20px #e6dbff}}

 form{display:grid;gap:10px;margin-top:4px}
 label{font-size:14px;color:#e4dff5;margin-top:6px}
 label span{font-size:12px;color:#9590b0;margin-left:6px}
 input,textarea,select{box-sizing:border-box;width:100%;padding:10px 0;background:transparent;border:0;border-bottom:1px solid #524482;border-radius:0;color:#f4f0ff;font:16px ui-sans-serif,system-ui;transition:border-color .2s,box-shadow .2s}
 textarea{resize:vertical;line-height:1.5}
 input:focus,textarea:focus,select:focus{outline:none;border-bottom-color:#d9c6ff;box-shadow:0 1px 0 0 #b48cff66}
 input::placeholder,textarea::placeholder{color:#7d7799}
 select{cursor:pointer}

 /* Deferred optional health & boundary toggle */
 .consent-details{margin-top:6px;border-top:1px solid rgba(180,140,255,0.16);padding-top:6px}
 .consent-details summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;font-size:13.5px;color:#cfc5ec;transition:color .2s}
 .consent-details summary::-webkit-details-marker{display:none}
 .consent-details summary:hover,.consent-details summary:focus-visible{color:#fff}
 .consent-pill{font:500 11px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em;color:#a89ec9;padding:3px 8px;border-radius:999px;background:rgba(180,140,255,0.1)}
 .consent-body{display:grid;gap:6px;padding:2px 0 8px}
 .ask{font-size:13.5px;color:#d6cef0;line-height:1.5}

 .row{display:flex;flex-wrap:wrap;align-items:center;gap:10px 24px;margin-top:8px}
 .compact-row{margin-top:2px}
 .row select{flex:1;min-width:0;width:auto}

 button{cursor:pointer;font:600 14.5px ui-sans-serif,system-ui}
 button:disabled{opacity:.45;cursor:default}
 .primary{all:unset;position:relative;cursor:pointer;display:inline-flex;align-items:center;min-height:44px;padding:0 4px;color:#fff;font:600 15.5px ui-sans-serif,system-ui;letter-spacing:.01em;text-shadow:0 0 18px #b48cffaa;transition:text-shadow .2s}
 .primary::after{content:'';position:absolute;left:0;right:0;bottom:4px;height:2px;border-radius:2px;background:linear-gradient(90deg,#b48cff,#efe4ff 55%,#b48cff00);box-shadow:0 0 12px #b48cff}
 .primary:hover:not(:disabled),.primary:focus-visible{text-shadow:0 0 22px #d9c6ff}
 .primary:disabled{opacity:.45;cursor:default}
 .ghost{all:unset;cursor:pointer;display:inline-flex;align-items:center;min-height:44px;padding:0 4px;color:#cdb8ff;font:500 13.5px ui-sans-serif,system-ui;text-decoration:underline;text-decoration-color:#cdb8ff44;text-underline-offset:3px;transition:color .2s,text-shadow .2s,text-decoration-color .2s}
 .ghost:hover:not(:disabled),.ghost:focus-visible{color:#fff;text-decoration-color:#fff;text-shadow:0 0 12px #b48cffcc}
 .ghost:disabled{opacity:.45;cursor:default}

 .choices{display:grid;gap:16px;margin-top:6px}
 .choice,.opt{all:unset;position:relative;box-sizing:border-box;display:grid;gap:4px;min-height:48px;padding:6px 0 6px 20px}
 .choice{cursor:pointer}
 .choice::before,.opt::before{content:'';position:absolute;left:0;top:6px;bottom:6px;width:2px;border-radius:2px;background:linear-gradient(#b48cff00,#8a7fb0aa,#b48cff00);transition:box-shadow .3s,background .3s}
 .choice:hover::before,.choice:focus-visible::before{background:linear-gradient(#b48cff00,#e6dbff,#b48cff00);box-shadow:0 0 12px #b48cff}
 .choice b,.opt b{font-size:16.5px;color:#fff;display:flex;align-items:center;gap:10px}
 .choice:hover b,.choice:focus-visible b{text-shadow:0 0 14px #b48cffaa}
 .choice span,.opt span{font-size:14px;color:#b4aed0;line-height:1.5}
 .choice.pro::before{background:linear-gradient(#ffd98a00,#ffd98acc,#ffd98a00);box-shadow:0 0 12px #ffc95a88}
 .choice.pro b{color:#fff3d6}
 .choice.pro b em{font-style:normal;font-size:13px;color:#ffd98a;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em}

 .ready{display:flex;align-items:center;gap:10px;color:#d8fff6}
 .ready b{color:#fff}
 .dot{width:7px;height:7px;border-radius:50%;background:#6ff3d6;box-shadow:0 0 10px #6ff3d6}
 .err{color:#ff9b8a}
 .ghost.picked{color:#fff;text-decoration-color:#fff;text-shadow:0 0 12px #b48cffcc}
 .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}

 @media (max-width:900px){
  .welcome,.welcome::before,:global(html.gpu) .welcome::before{
   width:100%;
   -webkit-mask-image:none;
   mask-image:none;
  }
  .welcome{padding:36px 22px 40px}
 }
 @media (prefers-reduced-motion:reduce){.screen,.w,.stars i,.path li.on i{animation:none}}
</style>
