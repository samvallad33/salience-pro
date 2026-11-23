<script lang="ts">
 // #5 Event-Locked "Time Capsule Stars" Studio
 // Seal encrypted AES-GCM-256 notes as dormant sapphire stars orbiting Stara's Heart.
 // Unlocks deterministically on a future date OR when Strata detects an exact causal state trigger.
 import {onMount} from 'svelte';
 import {
  listTimeCapsules,sealTimeCapsule,decryptTimeCapsule,deleteTimeCapsule,evaluateTimeCapsules,
  type SealedCapsule,type DecryptedCapsule,type CapsuleUnlockMode
 } from './lib/web/time-capsules';

 let {onClose,onCapsulesChanged,onDetonate}:{onClose:()=>void;onCapsulesChanged?:(sealed:SealedCapsule[])=>void;onDetonate?:(cap:DecryptedCapsule)=>void}=$props();

 let capsules=$state<SealedCapsule[]>([]);
 let decryptedMap=$state<Record<string,DecryptedCapsule>>({});
 let title=$state('');
 let message=$state('');
 let unlockMode=$state<CapsuleUnlockMode>('trigger');
 let triggerPhrase=$state('');
 let triggerEntity=$state('');
 let unlockDate=$state('');
 let testPhrase=$state('');
 let statusMsg=$state('');
 let error=$state('');
 let busy=$state(false);

 async function refresh(){
  capsules=listTimeCapsules();
  onCapsulesChanged?.(capsules.filter(c=>c.status==='sealed'));
  const dec:Record<string,DecryptedCapsule>={};
  for(const c of capsules){
   if(c.status==='unlocked'){
    try{dec[c.id]=await decryptTimeCapsule(c);}catch{/* skip */}
   }
  }
  decryptedMap=dec;
 }

 async function seal(){
  error='';statusMsg='';busy=true;
  try{
   await sealTimeCapsule({title,message,unlockMode,triggerPhrase,triggerEntity,unlockDate});
   title='';message='';triggerPhrase='';triggerEntity='';
   statusMsg='Sealed with local AES-GCM-256. A dormant sapphire star just entered your sky.';
   await refresh();
  }catch(e){error=e instanceof Error?e.message:String(e);}
  finally{busy=false;}
 }

 async function runSyntheticTrigger(){
  if(!testPhrase.trim())return;
  error='';statusMsg='';
  const hits=await evaluateTimeCapsules({message:testPhrase.trim()});
  await refresh();
  if(hits.length){
   statusMsg=`✦ ${hits.length} sapphire star${hits.length===1?'':'s'} unlocked via deterministic trigger!`;
   testPhrase='';
   onDetonate?.(hits[0]);
  }else{
   statusMsg='No sealed capsule matched that phrase — every sapphire star stayed encrypted.';
  }
 }

 function remove(id:string){
  deleteTimeCapsule(id);
  void refresh();
 }

 onMount(()=>{void refresh();});
</script>

<div class="cap-backdrop" role="dialog" aria-modal="true" aria-label="Time Capsule Stars">
 <section class="cap-stage">
  <header class="head">
   <div>
    <p class="eyebrow">✦ EVENT-LOCKED TIME CAPSULE STARS · AES-GCM-256</p>
    <h2>Seal a star for future-you</h2>
   </div>
   <button class="close" onclick={onClose}>close ✕</button>
  </header>

  <p class="lede">Encrypted locally on this device. It orbits silently as a dormant sapphire star until Strata deterministically detects your exact trigger state—or the calendar date arrives.</p>

  <form class="seal-form" onsubmit={(e)=>{e.preventDefault();void seal();}}>
   <input bind:value={title} maxlength="80" placeholder="Star title (e.g., Read this before you quit)"/>
   <textarea bind:value={message} rows="3" maxlength="2000" placeholder="Write the letter from past-you to future-you…"></textarea>

   <div class="mode-row">
    <button type="button" class:on={unlockMode==='trigger'} onclick={()=>unlockMode='trigger'}>✦ Causal state trigger</button>
    <button type="button" class:on={unlockMode==='date'} onclick={()=>unlockMode='date'}>◷ Calendar date</button>
   </div>

   {#if unlockMode==='trigger'}
    <div class="trigger-grid">
     <input bind:value={triggerPhrase} maxlength="120" placeholder="Trigger words (e.g., terrified launch)"/>
     <input bind:value={triggerEntity} maxlength="60" placeholder="Optional person/topic (e.g., person:Elena)"/>
    </div>
   {:else}
    <input type="date" bind:value={unlockDate}/>
   {/if}

   <div class="actions">
    <button type="submit" class="primary" disabled={busy}>{busy?'Encrypting…':'✦ Seal into sapphire star'}</button>
   </div>
  </form>

  {#if statusMsg}<p class="ok" role="status">{statusMsg}</p>{/if}
  {#if error}<p class="err" role="alert">{error}</p>{/if}

  {#if capsules.some(c=>c.status==='sealed')}
   <form class="test-bar" onsubmit={(e)=>{e.preventDefault();void runSyntheticTrigger();}}>
    <input bind:value={testPhrase} placeholder="Test live trigger now (fire a synthetic chat line to test detonation)…"/>
    <button type="submit">Test trigger →</button>
   </form>
  {/if}

  <div class="list">
   {#if !capsules.length}
    <p class="muted">No Time Capsule Stars in orbit yet.</p>
   {:else}
    {#each capsules as cap (cap.id)}
     <article class="item" class:unlocked={cap.status==='unlocked'}>
      <div class="item-top">
       <span class="star-dot" class:open={cap.status==='unlocked'} aria-hidden="true"></span>
       <div class="item-info">
        <p class="item-label">{cap.status==='unlocked' ? (decryptedMap[cap.id]?.title || 'Unlocked star') : cap.label}</p>
        <p class="item-meta">
         {cap.status==='sealed' ? `AES-GCM SEALED · ${cap.ciphertext.slice(0,18)}…` : `UNLOCKED · ${cap.unlockedBy || ''}`}
        </p>
       </div>
       <button class="rm" onclick={()=>remove(cap.id)}>remove</button>
      </div>
      {#if cap.status==='unlocked' && decryptedMap[cap.id]}
       <blockquote class="revealed">“{decryptedMap[cap.id].message}”</blockquote>
      {/if}
     </article>
    {/each}
   {/if}
  </div>
 </section>
</div>

<style>
 .cap-backdrop{position:fixed;inset:0;z-index:45;background:radial-gradient(circle at 50% 24%,rgba(12,20,48,.96),rgba(4,4,12,.98));backdrop-filter:blur(18px);overflow:auto;display:grid;place-items:center;padding:28px 18px;color:#edf2ff;font:15px/1.55 ui-sans-serif,system-ui,-apple-system,sans-serif}
 .cap-stage{width:min(700px,100%);display:grid;gap:16px}
 .head{display:flex;justify-content:space-between;align-items:flex-start;gap:14px}
 .eyebrow{margin:0;font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#7ac4ff}
 h2{margin:4px 0 0;font:650 clamp(24px,3.6vw,34px)/1.12 ui-sans-serif,system-ui;letter-spacing:-.025em;color:#fff}
 .close{all:unset;cursor:pointer;font:600 13px ui-monospace,Menlo,monospace;color:#9eb6e6}
 .close:hover{color:#fff}
 .lede{margin:0;color:#b8c7ea;font-size:14.5px}
 .seal-form{display:grid;gap:12px;padding-top:6px}
 input,textarea{width:100%;background:transparent;border:0;border-bottom:1px solid rgba(122,196,255,.32);color:#fff;padding:8px 2px;font:14.5px/1.45 ui-sans-serif,system-ui;outline:none}
 input:focus,textarea:focus{border-color:#7ac4ff}
 input::placeholder,textarea::placeholder{color:#7d8fb5}
 .mode-row{display:flex;gap:20px}
 .mode-row button{all:unset;cursor:pointer;font:600 13px ui-sans-serif,system-ui;color:#8fa3cc;padding-bottom:3px;border-bottom:1.5px solid transparent}
 .mode-row button.on{color:#c9e6ff;border-color:#7ac4ff;text-shadow:0 0 12px rgba(122,196,255,.55)}
 .trigger-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
 @media(max-width:600px){.trigger-grid{grid-template-columns:1fr}}
 .primary{all:unset;position:relative;cursor:pointer;padding:7px 2px;color:#fff;font:600 15px ui-sans-serif,system-ui;text-shadow:0 0 16px rgba(122,196,255,.7)}
 .primary::after{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;background:linear-gradient(90deg,#62b4ff,#e2f2ff 55%,transparent);box-shadow:0 0 12px #4da3ff}
 .ok{margin:0;color:#7df7d8;font-size:13.5px}
 .err{margin:0;color:#ff9b8a;font-size:13.5px}
 .test-bar{display:flex;gap:12px;align-items:center;padding-top:6px;border-top:1px solid rgba(122,196,255,.16)}
 .test-bar button{all:unset;cursor:pointer;white-space:nowrap;font:600 13px ui-monospace,Menlo,monospace;color:#ffd58a}
 .test-bar button:hover{color:#fff}
 .list{display:grid;gap:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,.1)}
 .muted{margin:0;color:#8a99bc;font-size:13.5px}
 .item{display:grid;gap:6px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.07)}
 .item-top{display:flex;align-items:center;gap:12px}
 .star-dot{width:10px;height:10px;border-radius:50%;background:#4ea5ff;box-shadow:0 0 14px #4ea5ff,0 0 28px rgba(78,165,255,.55);flex:none}
 .star-dot.open{background:#ffd58a;box-shadow:0 0 14px #ffd58a,0 0 28px rgba(255,190,85,.6)}
 .item-info{flex:1;min-width:0}
 .item-label{margin:0;font-weight:600;color:#f3f7ff}
 .item-meta{margin:2px 0 0;font:11px ui-monospace,Menlo,monospace;color:#8fa3cc}
 .rm{all:unset;cursor:pointer;font:500 11.5px ui-monospace,Menlo,monospace;color:#7c8eb3}
 .rm:hover{color:#ff9b8a}
 .revealed{margin:4px 0 0 22px;font:italic 400 16px/1.5 Georgia,'Times New Roman',serif;color:#fff4dc}
</style>
