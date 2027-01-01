<script lang="ts">
 // The first time someone opens Vestige they meet their companion, not a setup wizard.
 // Four light screens on the field's glass beside the beating heart: Vestige (the memory), Stara
 // (the companion, who asks what to call you and what to remember), which AI Stara thinks with,
 // and where your memories start. No account and no key before the first conversation.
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
 // Vestige Companion is for adults; someone under 18 is shown where to find support instead.
 let under18=$state(false);
 // Whether health details may be saved, chosen with the first thing to remember; null until chosen.
 let health=$state<boolean|null>(null);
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
 const words=(text:string,offset=0)=>text.split(' ').map((w,k)=>({w,d:`${0.12+(offset+k)*0.07}s`}));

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
  try{await owner.setProvider('ollama',undefined,picked);status=await owner.status();}
  catch(e){error=e instanceof Error?e.message:String(e);}
  finally{working=false;}
 }
 async function begin(chooseOther=false){
  if(working)return;
  working=true;error='';
  try{
  // Persist consent before Talk mounts or the optional first message runs.
  if(health!==null)await owner.setPrefs({health}).catch(()=>{});
  savePersona({user:name,onboarded:true});
  emit('goto',{tab:'talk'});
  const first=remember.trim();
  if(chooseOther){
   emit('choose',true);
   // Nothing is lost: the words wait in the composer until the AI is chosen.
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

<section class="welcome" bind:this={panel} aria-label="Welcome to Vestige">
 <!-- Four stars on one thread: the way through, lighting as you go. -->
 <ol class="path" aria-label={`Step ${step+1} of ${total}`}>
  {#each Array(total) as _,k (k)}<li class:on={k===step} class:done={k<step}><i></i></li>{/each}
 </ol>

 {#key `${step}:${unlocking}:${bringing}`}
  <div class="screen">
   {#if step===0&&under18}
    <p class="eyebrow">✦ WELCOME</p>
    {@render headline('Vestige Companion is for adults.')}
    <p>It’s made for people 18 and older, so it can’t be used here.</p>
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
    <p>Mention a friend's fear, an allergy, or a quiet boundary once. Months later, the second your plans collide with it, Stara pulls that exact moment back while your fingers are still on the keys.</p>
    <ol class="stars" aria-label="What Stara does">
     <li><i></i><b>Zero organizing:</b> No folders, no tags, no predicting the future. Just talk naturally.</li>
     <li><i></i><b>Live pre-send recall:</b> Forgotten boundaries flare awake on your keystroke before you hit Send.</li>
     <li><i></i><b>Private on your device:</b> Rust WASM memory in your browser with cryptographic receipts and 1-click Undo.</li>
    </ol>
    <div class="choices">
     <button class="choice" data-first onclick={()=>void adult(()=>void go(1))}>
      <b>Start Free</b>
      <span>Try it in 30 seconds. Nothing to install, no card needed.</span>
     </button>
     <button class="choice pro" onclick={()=>void adult(()=>unlocking=true)}>
      <b>Unlock Salience Pro <em>$20/month</em></b>
      <span>Unlimited Retroactive Salience wakes, Floating Guardian Orb & Time Capsules. (Chats, memories & export are always free.)</span>
     </button>
    </div>
    <p class="fine">Your memories stay on this device. Stara is for adults (18+): by starting, you confirm you’re 18 or older. <button class="ghost" onclick={()=>under18=true}>I’m under 18</button></p>

   {:else if step===1}
    <p class="eyebrow">✦ MEET YOUR COMPANION</p>
    {@render headline(`Hi! I’m ${persona.companion}.`)}
    <p class="lede">External working memory that watches your back.</p>
    <p>Tell me anything in plain words: people you care about, boundaries, plans, or random thoughts. When an old detail suddenly changes what’s safe or thoughtful today, I’ll light it up in gold before you make a mistake.</p>
    <form onsubmit={(e)=>{e.preventDefault();void go(2);}}>
     <label for="ob-name">What would you like me to call you?</label>
     <input id="ob-name" data-first bind:value={name} oninput={feel} maxlength="40" autocomplete="given-name" placeholder="Your name (optional)"/>
     <label for="ob-remember">Is there anything you’d like me to hold for you right now? <span>Optional</span></label>
     <textarea id="ob-remember" bind:value={remember} oninput={feel} rows="3" maxlength="1000" placeholder="For example: My daughter Mia panics at animatronic robot animals, or dad can't take penicillin."></textarea>
     <p class="ask">Can I remember health details, allergies, and personal boundaries for you and the people you care about? Kept privately in your local engine on this device, this is how I protect you later.</p>
     <div class="row" role="group" aria-label="Health details">
      <button type="button" class="ghost" class:picked={health===true} aria-pressed={health===true} onclick={()=>health=true}>{health===true?'✓ ':''}Yes, remember them</button>
      <button type="button" class="ghost" class:picked={health===false} aria-pressed={health===false} onclick={()=>health=false}>{health===false?'✓ ':''}No, leave them out</button>
     </div>
     {#if remember.trim()&&health===null}<p class="fine">Tip: If your first memory mentions an allergy, condition, or medicine, choose “Yes, remember them” above so it saves right away.</p>{/if}
     <div class="row">
      <button class="primary" type="button" onclick={()=>void go(2)}>Continue</button>
      <button class="ghost" type="button" onclick={()=>void go(0)}>Back</button>
     </div>
    </form>

   {:else if !__WEB__ && step===2}
    <p class="eyebrow">✦ YOUR AI</p>
    {@render headline(`Choose how ${persona.companion} thinks.`)}
    <p class="lede">Any AI works. Vestige remembers for it the same way.</p>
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
     <p class="lede">Your engine already holds {memoriesHeld.toLocaleString()} {memoriesHeld===1?'memory':'memories'}. {persona.companion} can use them from your first message.</p>
    {:else}
     <p class="lede">Your universe begins here. Zero setup, zero folders.</p>
    {/if}
    <div class="choices">
     <button class="choice" data-first onclick={()=>begin()}>
      <b>Start fresh</b>
      <span>Begin your universe from our first conversation. Every memory is yours, kept privately on this device.</span>
     </button>
     <button class="choice" onclick={()=>bringing=true}>
      <b>Bring your memories home</b>
      <span>Import what ChatGPT or Claude remembers about you, or bring your notes. Original dates are preserved, so past moments wake up retroactively.</span>
     </button>
    </div>
    <div class="row"><button class="ghost" onclick={()=>void go(__WEB__?1:2)}>Back</button></div>
   {/if}
  </div>
 {/key}
</section>

<style>
 /* The welcome sits where Talk will be, on the same glass over the field, feathered at its edge so
    the sky and the heart run straight into it. No boxes: words, threads of light, lines to write on. */
 .welcome{position:fixed;top:0;right:0;bottom:0;width:min(640px,46vw);z-index:20;isolation:isolate;box-sizing:border-box;display:flex;flex-direction:column;justify-content:flex-start;padding:40px 48px 48px 56px;overflow-y:auto;color:#ece8fa;font:15.5px/1.6 ui-sans-serif,system-ui,-apple-system,sans-serif}
 .welcome::before{content:'';position:fixed;top:0;right:0;bottom:0;width:min(640px,46vw);z-index:-1;pointer-events:none;background:linear-gradient(180deg,#07051099,#050409e0);backdrop-filter:blur(18px);-webkit-mask-image:linear-gradient(90deg,transparent,#000 120px);mask-image:linear-gradient(90deg,transparent,#000 120px)}
 :global(html.gpu) .welcome::before{background:linear-gradient(180deg,#05040b1a,#05040b66);backdrop-filter:none}

 /* The path: four stars on one thread, lit as you go. */
 .path{position:relative;top:auto;left:auto;margin:0 0 24px 0;display:flex;align-items:center;list-style:none;padding:0}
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

 .screen{display:grid;gap:16px;max-width:540px;animation:rise .6s cubic-bezier(.2,.7,.1,1) both}
 @keyframes rise{from{opacity:0;transform:translateY(12px)}}
 .eyebrow{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#b9a3ff;margin:0}
 h1{font-size:clamp(34px,4.2vw,54px);line-height:1.04;letter-spacing:-.035em;margin:0;font-weight:650;color:#fff;text-wrap:balance;text-shadow:0 0 40px #8a5cff55}
 /* Each word lands glowing violet and settles to white. */
 .w{display:inline-block;animation:word .8s ease-out both;animation-delay:var(--d)}
 @keyframes word{0%{opacity:0;filter:blur(4px);transform:translateY(4px);text-shadow:0 0 24px #c9b0ff}50%{opacity:1;filter:none;transform:none;text-shadow:0 0 22px #b48cffcc}100%{text-shadow:0 0 40px #8a5cff55}}
 .lede{font-size:20px;color:#e6dcff;margin:0;text-shadow:0 0 18px #8a5cff44}
 p{margin:0;color:#c9c2e6}
 .soft{color:#a9a3c8;font-size:15px}
 .fine{font-size:12.5px;color:#8e8aa8}

 /* Promises: stars on one thread of light. */
 .stars{list-style:none;margin:4px 0 2px;padding:0 0 0 22px;position:relative;display:grid;gap:10px}
 .stars::before{content:'';position:absolute;left:4px;top:7px;bottom:7px;width:1px;background:linear-gradient(#b48cff00,#b48cffaa 15%,#b48cff66 85%,#b48cff00)}
 .stars li{position:relative;font-size:14.5px;color:#ddd5f5}
 .stars i{position:absolute;left:-22px;top:7px;width:9px;height:9px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff 0,#c9b0ff 45%,#3a2470 100%);box-shadow:0 0 10px #b48cff;animation:lit .7s ease-out both}
 .stars li:nth-child(1) i{animation-delay:.5s}.stars li:nth-child(2) i{animation-delay:.7s}.stars li:nth-child(3) i{animation-delay:.9s}
 @keyframes lit{0%{opacity:0;transform:scale(.3)}60%{opacity:1;transform:scale(1.6);box-shadow:0 0 22px #e6dbff}}

 form{display:grid;gap:8px;margin-top:4px}
 label{font-size:14px;color:#e4dff5;margin-top:8px}
 label span{font-size:12px;color:#8e8aa8;margin-left:6px}
 /* Inputs are lines to write on. */
 input,textarea,select{box-sizing:border-box;width:100%;padding:9px 0;background:transparent;border:0;border-bottom:1px solid #4a3d78;border-radius:0;color:#f4f0ff;font:15.5px ui-sans-serif,system-ui;transition:border-color .2s,box-shadow .2s}
 textarea{resize:vertical;line-height:1.5}
 input:focus,textarea:focus,select:focus{outline:none;border-bottom-color:#d9c6ff;box-shadow:0 1px 0 0 #b48cff66}
 input::placeholder,textarea::placeholder{color:#6f6a8a}
 select{cursor:pointer}
 .row{display:flex;flex-wrap:wrap;align-items:baseline;gap:10px 24px;margin-top:8px}
 .row select{flex:1;min-width:0;width:auto}

 /* The main action is glowing words over a line of light; every other action is a word. */
 button{cursor:pointer;font:600 14.5px ui-sans-serif,system-ui}
 button:disabled{opacity:.45;cursor:default}
 .primary{all:unset;position:relative;cursor:pointer;padding:8px 2px;color:#fff;font:600 15.5px ui-sans-serif,system-ui;letter-spacing:.01em;text-shadow:0 0 18px #b48cffaa;transition:text-shadow .2s}
 .primary::after{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;border-radius:2px;background:linear-gradient(90deg,#b48cff,#efe4ff 55%,#b48cff00);box-shadow:0 0 12px #b48cff}
 .primary:hover:not(:disabled),.primary:focus-visible{text-shadow:0 0 22px #d9c6ff}
 .primary:disabled{opacity:.45;cursor:default}
 .ghost{all:unset;cursor:pointer;padding:4px 0;color:#cdb8ff;font:500 13px ui-sans-serif,system-ui;text-decoration:underline;text-decoration-color:#cdb8ff44;text-underline-offset:3px;transition:color .2s,text-shadow .2s,text-decoration-color .2s}
 .ghost:hover:not(:disabled),.ghost:focus-visible{color:#fff;text-decoration-color:#fff;text-shadow:0 0 12px #b48cffcc}
 .ghost:disabled{opacity:.45;cursor:default}

 /* A choice is words beside a thread of light; the thread glows under the cursor. */
 .choices{display:grid;gap:18px;margin-top:6px}
 .choice,.opt{all:unset;position:relative;box-sizing:border-box;display:grid;gap:4px;padding:4px 0 4px 20px}
 .choice{cursor:pointer}
 .choice::before,.opt::before{content:'';position:absolute;left:0;top:6px;bottom:6px;width:2px;border-radius:2px;background:linear-gradient(#b48cff00,#8a7fb0aa,#b48cff00);transition:box-shadow .3s,background .3s}
 .choice:hover::before,.choice:focus-visible::before{background:linear-gradient(#b48cff00,#e6dbff,#b48cff00);box-shadow:0 0 12px #b48cff}
 .choice b,.opt b{font-size:16.5px;color:#fff;display:flex;align-items:center;gap:10px}
 .choice:hover b,.choice:focus-visible b{text-shadow:0 0 14px #b48cffaa}
 .choice span,.opt span{font-size:14px;color:#a9a3c8;line-height:1.5}
 .choice.pro::before{background:linear-gradient(#ffd98a00,#ffd98acc,#ffd98a00);box-shadow:0 0 12px #ffc95a88}
 .choice.pro b{color:#fff3d6}
 .choice.pro b em{font-style:normal;font-size:13px;color:#ffd98a;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em}

 .ready{display:flex;align-items:center;gap:10px;color:#d8fff6}
 .ready b{color:#fff}
 .dot{width:7px;height:7px;border-radius:50%;background:#6ff3d6;box-shadow:0 0 10px #6ff3d6}
 .err{color:#ff9b8a}
 .ask{font-size:14px;color:#e4dff5;margin-top:8px}
 .ghost.picked{color:#fff;text-decoration-color:#fff;text-shadow:0 0 12px #b48cffcc}
 .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
 @media (max-width:900px){.welcome,.welcome::before{width:100%}.welcome{padding:36px 22px 40px}}
 @media (prefers-reduced-motion:reduce){.screen,.w,.stars i,.path li.on i{animation:none}}
</style>
