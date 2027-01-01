<script lang="ts">
 // Settings: everything the person can tune, said plainly, nothing hidden. Who they are to Stara,
 // how Stara talks with them (and what never to bring up), which AI thinks, where their words and
 // memories go, their chats, how moments reach them, their plan, and help. No boxes: words on
 // threads of light, choices as words that light, inputs as lines to write on.
 import {onMount} from 'svelte';
 import {owner,type OwnerStatus,type PlanStatus,type Prefs,type Seal} from './lib/desktop/runtime';
 import {persona,savePersona} from './lib/persona.svelte';
 import {prefs,savePrefs,DEFAULT_PERSONALITY_SUMMARY,type Tone,type Length,type Pushback} from './lib/prefs.svelte';
 import {emit,on,mind} from './lib/mind/bus';
 import {motion,saveMotion} from './lib/motion.svelte';
 import * as chats from './lib/chats';
 import AiChooser from './AiChooser.svelte';
 import {isBiometricVaultSupported,isBiometricVaultEnrolled,enrollBiometricVault,removeBiometricVault} from './lib/web/vault-prf';
 import {isVoiceSpeechEnabled,setVoiceSpeechEnabled} from './lib/web/speech-pico';
 import {selectNeuralVoiceSpec,warmupNeuralVoice,isNeuralVoiceWarmed,primeStaraVoiceAudio,getCustomVoiceEndpoint,setCustomVoiceEndpoint,STARA_VOICES,getSelectedVoiceId,setSelectedVoiceId,previewStaraVoice,stopStaraVoice} from './lib/web/neural-voice';

 let {onDone,recording=true}:{onDone?:()=>void;recording?:boolean}=$props();
 let status=$state<OwnerStatus|null>(null);
 let plan=$state<PlanStatus|null>(null);
 let app=$state<Prefs|null>(null);
 let name=$state(persona.user??'');
 let companion=$state(persona.companion);
 let avoidText=$state('');
 let customPrompt=$state(prefs.customInstructions);
 let saved=$state<string|null>(null);
 let error=$state('');
 let seal=$state<Seal|null>(null);
 let sealing=$state(false);
 let confirmClear=$state(false);
 let confirmReset=$state<'reset'|'restore'|null>(null);
 let backedUpBeforeReset=$state(false);
 // Whether Talk is remembering right now (Home knows), so the choice opens on the truth.
 // svelte-ignore state_referenced_locally
 let offRecord=$state(!recording);
 let exporting=$state(false);
 let resetting=$state(false),hasRecovery=$state(false);
 let vaultEnrolled=$state(__WEB__&&isBiometricVaultEnrolled());
 let vaultSupported=$state(__WEB__&&isBiometricVaultSupported());
 let voiceSpeak=$state(__WEB__&&isVoiceSpeechEnabled());
 const voiceSpec=selectNeuralVoiceSpec();
 let selectedVoice=$state(__WEB__?getSelectedVoiceId():'heart');
 let previewingVoice=$state<string|null>(null);
 let neuralWarmed=$state(__WEB__&&isNeuralVoiceWarmed());
 let picoProgress=$state<number|null>(null);
 const initialVoiceEp=__WEB__?getCustomVoiceEndpoint():null;
 let studioVoiceUrl=$state(initialVoiceEp?.url??'');
 let studioVoiceModel=$state(initialVoiceEp?.model??'orpheus-3b');
 let showStudioVoice=$state(!!initialVoiceEp);
 async function toggleBiometricVault(){
  error='';
  try{
   if(vaultEnrolled){removeBiometricVault();vaultEnrolled=false;flash('vault');}
   else{const ok=await enrollBiometricVault(name||'Stara Owner');vaultEnrolled=ok;flash('vault');}
  }catch(e){error=e instanceof Error?e.message:String(e);}
 }
 async function toggleOfflineVoice(){
  voiceSpeak=!voiceSpeak;
  if(voiceSpeak)primeStaraVoiceAudio();
  setVoiceSpeechEnabled(voiceSpeak);flash('voice');
  if(voiceSpeak&&!neuralWarmed){
   picoProgress=1;
   const ok=await warmupNeuralVoice((pct)=>{picoProgress=pct;}).catch(()=>false);
   neuralWarmed=ok||isNeuralVoiceWarmed();picoProgress=null;
  }
 }
 async function pickVoice(id:string){
  primeStaraVoiceAudio();
  selectedVoice=setSelectedVoiceId(id).id;
  flash('voice');
  if(previewingVoice===id){stopStaraVoice();previewingVoice=null;picoProgress=null;return;}
  previewingVoice=id;picoProgress=neuralWarmed?null:1;
  await previewStaraVoice(id,{
   onProgress:(pct)=>{if(previewingVoice===id)picoProgress=pct;},
   onStart:()=>{if(previewingVoice===id){picoProgress=null;neuralWarmed=true;}},
   onEnd:()=>{if(previewingVoice===id){previewingVoice=null;picoProgress=null;}},
   onError:(msg)=>{error=msg;previewingVoice=null;picoProgress=null;}
  });
 }
 function saveStudioVoice(){
  setCustomVoiceEndpoint(studioVoiceUrl,studioVoiceModel);
  flash('studioVoice');
 }
 async function resetStore(restore=false){
  confirmReset=null;
  resetting=true;error='';
  try{await(await import('./lib/web/store-reset')).swapBrowserStore(restore);}
  catch(e){error=e instanceof Error?e.message:String(e);resetting=false;}
 }

 const TONES:{id:Tone;label:string;hint:string}[]=[
  {id:'warm',label:'Warm',hint:'a thoughtful friend'},
  {id:'calm',label:'Calm',hint:'gentle and steady'},
  {id:'playful',label:'Playful',hint:'light, a little fun'},
  {id:'direct',label:'Direct',hint:'to the point'},
 ];
 const LENGTHS:{id:Length;label:string}[]=[{id:'short',label:'Short'},{id:'balanced',label:'Balanced'},{id:'detailed',label:'Detailed'}];
 const PUSHBACKS:{id:Pushback;label:string}[]=[{id:'gentle',label:'Gentle'},{id:'balanced',label:'Balanced'},{id:'direct',label:'Challenge me'}];
 const where=$derived.by(()=>{
  if(__WEB__){
   if(!status?.provider)return 'Checking your selected AI…';
   if(status.provider.kind==='browser')return 'Your selected local model writes replies on this device. Your messages and memories stay in this browser.';
   if(status.provider.kind==='ollama')return 'Your local Ollama / LM Studio daemon writes replies directly on this device. Your messages and memories stay local.';
   if(status.provider.hasKey){
    try{const h=new URL(status.provider.url).hostname;return `Your saved memory library stays private on this device. Personal identifiers are scrubbed before transit to ${h} with your key.`;}
    catch{return 'Your saved memory library stays private on this device. Personal identifiers are scrubbed before transit to your chosen AI provider.';}
   }
   return 'Your saved memory library stays private on this device. Personal identifiers are protected before fast hosted inference.';
  }
  const p=status?.provider;
  if(!p)return 'No AI is chosen yet.';
  if(p.kind==='ollama')return 'What you say in Talk stays on this device: the AI runs here.';
  if(p.kind==='anthropic')return 'What you say in Talk is sent to Anthropic with your key, to write each reply.';
  try{const h=new URL(p.url).hostname;return /^(localhost|127\.|\[?::1)/.test(h)?'What you say in Talk stays on this device: the AI runs here.':`What you say in Talk is sent to ${h} with your key, to write each reply.`;}catch{return 'What you say in Talk is sent to the AI service you chose.';}
 });

 function flash(what:string){saved=what;setTimeout(()=>{if(saved===what)saved=null;},1800);}
 function saveNames(quiet=false){
  const nextUser=name.trim().slice(0,40)||null;
  const nextComp=companion.trim().slice(0,40)||'Stara';
  if(nextUser===persona.user&&nextComp===persona.companion&&quiet)return;
  savePersona({user:name,companion});
  name=persona.user??'';companion=persona.companion;
  if(!quiet)flash('names');
 }
 function addAvoid(){
  const t=avoidText.trim();
  if(!t)return;
  savePrefs({avoid:[...prefs.avoid.filter(x=>x.toLowerCase()!==t.toLowerCase()),t]});
  avoidText='';flash('avoid');
 }
 function saveCustomPrompt(quiet=false){
  const trimmed=customPrompt.trim().slice(0,1200);
  if(trimmed===prefs.customInstructions&&quiet)return;
  savePrefs({customInstructions:customPrompt});
  customPrompt=prefs.customInstructions;
  if(!quiet)flash('personality');
 }
 function resetCustomPrompt(){
  customPrompt='';
  savePrefs({customInstructions:'',askFollowUp:true,tone:'warm',length:'balanced',pushback:'balanced'});
  flash('personality');
 }
 async function confirmAdult(){
  try{app=await owner.setPrefs({adult:true});flash('adult');}catch(e){error=e instanceof Error?e.message:String(e);}
 }
 async function checkSeal(){
  sealing=true;seal=null;error='';
  try{seal=await owner.seal();}catch(e){error=e instanceof Error?e.message:String(e);}finally{sealing=false;}
 }
 async function setNotify(on:boolean){
  try{app=await owner.setPrefs({notify:on});flash('notify');}catch(e){error=e instanceof Error?e.message:String(e);}
 }
 async function setHealth(on:boolean){
  try{app=await owner.setPrefs({health:on});flash('health');}catch(e){error=e instanceof Error?e.message:String(e);}
 }
 function setMotion(m:'full'|'reduced'){
  saveMotion(m);
  flash('motion');
 }
 async function exportCopy(){
  exporting=true;error='';
  try{const {downloadCopy}=await import('./lib/web/export');await downloadCopy();backedUpBeforeReset=true;flash('export');return true;}
  catch{error='Your copy could not be downloaded. Please try again.';return false;}
  finally{exporting=false;}
 }
 function clearChats(){chats.clear();emit('chatsCleared',true);confirmClear=false;flash('chats');}
 function replay(which:'welcome'|'orientation'){
  savePersona(which==='welcome'?{onboarded:false,oriented:false}:{oriented:false});
  emit('goto',{tab:'talk'});
  onDone?.();
 }

 onMount(()=>{
  if(__WEB__)void import('./lib/web/store-reset').then(m=>m.recoveryAvailable()).then(s=>hasRecovery=s.available).catch(()=>{});
  void owner.status().then(s=>status=s).catch(()=>{});
  void owner.plan().then(p=>plan=p).catch(()=>{});
  void owner.prefs().then(p=>app=p).catch(()=>{});
  const offAi=on('aiChanged',s=>{status=s;});
  const offRec=on('offRecord',v=>{offRecord=v;});
  return()=>{
   saveNames(true);
   saveCustomPrompt(true);
   if(avoidText.trim())addAvoid();
   offAi();offRec();
  };
 });
</script>

<section class="settings" aria-label="Settings">
 <p class="eyebrow">✦ SETTINGS</p>
 <h2>Make {persona.companion} yours.</h2>
 <p class="lede">Everything here stays on this device, and you can change any of it at any time.</p>
 {#if error}<p class="err" role="alert">{error}</p>{/if}

 <div class="group">
  <h3>You</h3>
  <form class="fields" onsubmit={(e)=>{e.preventDefault();saveNames();}}>
   <label><span>What should {persona.companion} call you?</span><input bind:value={name} onblur={()=>saveNames()} maxlength="40" placeholder="Your name" autocomplete="given-name"/></label>
   <label><span>Your companion’s name</span><input bind:value={companion} onblur={()=>saveNames()} maxlength="40" placeholder="Stara"/></label>
   <p class="acts"><button class="primary" type="submit">Save</button>{#if saved==='names'}<span class="ok">Saved ✓</span>{/if}</p>
  </form>
 </div>

 <div class="group">
  <h3>How {persona.companion} talks with you</h3>
  <p class="row" role="group" aria-label="Tone">
   {#each TONES as t (t.id)}<button class="word" class:on={prefs.tone===t.id} aria-pressed={prefs.tone===t.id} onclick={()=>savePrefs({tone:t.id})} title={t.hint}>{t.label}</button>{/each}
  </p>
  <p class="hint">{TONES.find(t=>t.id===prefs.tone)?.label}: {TONES.find(t=>t.id===prefs.tone)?.hint}.</p>
  <p class="row" role="group" aria-label="Reply length">
   <span class="k">Replies</span>{#each LENGTHS as l (l.id)}<button class="word" class:on={prefs.length===l.id} aria-pressed={prefs.length===l.id} onclick={()=>savePrefs({length:l.id})}>{l.label}</button>{/each}
  </p>
  <p class="row" role="group" aria-label="Follow-up questions">
   <span class="k">Follow-up</span>
   <button class="word" class:on={prefs.askFollowUp} aria-pressed={prefs.askFollowUp} onclick={()=>savePrefs({askFollowUp:true})}>Say something, then ask a question</button>
   <button class="word" class:on={!prefs.askFollowUp} aria-pressed={!prefs.askFollowUp} onclick={()=>savePrefs({askFollowUp:false})}>Just respond</button>
  </p>
  <p class="row" role="group" aria-label="Pushback">
   <span class="k">Pushback</span>{#each PUSHBACKS as p (p.id)}<button class="word" class:on={prefs.pushback===p.id} aria-pressed={prefs.pushback===p.id} onclick={()=>savePrefs({pushback:p.id})}>{p.label}</button>{/each}
  </p>
  <p class="sub">Personality &amp; about {persona.companion}</p>
  <p class="hint">Default: {DEFAULT_PERSONALITY_SUMMARY} Add custom instructions, traits, shared rules, or backstory for {persona.companion}.</p>
  <form class="fields" onsubmit={(e)=>{e.preventDefault();saveCustomPrompt();}}>
   <textarea class="persona-box" bind:value={customPrompt} onblur={()=>saveCustomPrompt()} maxlength="1200" rows="3" placeholder={`Optional custom instructions or facts about ${persona.companion} — e.g. Be my high-energy co-founder buddy, challenge my blind spots, and love stargazing.`} aria-label="Custom personality instructions"></textarea>
   <p class="acts">
    <button class="primary" type="submit">Save personality</button>
    {#if prefs.customInstructions||!prefs.askFollowUp||prefs.tone!=='warm'||prefs.length!=='balanced'||prefs.pushback!=='balanced'}<button class="textlink" type="button" onclick={resetCustomPrompt}>Reset to default</button>{/if}
    {#if saved==='personality'}<span class="ok">Saved ✓</span>{:else if customPrompt.trim()!==prefs.customInstructions}<span class="hint">Saves automatically when you click away</span>{/if}
   </p>
  </form>
  <p class="sub">Never bring these up unless I do</p>
  <p class="hint">Topics, people or memories {persona.companion} should leave alone. They stay in your memory; {persona.companion} just won’t raise them first.</p>
  {#if prefs.avoid.length}
   <ul class="avoid">{#each prefs.avoid as t (t)}<li>{t}<button class="x" aria-label={`Allow ${t} again`} onclick={()=>savePrefs({avoid:prefs.avoid.filter(x=>x!==t)})}>×</button></li>{/each}</ul>
  {/if}
  <form class="inline" onsubmit={(e)=>{e.preventDefault();addAvoid();}}>
   <input bind:value={avoidText} maxlength="60" placeholder="For example: my ex, or work on weekends" aria-label="Something not to bring up"/>
   <button class="textlink" type="submit" disabled={!avoidText.trim()}>Add</button>{#if saved==='avoid'}<span class="ok">Added ✓</span>{/if}
  </form>
 </div>

 <div class="group">
  <h3>Your AI</h3>
  <AiChooser onReady={(s)=>status=s}/>
 </div>

 <div class="group">
  <h3>Memory and privacy</h3>
  <ul class="facts">
   <li>Your memories stay on this device, in your own Vestige{status?.store?`: ${status.store}`:''}.</li>
   <li>{where}</li>
   <li>Every change to a memory has a receipt you can open and undo. Nothing is sold, and there is no tracking.</li>
  </ul>
  <p class="row" role="group" aria-label="Health details">
   <span class="k">Health details</span>
   <button class="word" class:on={app?.health===true} aria-pressed={app?.health===true} onclick={()=>void setHealth(true)}>Remember them</button>
   <button class="word" class:on={app?.health===false} aria-pressed={app?.health===false} onclick={()=>void setHealth(false)}>Leave them out</button>
   {#if saved==='health'}<span class="ok">Saved ✓</span>{/if}
  </p>
  <p class="hint">Allergies, medicines, conditions or a pregnancy, yours or someone you care about. Kept, they are how {persona.companion} can warn you later; left out, a message that mentions one isn’t saved.{app&&app.health===null?' You haven’t chosen yet.':''}</p>
  <p class="row" role="group" aria-label="What you say next">
   <span class="k">What you say next</span>
   <button class="word" class:on={!offRecord} aria-pressed={!offRecord} onclick={()=>{offRecord=false;emit('offRecord',false);}}>Remember</button>
   <button class="word" class:on={offRecord} aria-pressed={offRecord} onclick={()=>{offRecord=true;emit('offRecord',true);}}>Off the record</button>
  </p>
  <p class="acts">
   <button class="textlink" onclick={()=>{emit('goto',{tab:'came'});emit('section','who');onDone?.();}}>See what {persona.companion} knows: people, places, moments</button>
   {#if !__WEB__}
    <button class="textlink" disabled={sealing} onclick={()=>void checkSeal()}>{sealing?'Checking the chain…':'Check my memory’s seal'}</button>
    <button class="textlink" onclick={()=>void owner.openDashboard()}>Open the full dashboard</button>
   {/if}
  </p>
  {#if seal}<p class="hint" class:ok={seal.chainValid}>{seal.chainValid&&seal.locallyVerified?'Sealed':'The chain did not verify'} · {seal.framesVerified.toLocaleString()} entries rechecked just now.</p>{/if}
  {#if __WEB__}
   {#if vaultSupported}
    <p class="acts"><button class="textlink" onclick={()=>void toggleBiometricVault()}>{vaultEnrolled?'Remove FaceID / TouchID Hardware Vault':'Lock Star Universe with FaceID / TouchID (WebAuthn PRF)'}</button>{#if saved==='vault'}<span class="ok">Saved ✓</span>{/if}</p>
    <p class="hint">Derives an AES-256-GCM key directly inside your device Secure Enclave or TPM (0 bytes added) to encrypt the OPFS Write-Ahead Log and gate WebMCP access.</p>
   {/if}
   <p class="acts"><button class="textlink" onclick={()=>void toggleOfflineVoice()}>{voiceSpeak?`Auto-Speak Neural Voice: On (${voiceSpec.modelLabel}${neuralWarmed?' · cached':''})`:`Enable Auto-Speak Neural Voice (${voiceSpec.modelLabel})`}</button><button class="textlink" onclick={()=>showStudioVoice=!showStudioVoice}>{showStudioVoice?'Hide studio voice endpoint':'Stateless studio endpoint (Orpheus 3B / Chatterbox)'}</button>{#if picoProgress!==null}<span class="ok">Warming voice {picoProgress}%</span>{:else if saved==='voice'}<span class="ok">Saved ✓</span>{/if}</p>
   <p class="hint">100% local studio-grade neural synthesis (Kokoro-82M on desktop · KittenTTS Nano on mobile), zero robotic OS voices. Modulated by Retroactive Salience emotional cadence and piped live into the Cosmic Heart.</p>
   {#if showStudioVoice}
    <form class="fields studio-voice-form" onsubmit={(e)=>{e.preventDefault();saveStudioVoice();}}>
     <label><span>Optional stateless /v1/audio/speech endpoint (Orpheus 3B / Chatterbox / vLLM)</span><input bind:value={studioVoiceUrl} placeholder="https://your-stateless-voice.example/v1/audio/speech"/></label>
     <label><span>Studio voice model</span><input bind:value={studioVoiceModel} placeholder="orpheus-3b"/></label>
     <p class="acts"><button class="textlink" type="submit">Save voice endpoint</button>{#if studioVoiceUrl}<button class="textlink warn" type="button" onclick={()=>{studioVoiceUrl='';saveStudioVoice();}}>Use on-device neural voice</button>{/if}{#if saved==='studioVoice'}<span class="ok">Saved ✓</span>{/if}</p>
    </form>
   {/if}
   <div class="voice-grid" role="radiogroup" aria-label={`Choose ${persona.companion}’s voice`}>
    {#each STARA_VOICES as v (v.id)}
     <button type="button" class="voice-opt" class:on={selectedVoice===v.id} class:playing={previewingVoice===v.id} role="radio" aria-checked={selectedVoice===v.id} onclick={()=>void pickVoice(v.id)}>
      <span class="v-top"><b>{v.name}</b><small>{v.accent}</small></span>
      <span class="v-vibe">{previewingVoice===v.id?'◈ speaking…':v.vibe}</span>
     </button>
    {/each}
   </div>
   <p class="acts export-row"><button class="textlink" disabled={exporting} onclick={()=>void exportCopy()}>{exporting?'Preparing your copy…':'Download my chats and memories'}</button>{#if saved==='export'}<span class="ok" role="status">Download prepared ✓</span>{/if}</p>
   <p class="hint">A JSON copy of saved chats, active memories, receipts and customization from this browser; no license key is included. Source archives are separate files: download their originals and review selections from Import your history. A Stara copy can restore its memories through that import; chat restoration is not available yet.</p>
   <p class="acts"><button class="textlink warn" disabled={resetting||mind.busy} onclick={()=>{confirmReset='reset';backedUpBeforeReset=false;}}>Reset chats and memories</button><button class="textlink" disabled={resetting||mind.busy||!hasRecovery} onclick={()=>{confirmReset='restore';}}>Restore previous store</button></p>
   {#if confirmReset==='reset'}
    <div class="danger-card" role="alertdialog" aria-labelledby="reset-warn-title" aria-describedby="reset-warn-body">
     <p class="danger-eyebrow">⚠ PERMANENT RESET · READ FIRST</p>
     <h4 id="reset-warn-title">Are you sure?</h4>
     <p id="reset-warn-body">Resetting clears all active chats and memories from this browser. Once overwritten, this <b>cannot be undone</b> — <b>back up your memories first</b> so you never lose them.{plan?.tier==='free'?' Your Free plan usage counters remain intact.':''}</p>
     <div class="danger-acts">
      <button type="button" class="backup-btn" disabled={exporting||resetting} onclick={()=>void exportCopy()}>
       {exporting?'Preparing backup…':backedUpBeforeReset?'✓ Backup downloaded':'↓ Back up my memories first'}
      </button>
      <button type="button" class="confirm-wipe" disabled={resetting||mind.busy} onclick={()=>void resetStore(false)}>
       {resetting?'Resetting…':'Yes, reset all memories'}
      </button>
      <button type="button" class="textlink" disabled={resetting} onclick={()=>confirmReset=null}>Cancel</button>
     </div>
    </div>
   {:else if confirmReset==='restore'}
    <div class="danger-card restore" role="alertdialog" aria-labelledby="restore-warn-title">
     <p class="danger-eyebrow">✦ RESTORE RECOVERY COPY</p>
     <h4 id="restore-warn-title">Restore your previous store?</h4>
     <p>This replaces your current active chats and memories with the last saved recovery snapshot on this device. Back up your current memories first if you want to keep both.</p>
     <div class="danger-acts">
      <button type="button" class="backup-btn" disabled={exporting||resetting} onclick={()=>void exportCopy()}>
       {exporting?'Preparing backup…':'↓ Back up current memories first'}
      </button>
      <button type="button" class="confirm-wipe" disabled={resetting||mind.busy} onclick={()=>void resetStore(true)}>
       {resetting?'Restoring…':'Yes, restore previous store'}
      </button>
      <button type="button" class="textlink" disabled={resetting} onclick={()=>confirmReset=null}>Cancel</button>
     </div>
    </div>
   {/if}
   <p class="hint">Start with an empty chat and memory library. Always download a JSON backup before resetting. Your model download, source archives and settings are kept.</p>
  {/if}
 </div>

 <div class="group">
  <h3>Chats</h3>
  <p class="row" role="group" aria-label="Keep my chats">
   <span class="k">Keep my chats on this device</span>
   <button class="word" class:on={prefs.keepChats} aria-pressed={prefs.keepChats} onclick={()=>savePrefs({keepChats:true})}>On</button>
   <button class="word" class:on={!prefs.keepChats} aria-pressed={!prefs.keepChats} onclick={()=>savePrefs({keepChats:false})}>Off</button>
  </p>
  <p class="hint">Chats are only kept on this device. Turning this off stops saving new ones; what {persona.companion} remembered stays in your Vestige either way.</p>
  <p class="acts">
   <button class="textlink" onclick={()=>{emit('goto',{tab:'talk'});emit('chats',true);onDone?.();}}>See your chats</button>
   {#if confirmClear}
    <span class="warn">Delete every chat from this device? Your memories stay.</span><button class="textlink warn" onclick={clearChats}>Delete them</button><button class="textlink" onclick={()=>confirmClear=false}>Keep them</button>
   {:else}<button class="textlink" onclick={()=>confirmClear=true}>Delete all chats from this device</button>{/if}
   {#if saved==='chats'}<span class="ok">Done ✓</span>{/if}
  </p>
 </div>

 <div class="group">
  <h3>Moments</h3>
  {#if !__WEB__}<p class="row" role="group" aria-label="Notifications">
   <span class="k">Notify me when a memory comes back</span>
   <button class="word" class:on={app?.notify!==false} aria-pressed={app?.notify!==false} onclick={()=>void setNotify(true)}>On</button>
   <button class="word" class:on={app?.notify===false} aria-pressed={app?.notify===false} onclick={()=>void setNotify(false)}>Off</button>
  </p>
  <p class="hint">A quiet device notification. While the window is in front, the moment plays in the app instead.</p>{/if}
  <p class="row" role="group" aria-label="Motion">
   <span class="k">Motion</span>
   <button class="word" class:on={motion.choice==='full'} aria-pressed={motion.choice==='full'} onclick={()=>setMotion('full')}>Full</button>
   <button class="word" class:on={motion.choice==='reduced'} aria-pressed={motion.choice==='reduced'} onclick={()=>setMotion('reduced')}>Reduced</button>
   {#if saved==='motion'||saved==='notify'}<span class="ok">Saved ✓</span>{/if}
  </p>
 </div>

 <div class="group">
  <h3>Your plan</h3>
  <p class="facts1">{plan?.tier==='pro'?'Salience Pro: unlimited Retroactive Salience wakes active.':plan?`Free: Unlimited chats & ${plan.memories} memories saved on device · ${Math.max(0,plan.momentsLimit-plan.moments)} of ${plan.momentsLimit} free RSB moments left.`:'Reading your plan…'}</p>
  {#if __WEB__}<p class="hint">Hosted Gemma 4 26B has a shared daily allowance on both plans. You can also bring your own API key, local Ollama, or custom GGUF file.</p>{/if}
  <p class="acts"><button class="textlink gold" onclick={()=>emit('pro',true)}>{plan?.tier==='pro'?'Manage Salience Pro':'See Salience Pro'}</button></p>
 </div>

 <div class="group">
  <h3>Help</h3>
  <p class="acts">
   <button class="textlink" onclick={()=>replay('welcome')}>Replay the welcome</button>
   <button class="textlink" onclick={()=>replay('orientation')}>Show me around again</button>
   <button class="textlink" onclick={()=>void owner.proOpen('support').catch(()=>{})}>Email support</button>
  </p>
  <p class="hint">Vestige Companion {app?.version??''} is for adults 18 and older. Companion chatbots may not be suitable for some minors. {persona.companion} is an AI, not a person.{#if app&&!app.adult} <button class="textlink" onclick={()=>void confirmAdult()}>Confirm I am 18 or older</button>{/if}{#if saved==='adult'} <span class="ok">Confirmed ✓</span>{/if}</p>
  <p class="hint">Need to talk to someone now? Call or text 988 in the US, or <button class="textlink" onclick={()=>void owner.helpOpen('world').catch(()=>{})}>find a helpline near you</button>.</p>
 </div>
</section>

<style>
 .settings{display:grid;gap:26px;color:#ece8fa;font:15px/1.55 ui-sans-serif,system-ui,-apple-system,sans-serif}
 .eyebrow{margin:0;font:11px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#b9a3ff}
 h2{margin:-18px 0 0;font-size:clamp(28px,3vw,38px);line-height:1.08;letter-spacing:-.03em;font-weight:650;color:#fff;text-wrap:balance}
 .lede{margin:-16px 0 0;color:#c9c2e6}
 /* Each group hangs on its own thread of light. */
 .group{position:relative;display:grid;gap:10px;padding:2px 0 2px 18px}
 .group::before{content:'';position:absolute;left:0;top:4px;bottom:4px;width:1px;background:linear-gradient(#b48cff00,#b48cffaa 10%,#b48cff44 90%,#b48cff00)}
 .group::after{content:'';position:absolute;left:-3px;top:9px;width:7px;height:7px;border-radius:50%;background:#e6dbff;box-shadow:0 0 10px #b48cff}
 h3{margin:0;font-size:17px;font-weight:600;color:#fff;letter-spacing:-.01em}
 .sub{margin:6px 0 0;font-size:14px;color:#efe8ff;font-weight:600}
 .hint{margin:0;font-size:12.5px;color:#8f89ad;line-height:1.5}
 .ok{color:#a8f0d0;font-size:12.5px}
 .err{margin:0;color:#ffb3a6}
 .warn{color:#ffd9d2;font-size:13px}
 .k{font-size:13.5px;color:#c9c3e2;margin-right:4px}
 .row{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 18px;margin:0}
 .acts{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 20px;margin:0}
 .facts{margin:0;padding:0;list-style:none;display:grid;gap:6px}
 .facts li,.facts1{margin:0;font-size:13.5px;color:#d9d4ef;line-height:1.5}
 /* Inputs are lines to write on. */
 .fields{display:grid;gap:12px}
 .fields label{display:grid;gap:2px}
 .fields label span{font-size:13px;color:#c9c3e2}
 input{all:unset;box-sizing:border-box;width:100%;padding:7px 0;border-bottom:1px solid #4a3d78;color:#f4f0ff;font:16px ui-sans-serif,system-ui;transition:border-color .2s}
 input:focus{border-bottom-color:#d9c6ff}
 input::placeholder{color:#5f5a7a}
 .persona-box{all:unset;box-sizing:border-box;width:100%;padding:8px 10px;border-radius:10px;border:1px solid #4a3d7888;background:#100c2099;color:#f4f0ff;font:14px/1.5 ui-sans-serif,system-ui;resize:vertical;min-height:68px;transition:border-color .2s}
 .persona-box:focus{border-color:#d9c6ff}
 .persona-box::placeholder{color:#6a648a}
 .inline{display:flex;align-items:baseline;gap:16px}
 .inline input{flex:1;min-width:0}
 /* Choices are words: the chosen one lights. */
 .word{all:unset;cursor:pointer;font:600 13px ui-sans-serif,system-ui;color:#9d98b8;padding:2px 0;border-bottom:1px solid transparent;transition:color .2s,border-color .2s,text-shadow .2s}
 .word:hover,.word:focus-visible{color:#fff}
 .word.on{color:#fff;border-bottom-color:#b48cff;text-shadow:0 0 12px #b48cff88}
 .avoid{margin:0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:4px 18px}
 .avoid li{font-size:13.5px;color:#e4dff5}
 .avoid li::before{content:'◌ ';color:#8f84b8}
 .x{all:unset;cursor:pointer;margin-left:6px;color:#8f89ad}
 .x:hover,.x:focus-visible{color:#fff}
 .textlink{all:unset;cursor:pointer;font:500 13px ui-sans-serif,system-ui;color:#cdb8ff;text-decoration:underline;text-decoration-color:#cdb8ff44;text-underline-offset:3px;transition:color .2s,text-shadow .2s}
 .textlink:hover:not(:disabled),.textlink:focus-visible{color:#fff;text-shadow:0 0 12px #b48cffcc}
 .textlink:disabled{opacity:.45;cursor:default}
 .textlink.gold{color:#ffd98a;text-decoration-color:#ffd98a55}
 .textlink.warn{color:#ffb3a6;text-decoration-color:#ff9b8a66}
 .primary{all:unset;position:relative;cursor:pointer;padding:5px 1px;color:#fff;font:600 14px ui-sans-serif,system-ui;text-shadow:0 0 16px #b48cffaa}
 .primary::after{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;border-radius:2px;background:linear-gradient(90deg,#b48cff,#efe4ff 55%,#b48cff00);box-shadow:0 0 10px #b48cff}
 .primary:hover,.primary:focus-visible{text-shadow:0 0 22px #d9c6ff}
 .danger-card{display:grid;gap:10px;margin-top:6px;padding:16px 18px;border-radius:14px;background:linear-gradient(180deg,rgba(56,16,24,.78),rgba(24,8,14,.92));border:1px solid rgba(255,148,132,.48);box-shadow:0 12px 36px rgba(0,0,0,.45)}
 .danger-card.restore{background:linear-gradient(180deg,rgba(26,20,56,.82),rgba(14,10,32,.92));border-color:rgba(185,163,255,.45)}
 .danger-eyebrow{margin:0;font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#ffaa9b}
 .danger-card.restore .danger-eyebrow{color:#cdb8ff}
 .danger-card h4{margin:0;font:650 18px/1.2 ui-sans-serif,system-ui;color:#fff}
 .danger-card p{margin:0;font-size:13.5px;color:#f4dde0;line-height:1.5}
 .danger-card p b{color:#fff}
 .danger-acts{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;margin-top:4px}
 .backup-btn{all:unset;cursor:pointer;padding:7px 14px;border-radius:999px;background:rgba(255,217,138,.16);border:1px solid rgba(255,217,138,.55);color:#fff2cf;font:600 13px ui-sans-serif,system-ui;transition:background .18s,border-color .18s}
 .backup-btn:hover:not(:disabled){background:rgba(255,217,138,.28);border-color:#ffd98a}
 .backup-btn:disabled{opacity:.5;cursor:default}
 .confirm-wipe{all:unset;cursor:pointer;padding:7px 14px;border-radius:999px;background:rgba(255,112,96,.22);border:1px solid rgba(255,132,116,.62);color:#ffdcd6;font:600 13px ui-sans-serif,system-ui;transition:background .18s,color .18s}
 .confirm-wipe:hover:not(:disabled){background:rgba(255,98,82,.38);color:#fff}
 .confirm-wipe:disabled{opacity:.45;cursor:default}
 .studio-voice-form{margin:10px 0 6px;padding:10px 12px;border-radius:10px;border:1px solid rgba(180,140,255,.22);background:rgba(16,13,34,.55)}
 .voice-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:8px;margin:8px 0 14px}
 .export-row{margin-top:14px}
 .voice-opt{all:unset;box-sizing:border-box;cursor:pointer;display:grid;gap:2px;padding:9px 11px;border-radius:12px;border:1px solid #4a3d7866;background:rgba(16,12,32,.62);transition:border-color .18s,background .18s,box-shadow .18s}
 .voice-opt:hover,.voice-opt:focus-visible{border-color:#cbb0ff;background:rgba(28,20,56,.82)}
 .voice-opt.on{border-color:#ffd98a;background:rgba(44,30,18,.52);box-shadow:0 0 18px rgba(255,205,112,.22)}
 .voice-opt.playing{border-color:#82f9dc;box-shadow:0 0 20px rgba(111,243,214,.28)}
 .voice-opt .v-top{display:flex;align-items:baseline;justify-content:space-between;gap:6px}
 .voice-opt b{font:600 13.5px ui-sans-serif,system-ui;color:#fff}
 .voice-opt small{font:600 9.5px ui-monospace,Menlo,monospace;letter-spacing:.08em;color:#a89ec8}
 .voice-opt.on small{color:#ffd98a}
 .voice-opt .v-vibe{font-size:11.5px;color:#b8b0d4}
 .voice-opt.playing .v-vibe{color:#82f9dc}
</style>
