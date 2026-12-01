<script lang="ts">
 // Salience Pro: the price, the checkout in the browser, and the key from the Polar receipt.
 // Polar is asked from Rust; the key is kept in the Keychain only once Polar grants it. Unlocking
 // brings home everything that waited for Pro, and every memory stays the person's either way.
 import {onMount,tick} from 'svelte';
 import {owner,type PlanStatus,type Coded} from './lib/desktop/runtime';
 import {emit} from './lib/mind/bus';

 let {compact=false,onDone}:{compact?:boolean;onDone?:(s:PlanStatus|null)=>void}=$props();
 let plan=$state<PlanStatus|null>(null);
 let loadError=$state('');
 let key=$state('');
 let working=$state(false);
 let checkingOut=$state(false);
 let error=$state('');
 let opened=$state(false);
 let unlocked=$state('');
 let panel:HTMLElement|undefined=$state();
 const today=()=>new Date().toISOString().slice(0,10);
 const waiting=$derived((plan?.held??0)+(plan?.heldImports??0));

 async function loadPlan(){
  loadError='';
  try{plan=await owner.plan();}
  catch(e){loadError=e instanceof Error?e.message:'Could not read your plan status right now.';}
 }

 async function checkout(){
  if(checkingOut)return;
  checkingOut=true;error='';
  try{await owner.proCheckout();opened=true;await tick();panel?.querySelector<HTMLInputElement>('input')?.focus();}
  catch(e){error=(e as Coded).message||'Checkout could not be opened right now.';}
  finally{checkingOut=false;}
 }
 async function activate(){
  if(!key.trim()||working)return;
  working=true;error='';
  try{
   const r=await owner.proActivate(key.trim(),today());
   plan=r.status;key='';
   const home=r.released.saved.length+r.released.imported;
   unlocked=home?`Salience Pro is on. ${home} ${home===1?'memory':'memories'} that waited for you just came home.`:'Salience Pro is on. Your universe can grow without the Free limits.';
   emit('plan',r.status);
   if(r.released.imported)emit('imported',r.released.imported);
  }catch(e){error=(e as Coded).message;}
  finally{working=false;}
 }
 // Polar's customer portal holds the key and the subscription; Help writes to support.
 async function open(which:'portal'|'support'){
  error='';
  try{await owner.proOpen(which);}catch(e){error=(e as Coded).message;}
 }
 async function signOut(){
  working=true;error='';
  try{plan=await owner.proSignOut();unlocked='';emit('plan',plan);}
  catch(e){error=(e as Coded).message;}
  finally{working=false;}
 }

 onMount(()=>{
  void loadPlan();
  void tick().then(()=>panel?.querySelector<HTMLElement>('[data-first]')?.focus());
 });
</script>

<section class="pro" class:compact bind:this={panel} aria-label="Salience Pro">
 <p class="eyebrow">✦ SALIENCE PRO</p>
 {#if !plan && loadError}
  <h2>Could not check your plan.</h2>
  <p class="err" role="alert">{loadError}</p>
  <div class="row">
   <button class="primary" data-first onclick={()=>void loadPlan()}>Try again</button>
   <button class="ghost small" onclick={()=>onDone?.(null)}>Close</button>
  </div>
 {:else if !plan}
  <h2>Checking your plan…</h2>
 {:else if plan.tier==='pro'}
  <h2>Salience Pro is connected.</h2>
  {#if unlocked}<p class="lede" role="status">{unlocked}</p>{/if}
  <p class="soft">Lifelong external working memory is active without limits{plan.displayKey?` (key ${plan.displayKey})`:''}{plan.email?` for ${plan.email}`:''}. Vestige checks it with Polar twice a day; away from the internet, Pro keeps working for a week.</p>
  {#if __WEB__}
   <p class="soft"><b>Unlimited RSB Moments + 2,000 daily hosted turns</b> are active, with optional on-device neural voice (Kokoro-82M / KittenTTS Nano) cached in your browser.</p>
   <div class="row">
    <button class="ghost small" onclick={()=>{onDone?.(plan);emit('settings',true);}}>Open Settings to enable On-Device Neural Voice</button>
   </div>
  {/if}
  <div class="row">
   <button class="primary" data-first onclick={()=>onDone?.(plan)}>{compact?'Continue':'Done'}</button>
   <button class="ghost small" disabled={working} onclick={()=>void signOut()}>Remove the key from this device</button>
  </div>
  <p class="links"><button class="link" onclick={()=>void open('portal')}>Manage subscription</button> · <button class="link" onclick={()=>void open('support')}>Help</button></p>
 {:else}
  <h2>Lifelong External Working Memory</h2>
  <p class="price"><b>$20</b> a month</p>
  <p class="lede">The peace of mind of never walking into a landmine again.</p>
  <ul class="gets">
   <li><b>Uncapped Retroactive Salience:</b> Unlimited moments wake up from your past before you make a mistake.</li>
   <li><b>A permanent safety net:</b> Protect every boundary, allergy, and nuance of the people you love across decades.</li>
   <li><b>Zero organization forever:</b> Never tag, sort, or search again—your past finds you exactly when it matters.</li>
   <li><b>Instant local Rust engine:</b> Sub-millisecond deterministic reflex with verbatim factual retrieval and zero data leaks.</li>
   <li><b>Cryptographic receipts & Undo:</b> Immutable proof and instant one-tap undo for total control.</li>
   {#if waiting}<li class="gold">{waiting} {waiting===1?'moment is':'moments are'} waiting to come home the moment you unlock.</li>{/if}
  </ul>
  <p class="soft">Your saved memories stay private on this device with unlimited local Strata storage. Free gives you 5 Retroactive Salience Ignition moments. Salience Pro unlocks unlimited continuous RSB moments forever.</p>
  <div class="row">
   {#if plan.proAvailable!==false}
    <button class="primary" data-first disabled={checkingOut} onclick={()=>void checkout()}>{checkingOut?'Opening Polar checkout…':'Unlock Salience Pro · $20/month'}</button>
   {:else}
    <p class="soft">New web checkout is opening soon. If you already have a Polar Salience Pro key, paste it below to unlock immediately.</p>
   {/if}
  </div>
  <form class="keyform" onsubmit={(e)=>{e.preventDefault();void activate();}}>
   <label for="pro-key">{opened?'After checkout, copy your Pro key from your purchase page and paste it here:':'Already have a Pro key? Paste it here:'}</label>
   <span class="pair">
    <input id="pro-key" bind:value={key} autocomplete="off" spellcheck="false" maxlength="128" placeholder="Your Salience Pro key"/>
    <button type="submit" disabled={working||key.trim().length<8}>{working?'Checking…':'Unlock'}</button>
   </span>
  </form>
  <p class="links"><button class="link" onclick={()=>void open('portal')}>Where's my key?</button> · <button class="link" onclick={()=>void open('support')}>Help</button></p>
  {#if plan?.tier==='free'}<p class="fine">Free so far: {plan.messagesUsed} of {plan.messagesLimit} messages, {plan.memories} memories saved (unlimited on device), {Math.min(plan.moments,plan.momentsLimit)} of {plan.momentsLimit} RSB moments. Cancel any time; you keep every memory.</p>{/if}
  {#if compact}<div class="row"><button class="ghost small" onclick={()=>onDone?.(plan)}>Start with Free instead</button></div>{/if}
 {/if}
 {#if error}<p class="err" role="alert">{error}</p>{/if}
</section>

<style>
 .pro{display:grid;gap:12px;color:#ece8fa;font:15.5px/1.6 ui-sans-serif,system-ui,-apple-system,sans-serif;--glow:#ffc95aaa;--glowhi:#ffe7b0;--line:linear-gradient(90deg,#ffd98a,#fff3d6 55%,#ffd98a00);--lineglow:#ffc95a}
 .eyebrow{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#ffd98a;margin:0}
 h2{font-size:clamp(28px,3.2vw,40px);line-height:1.08;letter-spacing:-.03em;margin:0;font-weight:650;color:#fff;text-wrap:balance}
 .lede{font-size:17.5px;color:#fff1cf;margin:0}
 p{margin:0;color:#c9c2e6}
 .soft{color:#a9a3c8;font-size:14.5px}
 .fine{font-size:12.5px;color:#8e8aa8}
 .price{font-size:15px;color:#d9d0f5}.price b{font-size:30px;color:#fff;margin-right:4px}
 .gets{margin:0;padding:0;list-style:none;display:grid;gap:8px}
 .gets li{position:relative;padding-left:22px;color:#d9d0f5}
 .gets li::before{content:'✦';position:absolute;left:0;color:#b48cff}
 .gets li.gold{color:#ffe7b0}.gets li.gold::before{color:#ffd98a;text-shadow:0 0 10px #ffc95a}
 .row{display:flex;flex-wrap:wrap;align-items:baseline;gap:10px 22px;margin-top:4px}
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
 input:not([type=checkbox]):not([type=radio]):not([type=file]){box-sizing:border-box;width:100%;padding:9px 0;background:transparent;border:0;border-bottom:1px solid #4a3d78;border-radius:0;color:#f4f0ff;font:15px ui-sans-serif,system-ui;transition:border-color .2s,box-shadow .2s}
 input:not([type=checkbox]):not([type=radio]):focus{outline:none;border-bottom-color:#d9c6ff;box-shadow:0 1px 0 0 #b48cff66}
 .ghost.small{font-size:13px}
 .keyform{display:grid;gap:8px;margin-top:4px}
 .keyform label{font-size:13.5px;color:#d9d4ef}
 .pair{display:grid;grid-template-columns:1fr auto;align-items:end;gap:16px}
 .pair input{font:14px ui-monospace,Menlo,monospace;border-bottom-color:#6e5a3a}
 .pair input:focus{border-bottom-color:#ffd98a;box-shadow:0 1px 0 0 #ffc95a66}
 .pair button{all:unset;cursor:pointer;padding:8px 0;color:#ffd98a;font:600 14px ui-sans-serif,system-ui;text-shadow:0 0 12px #ffc95a88;text-decoration:underline;text-decoration-color:#ffd98a55;text-underline-offset:3px}
 .pair button:hover:not(:disabled){color:#fff3d6}
 .pair button:disabled{opacity:.45;cursor:default}
 .err{color:#ff9b8a}
 .links{font-size:13px;color:#8e8aa8}
 .link{color:#ffd98a;text-decoration-color:#ffd98a55}
 .link:hover,.link:focus-visible{color:#fff1cf;text-shadow:0 0 12px #ffc95acc}
 @media(max-width:767px){.pair input{font-size:16px}}
</style>
