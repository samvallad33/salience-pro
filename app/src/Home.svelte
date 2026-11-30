<script lang="ts">
 // The app's home, one place in two rooms. Talk sits on dark velvet glass over
 // the Engram Field: the user's own memories as light around a beating heart.
 // Light carries every real event between them; nothing here is staged or simulated.
 import {onMount} from 'svelte';
 import {fade} from 'svelte/transition';
 import Talk from './Talk.svelte';
 import Live from './Live.svelte';
 import Connections from './Connections.svelte';
 import Menu from './Menu.svelte';
 import Onboarding from './Onboarding.svelte';
 import Import from './Import.svelte';
 import Pro from './Pro.svelte';
 import Orientation from './Orientation.svelte';
 import Settings from './Settings.svelte';
 import BeliefTreeModal from './BeliefTreeModal.svelte';
 import TimeCapsuleDrawer from './TimeCapsuleDrawer.svelte';
 import ProofOfCareModal from './ProofOfCareModal.svelte';
 import {persona,savePersona} from './lib/persona.svelte';
 import {motion} from './lib/motion.svelte';
 import {voice} from './lib/voice';
 import {owner,subscribeOwnerStatus,type OwnerMemory,type OwnerStatus} from './lib/desktop/runtime';
 import {changes,isHandle,classifyRsbTier,readRsbMomentMeta,stashRsbMomentMeta,emitRsbHandoff,type Change,type RsbTone} from './lib/rsb';
 import {machine} from './lib/universe';
 import {MindEngine} from './lib/mind/engine';
 import {followViewport} from './lib/mind/viewport';
 import {fly,burst} from './lib/mind/flight';
 import {captureSupported,captureCinemaClip} from './lib/mind/capture';
 import {openGuardianOrb} from './lib/mind/guardian-orb';
 import {deriveKerrSingularity} from './lib/mind/kerr-composite';
 import {listTimeCapsules,evaluateTimeCapsules} from './lib/web/time-capsules';
 import {previewDraft} from './lib/web/reflex-preview';
 import {selectRsbScene,rsbImportanceOf,playRsbSceneAudio,primeRsbAudio,RSB_SCENE_META,RSB_MODES,type RsbSceneMode} from './lib/mind/rsb-director';
 import {mind,asField,panelLeft,NARROW,on,emit,cache,memories,seedSeen,pruneSeen,isSeen,markSeen,tabAnchor,isTalkSave,type CameBackMoment} from './lib/mind/bus';

 type CalmMindEngine = MindEngine & {
  setCalmMode?: (calm: boolean) => void;
  setCamera?: (panX: number, panY: number, zoom: number) => void;
 };
 type CapsuleBanner = {id:string;title:string;message:string;unlockedBy:string};
 type Room={tab:'talk'|'came'|'connections';receiptId?:string;memoryId?:string};

 // First open (or ?onboard=1): meet Stara before Talk.
 if(new URLSearchParams(location.search).get('onboard')==='1')savePersona({onboarded:false,oriented:false});
 const welcome=$derived(!persona.onboarded);
 let room=$state<Room>({tab:new URLSearchParams(location.search).get('view')==='came'?'came':'talk'});
 let stars:HTMLCanvasElement;
 let field:HTMLCanvasElement;
 let gpu=$state(true);
 let narrow=$state(false);
 let unseen=$state<string[]>([]);
 let ignite=$state(0);
 // Off the record: Talk saves nothing until the person turns remembering back on.
 let offRecord=$state(false);
 // Consolidated owner status shared with Talk so only one adaptive loop polls `owner.status()`.
 let ownerStatus=$state<OwnerStatus|null>(null);
 let linked=$state<boolean|null>(null);

 // Bring your memories home, opened from the menu over the chat side.
 let bring=$state(false);
 // Salience Pro, opened from Talk's limits, a waiting moment, an import or the menu.
 let pro=$state(false);
 // Settings, opened from the menu, over the chat side.
 let settings=$state(false);
 // Frontier modals: #1 Proof-of-Care, #5 Time Capsule Stars, #9 3D Belief Evolution Tree.
 let proofMemory=$state<OwnerMemory|null>(null);
 let beliefTreeOpen=$state(false);
 let beliefTreeTopic=$state<string|null>(null);
 let capsulesOpen=$state(false);
 let capsuleReveal=$state<CapsuleBanner|null>(null);
 let queuedCapsules:CapsuleBanner[]=[];
 let capsuleTimer:ReturnType<typeof setTimeout>|undefined;
 let cachedChanges=$state<Change[]>([]);

 // Gentle non-blocking 1.1s fade-in ONLY for brand-new sessions (never blocks pointer input or returning users).
 let introFade=$state(false);
 let introTimers:ReturnType<typeof setTimeout>[]=[];
 function launchIntro(){
  if(still||persona.onboarded)return;
  introTimers.forEach(clearTimeout);introTimers=[];
  introFade=true;
  mind.engine?.wake();
  introTimers.push(setTimeout(()=>{introFade=false;},1100));
 }

 // Subtle sky whisper on the open field beside Talk for Tier 1 recalls.
 let tag=$state<{key:number;m:CameBackMoment;text:string;x:number;y:number}|null>(null);
 // Tier 2 ('remembered') pure emotional two-line sky reveal (4.4s chiaroscuro opening, handoff at 3.35s).
 let rsbCinema=$state<{
  key:number;
  memoryId:string;
  heading:string;
  line:string;
  isWhy:boolean;
  mode:RsbSceneMode;
  tone:RsbTone;
  glowHex:string;
 }|null>(null);
 let rsbTakeover=$state(false);
 let skipRsb=$state<(()=>void)|null>(null);
 let capturing=$state(false);

 async function recordCinema(modeName:string,durationMs=4400){
  if(capturing||!field||!captureSupported())return;
  capturing=true;
  try{await captureCinemaClip(field,durationMs,`stara-${modeName}`);}
  catch{/* user cancelled or codec unavailable */}
  finally{capturing=false;}
 }

 const TIER2_DURATION_SEC=4.4;
 const TIER2_DETONATE_MS=1350;
 const TIER2_HANDOFF_MS=3350;
 const TIER1_WHISPER_MS=1500;
 let lastRememberedAt=0;
 let recentRsbModes:RsbSceneMode[]=[];

 const still=$derived(motion.reduced);
 $effect(()=>{
  const reduced=still;
  document.documentElement.classList.toggle('reduced-motion',reduced);
  mind.engine?.setReduced(reduced);
  (mind.engine as CalmMindEngine|null)?.setCalmMode?.(true);
  if(reduced)mind.engine?.setKerrState({mass:0,radiusUv:0});
 });

 function showNextCapsule(){
  clearTimeout(capsuleTimer);
  if(rsbCinema||rsbTakeover||capsuleReveal)return;
  const next=queuedCapsules.shift()??null;
  if(!next)return;
  capsuleReveal=next;
  capsuleTimer=setTimeout(()=>{
   if(capsuleReveal?.id===next.id){
    capsuleReveal=null;
    showNextCapsule();
   }
  },8500);
 }

 function dismissCapsule(){
  clearTimeout(capsuleTimer);
  capsuleReveal=null;
  showNextCapsule();
 }

 function closeRoomModal(){
  mind.engine?.setRoom(room.tab==='talk'?'talk':room.tab==='connections'?'overview':'universe');
 }

 function syncCapsulePhysics(sealed:{id:string}[]){
  mind.engine?.setCapsuleStars(sealed);
  if(still){mind.engine?.setKerrState({mass:0,radiusUv:0});return;}
  if(sealed.length>0){
   mind.engine?.setKerrState(deriveKerrSingularity({unspokenCount:Math.max(5,sealed.length+4),conflictWeight:Math.min(0.65,0.2+sealed.length*0.14),anchorUv:[0.28,0.44]}));
  }
 }

 const wait=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
 const keyOf=(c:{receiptId:string|null;memoryId:string;triggerId:string})=>c.receiptId??`${c.memoryId}:${c.triggerId}`;
 const pretty=(t:string)=>t.includes(':')?t.slice(t.indexOf(':')+1).replaceAll('-',' '):t.replaceAll('-',' ');
 const came=(t:string)=>!t||isHandle(t)?'A moment':pretty(t);

 function goto(next:Room){
  const active=document.activeElement;
  if(active instanceof HTMLElement&&active.matches('textarea,input,[contenteditable="true"]'))active.blur();
  room=next;
  if(next.tab==='came'&&unseen.length){markSeen(unseen);unseen=[];}
 }
 // One universe: changing room moves the camera, the sky never goes away.
 $effect(()=>{const r=room.tab==='talk'?'talk':room.tab==='connections'?'overview':'universe';mind.engine?.setRoom(r);});

 function boostsOf(rows:Change[]){
  const b=new Map<string,number>();
  for(const c of rows)if(c.direction==='raise'&&c.before&&c.after&&c.after>c.before)b.set(c.memoryId,Math.min(1,(b.get(c.memoryId)??0)+(c.after-c.before)/c.before));
  return b;
 }
 const lookup=async(id:string)=>memories.get(id)??await owner.memory(id).then(m=>{cache([m]);return m;}).catch(()=>null);

 // ---------- the moment runner: 3-tier emotional gating (`quiet` | `whisper` | `remembered`) ----------
 const queue:CameBackMoment[]=[];
 let running=false;

 /** Another AI's save brought things back: the chat says so in one quiet line per save, however many came back. */
 async function announce(cs:Change[]){
  const ids=[...new Set(cs.map(c=>c.memoryId))];
  const trigger=await lookup(cs[0].triggerId);
  const who=trigger?.source||'Another AI';
  let text=`${who}'s save brought back ${ids.length} memories${isHandle(cs[0].entity)?'':` about ${pretty(cs[0].entity)}`}`;
  if(ids.length===1){const what=(await lookup(ids[0]))?.content??ids[0];text=`${who}'s save brought back “${what.length>60?what.slice(0,59)+'…':what}”`;}
  emit('event',{kind:'raised',text,memoryId:ids[0],receiptId:cs[0].receiptId??undefined});
 }

 function dock(m:CameBackMoment){
  if(memories.get(m.memoryId)?.importInvalidated||memories.get(m.triggerId)?.importInvalidated)return;
  const k=keyOf(m);
  if(room.tab==='came'){markSeen([k]);emit('arrival',m);return;}
  if(!unseen.includes(k))unseen=[...unseen,k];
  ignite++;
 }

 /** Tier 0 ('quiet'): silent gold settle on the orb + Universe badge count. */
 function quiet(m:CameBackMoment){
  if(memories.get(m.memoryId)?.importInvalidated||memories.get(m.triggerId)?.importInvalidated)return;
  const t=memories.get(m.triggerId);
  if(t&&m.source==='other')mind.engine?.place(asField(t));
  const o=memories.get(m.memoryId);
  if(o)mind.engine?.place(asField(o));
  mind.engine?.settle(m.memoryId);
  dock(m);
 }

 async function play(m:CameBackMoment){
  const [old,trigger]=await Promise.all([m.old??lookup(m.memoryId),m.trigger??lookup(m.triggerId)]);
  if(old?.importInvalidated||trigger?.importInvalidated||memories.get(m.memoryId)?.importInvalidated||memories.get(m.triggerId)?.importInvalidated){
   emitRsbHandoff({triggerId:m.triggerId,memoryId:m.memoryId,receiptId:m.receiptId??null});
   return;
  }
  const e=mind.engine;
  if(old)e?.place(asField(old));
  const key=Date.now();
  const talk=room.tab==='talk';

  const metaCtx=readRsbMomentMeta({memoryId:m.memoryId,triggerId:m.triggerId,receiptId:m.receiptId});
  const whyText=metaCtx?.why?.trim()||null;
  const tone:RsbTone=metaCtx?.tone??((m.h2sk?.hasConstraint||m.h2sk?.hasConflict)?'heads-up':null);
  const nowMs=Date.now();
  const tier=metaCtx?.tier??classifyRsbTier({
   before:m.before,
   after:m.after,
   why:whyText,
   tone,
   hasConstraint:m.h2sk?.hasConstraint,
   hasConflict:m.h2sk?.hasConflict,
   retrievabilityJump:m.h2sk?.retrievabilityJump??(typeof old?.retentionStrength==='number'?Math.max(0,1-old.retentionStrength):undefined),
   lastRememberedAt,
   nowMs,
   preview:Boolean(m.previewMode),
   reducedMotion:still,
  });

  // Tier 0 ('quiet'): settle silently without visual commotion.
  if(tier==='quiet'&&room.tab!=='came'){
   if(trigger&&m.source==='other')e?.place(asField(trigger));
   e?.settle(m.memoryId);
   dock(m);
   emitRsbHandoff({triggerId:m.triggerId,memoryId:m.memoryId,receiptId:m.receiptId??null});
   return;
  }

  // No WebGPU/WebGL field, hidden tab, or reduced motion: settle softly and release handoff immediately.
  if(!e||document.hidden||still){
   if(trigger&&m.source==='other')e?.place(asField(trigger));
   e?.settle(m.memoryId);
   const left=panelLeft();
   if(talk&&left>0){
    tag={key,m,text:`✦ ${came(m.entity)} remembered`,x:left/2,y:Math.round(innerHeight*0.22)};
    setTimeout(()=>{if(tag?.key===key)tag=null;},2800);
   }
   dock(m);
   emitRsbHandoff({triggerId:m.triggerId,memoryId:m.memoryId,receiptId:m.receiptId??null});
   return;
  }

  if(m.source==='other'&&trigger){e.comet(asField(trigger));await wait(950);}
  if(memories.get(m.memoryId)?.importInvalidated||memories.get(m.triggerId)?.importInvalidated){
   emitRsbHandoff({triggerId:m.triggerId,memoryId:m.memoryId,receiptId:m.receiptId??null});
   return;
  }
  e.swell(m.memoryId,m.entity);

  // In the Universe overview, fly directly to the hero orb.
  if(room.tab==='came'){
   await wait(1400);
   const from=e.release(m.memoryId);
   const hero=()=>{const r=document.querySelector('.horb')?.getBoundingClientRect();return r?{x:r.left+r.width/2,y:r.top+r.height/2,r:r.width/2}:tabAnchor();};
   if(from)await fly({from,to:hero,tone:'gold',duration:1200,impact:'big',
    via:(f,t)=>[{x:f.x+(t.x-f.x)*0.15,y:Math.min(f.y,t.y)-120},{x:t.x+(f.x-t.x)*0.35,y:t.y-160}]});
   dock(m);
   return;
  }

  const words=`✦ ${came(m.entity)} remembered`;

  // Tier 1 ('whisper'): calm side-field thread + subtle sky label without dimming or interrupting Talk.
  if(tier==='whisper'){
   emitRsbHandoff({triggerId:m.triggerId,memoryId:m.memoryId,receiptId:m.receiptId??null});
   e.thread('heart',{id:m.memoryId},'gold',1.6,0.5);
   const spot=e.where(m.memoryId);
   if(spot&&panelLeft()>0)tag={key,m,text:words,x:spot.x,y:Math.max(36,spot.y-spot.r-24)};
   await wait(TIER1_WHISPER_MS);
   const from=e.release(m.memoryId);
   if(tag?.key===key)tag=null;
   if(from)await fly({from,to:()=>tabAnchor(),tone:'gold',duration:880,impact:'small',
    via:(f,t)=>[{x:f.x,y:Math.max(8,t.y-28)},{x:t.x-64,y:Math.max(8,t.y-28)}]});
   dock(m);
   return;
  }

  // Tier 2 ('remembered'): 4.4s chiaroscuro opening with lockstep 3.35s reply handoff.
  if(!m.previewMode)lastRememberedAt=nowMs;
  const linkedCount=[...memories.values()].filter(x=>x.tags?.includes(m.entity)).length;
  const mode=selectRsbScene({
   explicitMode:m.previewMode,
   tags:old?.tags,
   nodeType:old?.nodeType,
   createdAt:(old as OwnerMemory&{validFrom?:string|null})?.validFrom??old?.createdAt,
   hasConstraint:m.h2sk?.hasConstraint,
   hasConflict:m.h2sk?.hasConflict,
   linkedCount,
   hops:m.h2sk?.hops,
   retrievabilityJump:m.h2sk?.retrievabilityJump??(typeof old?.retentionStrength==='number'?Math.max(0,1-old.retentionStrength):undefined),
   surprisal:m.h2sk?.surprisal,
   before:m.before,
   after:m.after,
   vocalRegister:m.h2sk?.vocalRegister,
   engagementMove:m.h2sk?.engagementMove,
   avoidRecent:m.previewMode?undefined:recentRsbModes,
  });
  if(!m.previewMode&&mode!=='alert'){
   recentRsbModes=[...recentRsbModes.filter(x=>x!==mode),mode];
   if(recentRsbModes.length>=4)recentRsbModes=[mode];
  }
  const meta=RSB_SCENE_META[mode];
  const importance=rsbImportanceOf(m.before,m.after);
  const isHeadsUp=tone==='heads-up'||mode==='alert';
  const heading=isHeadsUp?'Hold on — I remembered':`${persona.companion} remembered`;
  const rawQuote=(old?.content??'').trim();
  const lineText=whyText||(rawQuote?`${rawQuote.slice(0,150)}${rawQuote.length>150?'…':''}`:'');

  // Serialize top-sky banners: defer any active capsuleReveal until after rsbCinema finishes.
  if(capsuleReveal){
   clearTimeout(capsuleTimer);
   queuedCapsules=[capsuleReveal,...queuedCapsules];
   capsuleReveal=null;
  }

  rsbCinema={
   key,
   memoryId:m.memoryId,
   heading,
   line:lineText,
   isWhy:Boolean(whyText),
   mode,
   tone,
   glowHex:meta.glowHex,
  };
  rsbTakeover=true;

  if(mode==='alert'){
   e.setEmotionalPhase('viscoelastic');
   if(!still)e.setKerrState(deriveKerrSingularity({unspokenCount:6,conflictWeight:0.75,isAlertMode:true,anchorUv:[0.34,0.46]}));
  }else{
   e.setEmotionalPhase('liquid');
  }
  e.startRsbScene({mode,importance,durationSec:TIER2_DURATION_SEC});
  const stopAudio=playRsbSceneAudio(mode);

  const sceneTimers:ReturnType<typeof setTimeout>[]=[];
  let skipped=false;
  const handoffWait=new Promise<void>(resolve=>{
   skipRsb=()=>{skipped=true;resolve();};
   sceneTimers.push(setTimeout(resolve,TIER2_HANDOFF_MS));
  });

  // Gentle Heart pulse & warm golden threads at 1.35s (zero noisy peer speaking-star swarm).
  sceneTimers.push(setTimeout(()=>{
   if(skipped)return;
   if(mode==='alert')e.triggerSupersedesShatter(0.85);
   const h=e.heart();
   burst({x:h.x,y:h.y,r:Math.max(22,h.r*0.34)},'gold','small');
   e.thread('heart',{id:m.memoryId},'gold',2.0,0.5);
   const w=innerWidth,vh=innerHeight;
   e.thread('heart',[w*0.16,vh*0.28],'gold',1.35,0.6);
   e.thread('heart',[w*0.84,vh*0.30],meta.secondaryTone,1.35,0.6);
  },TIER2_DETONATE_MS));

  await handoffWait;
  skipRsb=null;
  sceneTimers.forEach(clearTimeout);
  if(skipped){
   stopAudio();
   e.endRsbScene();
  }
  if(mode==='alert'){
   e.setEmotionalPhase('liquid');
   const sealed=listTimeCapsules().filter(c=>c.status==='sealed');
   if(sealed.length&&!still)syncCapsulePhysics(sealed);else e.setKerrState({mass:0,radiusUv:0});
  }

  // At 3.35s (or early continue): Talk undims and reveals Stara's reply in lockstep as the golden star flies across!
  const from=e.release(m.memoryId);
  if(tag?.key===key)tag=null;
  if(rsbCinema?.key===key)rsbCinema=null;
  rsbTakeover=false;
  emitRsbHandoff({triggerId:m.triggerId,memoryId:m.memoryId,receiptId:m.receiptId??null});

  if(from&&!skipped){
   await fly({
    from,
    to:()=>tabAnchor(),
    tone:'gold',
    duration:1050,
    impact:'big',
    via:(f,t)=>[{x:f.x,y:Math.max(6,t.y-30)},{x:t.x-68,y:Math.max(6,t.y-30)}],
   });
  }else{
   e.endRsbScene();
  }
  dock(m);
  showNextCapsule();
 }

 let playing:CameBackMoment|null=null;
 async function run(){
  if(running)return;
  running=true;
  while(queue.length){playing=queue.shift()!;await play(playing);playing=null;await wait(450);}
  running=false;
 }

 onMount(()=>{
  if(__WEB__){
   void import('./lib/web/instant').then(m=>m.prepareInstant()).catch(()=>{});
   void import('./lib/web/h2sk').then(m=>m.prepareH2sk()).catch(()=>{});
   void Promise.all([import('./lib/web/model'),import('./lib/web/local-model'),import('./lib/web/qwen'),import('./lib/web/chunk-loader')]).then(([model,library,runtime,loader])=>{
    void loader.prefetchStaraModel();
    if(model.isLocalModel()&&!model.isQuoteMode()&&library.activeModelId()===library.DEFAULT_MODEL.id)void runtime.loadQwen().catch(()=>{});
   });
  }

  // Single consolidated adaptive owner.status() poller shared with Talk.svelte.
  let statusAlive=true;
  let statusTimer:ReturnType<typeof setTimeout>|undefined;
  const unsubStatus=subscribeOwnerStatus(s=>{
   ownerStatus=s;
   linked=s.connected;
  });
  const pollStatus=()=>{
   clearTimeout(statusTimer);
   if(!statusAlive)return;
   if(document.hidden){
    statusTimer=setTimeout(pollStatus,12000);
    return;
   }
   void owner.status({force:true})
    .then(s=>{if(statusAlive){ownerStatus=s;linked=s.connected;}})
    .catch(()=>{if(statusAlive)linked=false;})
    .finally(()=>{
     if(!statusAlive)return;
     const interval=ownerStatus?.connected&&ownerStatus.ai?15000:4000;
     statusTimer=setTimeout(pollStatus,interval);
    });
  };
  const onVisStatus=()=>{if(!document.hidden&&statusAlive)pollStatus();};
  document.addEventListener('visibilitychange',onVisStatus);
  pollStatus();

  const stopViewport=followViewport(document.documentElement,window,composing=>mind.engine?.setImmersiveTyping(composing));
  // hardcode-scan: protocol (UI event bus subscriptions)
  const offs=[
   on('offRecord',v=>{offRecord=v;}),
   on('cameBack',m=>{
    // One save gets one moment, however many memories it brought back; the rest settle quietly.
    if(playing?.triggerId===m.triggerId||queue.some(q=>q.triggerId===m.triggerId)){quiet(m);return;}
    queue.push(m);
    if(queue.length>3)for(const skipped of queue.splice(0,queue.length-1))quiet(skipped);
    void run();
   }),
   on('goto',r=>goto(r)),
   on('bring',()=>{bring=true;settings=false;}),
   on('pro',()=>{pro=true;bring=false;settings=false;}),
   on('settings',()=>{settings=true;bring=false;pro=false;}),
   on('imported',n=>{
    if(!n)return;
    ignite++;
    void owner.field().then(l=>{cache(l.memories);mind.engine?.setMemories(l.memories.map(asField));mind.engine?.wake();}).catch(()=>{});
    emit('event',{kind:'raised',text:`${n} ${n===1?'memory':'memories'} came home`});
   }),
   on('recordMoment',m=>{
    if(!m||capturing)return;
    primeRsbAudio();
    const old=memories.get(m.memoryId);
    const mode=selectRsbScene({tags:old?.tags,nodeType:old?.nodeType,createdAt:(old as OwnerMemory&{validFrom?:string|null})?.validFrom??old?.createdAt,hasConstraint:m.h2sk?.hasConstraint,hasConflict:m.h2sk?.hasConflict,hops:m.h2sk?.hops,surprisal:m.h2sk?.surprisal,before:m.before,after:m.after,vocalRegister:m.h2sk?.vocalRegister,engagementMove:m.h2sk?.engagementMove});
    void recordCinema(mode,4500);
    queue.push({...m,previewMode:mode});
    void run();
   }),
   on('proofOfCare',m=>{proofMemory=m;beliefTreeOpen=false;capsulesOpen=false;}),
   on('beliefTree',topic=>{beliefTreeTopic=topic;beliefTreeOpen=true;proofMemory=null;capsulesOpen=false;}),
   on('capsules',()=>{capsulesOpen=true;proofMemory=null;beliefTreeOpen=false;}),
   on('capsuleUnlocked',cap=>{
    const rem=listTimeCapsules().filter(c=>c.status==='sealed');
    syncCapsulePhysics(rem);
    if(!rem.length)mind.engine?.setKerrState({mass:0,radiusUv:0});
    mind.engine?.triggerSupersedesShatter(0.75);
    mind.engine?.tapHeart();
    primeRsbAudio();
    playRsbSceneAudio('timebridge');
    const h=mind.engine?.heart();
    if(h)burst({x:h.x,y:h.y,r:Math.max(26,h.r*0.42)},'gold','big');
    queuedCapsules.push(cap);
    showNextCapsule();
   }),
   on('guardianOrb',()=>{
    void openGuardianOrb(draft=>previewDraft(draft),()=>goto({tab:'talk'}));
   }),
  ];

  const place=()=>{
   const left=panelLeft();
   narrow=innerWidth<NARROW;
   document.documentElement.style.setProperty('--panel-w',`${innerWidth-left}px`);
   document.documentElement.style.setProperty('--field-w',`${left||innerWidth}px`);
   mind.engine?.setPanel(left,narrow);
  };
  place();addEventListener('resize',place);

  // A quiet 2D starfield, only when this device can't run the WebGPU/WebGL sky.
  const ctx=stars.getContext('2d');let frame=0;
  const dots=Array.from({length:220},()=>({x:Math.random(),y:Math.random(),r:Math.random()*1.3+.2,p:Math.random()*6.28}));
  const draw=(t:number)=>{
   frame=0;
   if(!ctx||gpu)return;
   const w=stars.width=innerWidth*devicePixelRatio,h=stars.height=innerHeight*devicePixelRatio;
   ctx.clearRect(0,0,w,h);
   for(const s of dots){ctx.globalAlpha=.25+.55*(still?.6:(.5+.5*Math.sin(t/1400+s.p)));ctx.fillStyle='#dfe6ff';ctx.beginPath();ctx.arc(s.x*w,s.y*h,s.r*devicePixelRatio,0,6.29);ctx.fill();}
   if(!still)frame=requestAnimationFrame(draw);
  };

  // The Engram Field: raw WebGPU (with WebGL2 fallback).
  const engine=new MindEngine(field,{reduced:still});
  void engine.ok.then(async ok=>{
   if(!ok){gpu=false;frame=requestAnimationFrame(draw);return;}
   document.documentElement.classList.add('gpu');
   mind.attach(engine);
   (engine as CalmMindEngine).setCalmMode?.(true);
   place();
   engine.setImmersiveTyping(document.documentElement.classList.contains('composing'));
   const [list,receipts]=await Promise.all([owner.field().catch(()=>({memories:[] as OwnerMemory[]})),owner.receipts().catch(()=>({receipts:[]}))]);
   cache(list.memories);
   const rows=changes(receipts.receipts);
   cachedChanges=rows;
   const raises=rows.filter(c=>c.direction==='raise');
   engine.setMemories(list.memories.map(asField));
   engine.setBoosts(boostsOf(rows));
   syncCapsulePhysics(listTimeCapsules().filter(c=>c.status==='sealed'));
   void evaluateTimeCapsules({nowMs:Date.now()}).then(hits=>{if(hits[0])emit('capsuleUnlocked',{id:hits[0].id,title:hits[0].title,message:hits[0].message,unlockedBy:hits[0].unlockedBy||'Calendar gate reached'});}).catch(()=>{});
   engine.setRoom(room.tab==='talk'?'talk':room.tab==='connections'?'overview':'universe');engine.wake();engine.loop();
   const params=new URLSearchParams(location.search);
   const introSeen=typeof sessionStorage!=='undefined'&&sessionStorage.getItem('stara.intro.v2')==='1';
   if(!persona.onboarded&&params.get('nointro')!=='1'&&(params.get('intro')==='1'||!introSeen)){
    try{sessionStorage.setItem('stara.intro.v2','1');}catch{/* private mode */}
    launchIntro();
   }
   // Welcome back: what came back while the person was away wears gold and is waiting on the tab.
   seedSeen(raises.map(keyOf));
   const away=raises.filter(c=>!isSeen(keyOf(c)));
   if(away.length){
    unseen=away.map(keyOf);
    setTimeout(()=>engine.flare(away.map(c=>c.memoryId)),2200);
    emit('event',{kind:'away',text:`${away.length} ${away.length===1?'memory':'memories'} came back while you were away`});
   }
  });

  // Field → chat: the orb under the cursor shows in the chat; a click pins it there.
  let hover:string|null=null;
  const move=(e:PointerEvent)=>{
   const inside=room.tab!=='talk'||(!narrow&&e.clientX<panelLeft());
   mind.engine?.setCursor(e.clientX,e.clientY,inside);
   if(room.tab!=='talk')return;
   const id=inside?mind.engine?.pick(e.clientX,e.clientY)??null:null;
   if(id===hover)return;
   hover=id;
   mind.engine?.focus(id);
   field.style.cursor=id?'pointer':'';
   emit('hover',id);
   const m=id?memories.get(id):undefined;
   emit('peek',m?{memory:m,pinned:false}:null);
  };
  const click=()=>{const m=hover?memories.get(hover):undefined;if(m)emit('peek',{memory:m,pinned:true});};
  let gyroAsked=false;
  const onOrient=(e:DeviceOrientationEvent)=>{
   if(e.gamma==null||e.beta==null)return;
   const tx=Math.max(-1,Math.min(1,e.gamma/32));
   const ty=Math.max(-1,Math.min(1,(e.beta-45)/32));
   mind.engine?.setTilt(tx,ty);
  };
  const armGyro=()=>{
   if(gyroAsked||typeof DeviceOrientationEvent==='undefined')return;
   gyroAsked=true;
   const req=(DeviceOrientationEvent as unknown as {requestPermission?:()=>Promise<string>}).requestPermission;
   if(typeof req==='function')void req().then(res=>{if(res==='granted')addEventListener('deviceorientation',onOrient);}).catch(()=>{});
   else addEventListener('deviceorientation',onOrient);
  };
  if(typeof DeviceOrientationEvent!=='undefined'&&typeof (DeviceOrientationEvent as unknown as {requestPermission?:()=>Promise<string>}).requestPermission!=='function'){
   gyroAsked=true;
   addEventListener('deviceorientation',onOrient);
  }
  const onHeartTap=(e:PointerEvent)=>{
   armGyro();
   if(!mind.engine||hover)return;
   if(e.target instanceof Element&&e.target.closest('button,a,input,textarea,summary,details,nav,article,form,aside,section,ul'))return;
   const h=mind.engine.heart();
   if(Math.hypot(e.clientX-h.x,e.clientY-h.y)<=Math.max(44,h.r*1.35))mind.engine.tapHeart();
  };
  addEventListener('pointermove',move);
  addEventListener('pointerdown',onHeartTap);
  field.addEventListener('click',click);

  // Presence: after a minute without input the heart rests; any input wakes it with a beat.
  let idle:ReturnType<typeof setTimeout>;
  const poke=()=>{mind.engine?.setIdle(false);clearTimeout(idle);idle=setTimeout(()=>mind.engine?.setIdle(true),60000);};
  poke();addEventListener('pointermove',poke);

  // Every change in the store. Talk plays its own raises; anything else came from another AI.
  let knownReceipts:Set<string>|null=null,knownMemories:Set<string>|null=null,newestAt=0,alive=true,timer:ReturnType<typeof setTimeout>;
  const watch=async()=>{
   try{
    if(!mind.busy&&!document.hidden){
     const [r,f]=await Promise.all([owner.receipts(),owner.field()]);
     const rows=changes(r.receipts);
     cachedChanges=rows;
     cache(f.memories);
     pruneSeen(rows.map(keyOf));
     const fresh=knownReceipts?rows.filter(c=>c.direction==='raise'&&!knownReceipts!.has(keyOf(c))&&!mind.isOwn(c.triggerId)).reverse():[];
     const triggers=new Set(fresh.map(c=>c.triggerId));
     const at=(m:OwnerMemory)=>Date.parse(m.createdAt)||0;
     if(knownMemories){
      for(const m of f.memories.filter(m=>!knownMemories!.has(m.id)&&at(m)>newestAt&&!isTalkSave(m.id)&&!triggers.has(m.id)&&!machine(m)).slice(0,3).reverse()){
       if(room.tab==='talk')mind.engine?.comet(asField(m));else mind.engine?.place(asField(m));
       emit('event',{kind:'other',text:`${m.source||'Another AI'} just remembered: ${((t:string)=>t.length>90?t.slice(0,89)+'…':t)(voice(m.content,persona.user))}`,memoryId:m.id});
      }
     }
     const bySave=new Map<string,Change[]>();
     for(const c of fresh)if(!isTalkSave(c.triggerId))bySave.set(c.triggerId,[...(bySave.get(c.triggerId)??[]),c]);
     for(const cs of bySave.values())void announce(cs);
     for(const c of fresh){
      stashRsbMomentMeta({memoryId:c.memoryId,triggerId:c.triggerId,receiptId:c.receiptId},{why:c.why,tone:c.tone});
      emit('cameBack',{memoryId:c.memoryId,triggerId:c.triggerId,entity:c.entity,before:c.before,after:c.after,receiptId:c.receiptId,source:isTalkSave(c.triggerId)?'talk':'other'});
     }
     if(knownReceipts)mind.engine?.setBoosts(boostsOf(rows));
     knownReceipts=new Set(rows.map(keyOf));
     knownMemories=new Set(f.memories.map(m=>m.id));
     newestAt=Math.max(newestAt,...f.memories.map(at));
    }
   }catch{/* owner offline: the rooms say so */}
   if(alive)timer=setTimeout(watch,4500);
  };
  void watch();

  // Instant scene preview using real cached memories (Alt+Shift+1..5, Alt+Shift+G, or window.__staraPreviewRsb(mode?)). Zero hardcoded quotes!
  let previewIdx=0;
  const previewRsb=(explicit?:RsbSceneMode)=>{
   primeRsbAudio();
   const mode=explicit??RSB_MODES[previewIdx++%RSB_MODES.length];
   const existing=[...memories.values()].filter(x=>!x.supersededBy&&!x.importInvalidated);
   const picked=existing.length?existing[previewIdx%existing.length]:null;
   const id=picked?.id??`preview-rsb-${mode}`;
   const mem:OwnerMemory=picked??{id,content:'',nodeType:'fact',tags:[`rsb:mode=${mode}`],createdAt:new Date().toISOString(),retentionStrength:1,retrievalStrength:1,source:'stara'};
   if(!picked){cache([mem]);mind.engine?.place(asField(mem));}
   const entity=picked?.tags?.find(t=>!t.startsWith('rsb:'))??RSB_SCENE_META[mode].label;
   const trigId=`preview-trig-${Date.now()}`;
   stashRsbMomentMeta({memoryId:id,triggerId:trigId,receiptId:`eff-${mode}`},{why:null,tone:mode==='alert'?'heads-up':'gentle',tier:'remembered'});
   emit('cameBack',{memoryId:id,triggerId:trigId,entity,before:1.0,after:1.5,receiptId:`eff-${mode}`,source:'talk',old:mem,previewMode:mode});
  };
  (window as unknown as {__staraPreviewRsb?:(mode?:RsbSceneMode)=>void}).__staraPreviewRsb=previewRsb;
  const onHotKey=(ev:KeyboardEvent)=>{
   if(!ev.altKey||!ev.shiftKey)return;
   const k=ev.key.toLowerCase();
   if(k==='g'){ev.preventDefault();previewRsb();return;}
   const idx=['1','2','3','4','5'].indexOf(k);
   if(idx>=0){ev.preventDefault();previewRsb(RSB_MODES[idx]);}
  };
  addEventListener('keydown',onHotKey);

  return()=>{
   stopViewport();
   unsubStatus();
   statusAlive=false;
   clearTimeout(statusTimer);
   clearTimeout(capsuleTimer);
   document.removeEventListener('visibilitychange',onVisStatus);
   offs.forEach(off=>off());
   introTimers.forEach(clearTimeout);
   alive=false;
   clearTimeout(timer);
   clearTimeout(idle);
   cancelAnimationFrame(frame);
   removeEventListener('resize',place);
   removeEventListener('pointermove',move);
   removeEventListener('pointerdown',onHeartTap);
   removeEventListener('deviceorientation',onOrient);
   removeEventListener('pointermove',poke);
   removeEventListener('keydown',onHotKey);
   mind.detach();
   engine.destroy();
  };
 });

 function handleWindowKeydown(e:KeyboardEvent){
  if(e.key!=='Escape'||e.defaultPrevented)return;
  if(skipRsb){e.preventDefault();skipRsb();return;}
  if(capsuleReveal){e.preventDefault();dismissCapsule();return;}
  if(proofMemory){e.preventDefault();proofMemory=null;return;}
  if(beliefTreeOpen){e.preventDefault();beliefTreeOpen=false;closeRoomModal();return;}
  if(capsulesOpen){e.preventDefault();capsulesOpen=false;closeRoomModal();return;}
  if(settings||bring||pro){e.preventDefault();settings=false;bring=false;pro=false;}
 }
</script>

<svelte:head><title>{room.tab==='talk'?'Stara · Talk':room.tab==='connections'?'Stara · Connections':'Stara · Your universe'}</title></svelte:head>
<svelte:window onkeydown={handleWindowKeydown}/>
<canvas class="sky" bind:this={stars} aria-hidden="true"></canvas>
<div class="nebula" aria-hidden="true"></div>
<canvas class="field" class:off={!gpu} bind:this={field} aria-hidden="true"></canvas>

<nav aria-label="Stara" class:hidden={welcome} class:rsb-dim={rsbTakeover} inert={welcome||rsbTakeover}>
 <Menu bind:offRecord/>
 <button class="tab-came" class:calling={unseen.length>0} class:on={room.tab==='came'} aria-current={room.tab==='came'?'page':undefined}
  aria-label={unseen.length?`Universe, ${unseen.length} came back`:'Universe'} onclick={()=>goto({tab:'came'})}>
  {#key ignite}<span class="tab-orb" class:ignite={ignite>0} aria-hidden="true"></span>{/key}
  Universe
  {#if unseen.length}<span class="badge" aria-hidden="true">{unseen.length}</span>{/if}
 </button>
 <button class:on={room.tab==='talk'} aria-current={room.tab==='talk'?'page':undefined} onclick={()=>goto({tab:'talk'})}>Talk</button>
 <button class:on={room.tab==='connections'} aria-current={room.tab==='connections'?'page':undefined} onclick={()=>goto({tab:'connections'})}>Connections</button>
 <button class="gear" class:on={settings} aria-label="Settings" title="Settings" onclick={()=>{settings=!settings;bring=false;pro=false;}}>
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9M4 12h3M11 12h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/><circle cx="9" cy="12" r="2"/></svg>
 </button>
 <span class="live" class:on={linked===true} class:off={linked===false} role="status"
  aria-label={linked===null?'Checking your memory engine':linked?'Your memory engine is connected':'Your memory engine is not answering'}
  title={linked===null?'Checking your memory engine':linked?'Your memory engine is connected':'Your memory engine is not answering'}></span>
</nav>

<!-- Talk stays mounted so a turn in flight keeps its reply while the person looks at Universe. -->
<div class="room talkroom" class:rsb-dim={rsbTakeover} class:intro-fade={introFade} hidden={room.tab!=='talk'||welcome} inert={room.tab!=='talk'||welcome||bring||pro||settings||rsbTakeover}>
 <Talk active={room.tab==='talk'&&!welcome&&!bring&&!pro&&!settings&&!rsbTakeover} {ownerStatus}/>
</div>
{#if bring&&!welcome}<div class="bringroom" role="dialog" aria-modal="true" aria-label="Bring your memories home" transition:fade={{duration:still?0:220}}><button class="x" aria-label="Close" onclick={()=>bring=false}>×</button><div class="roomscroll"><Import onDone={()=>bring=false}/></div></div>{/if}
{#if settings&&!welcome}<div class="bringroom" role="dialog" aria-modal="true" aria-label="Settings" transition:fade={{duration:still?0:220}}><button class="x" aria-label="Close" onclick={()=>settings=false}>×</button><div class="roomscroll"><Settings recording={!offRecord} onDone={()=>settings=false}/></div></div>{/if}
{#if pro&&!welcome}<div class="bringroom" role="dialog" aria-modal="true" aria-label="Salience Pro" transition:fade={{duration:still?0:220}}><button class="x" aria-label="Close" onclick={()=>pro=false}>×</button><div class="roomscroll"><Pro onDone={()=>pro=false}/></div></div>{/if}
{#if welcome}<div class="welcome-shell" class:intro-fade={introFade} out:fade={{duration:still?0:360}}><Onboarding/></div>{/if}

{#if !welcome&&!persona.oriented&&room.tab==='talk'&&!narrow&&!bring&&!pro&&!settings&&!rsbTakeover}<Orientation/>{/if}
{#if room.tab==='came'}
 <div class="room"><Live focusReceipt={room.receiptId} focusMemory={room.memoryId}/></div>
{/if}
{#if room.tab==='connections'&&!welcome}<div class="room"><Connections/></div>{/if}

{#if tag&&room.tab==='talk'&&!rsbTakeover}
 {#key tag.key}
  <button class="cameword" style:left={`${tag.x}px`} style:top={`${tag.y}px`} aria-live="polite"
   onclick={()=>goto({tab:'came',receiptId:tag?.m.receiptId??undefined})}>{tag.text}</button>
 {/key}
{/if}

{#if rsbCinema&&room.tab==='talk'}
 <div class="rsb-cinema-top" class:heads-up={rsbCinema.tone==='heads-up'} role="status" aria-live="polite" aria-label="Stara remembered"
  data-rsb-mode={rsbCinema.mode}
  style:--rsb-glow={rsbCinema.glowHex}
  transition:fade={{duration:320}}>
  <p class="rsb-sky-eyebrow">
   <span class="rsb-sky-star" aria-hidden="true">✦</span>
   <span class="rsb-sky-heading">{rsbCinema.heading}</span>
   {#if skipRsb}
    <span class="rsb-sky-sep" aria-hidden="true">·</span>
    <button class="rsb-sky-skip" type="button" onclick={()=>skipRsb?.()}>continue</button>
   {/if}
  </p>
  <span class="rsb-sky-beam" aria-hidden="true"></span>
  {#if rsbCinema.line}
   <p class="rsb-sky-quote" class:plain={rsbCinema.isWhy}>{rsbCinema.isWhy?rsbCinema.line:`“${rsbCinema.line}”`}</p>
  {/if}
 </div>
{:else if capsuleReveal}
 <div class="rsb-cinema-top capsule-sky" role="status" aria-live="polite" aria-label="Time Capsule Star Unlocked"
  style:--rsb-glow="#6ec2ff" transition:fade={{duration:360}}>
  <p class="rsb-sky-eyebrow">
   <span class="rsb-sky-star" aria-hidden="true">✦</span>
   <span class="rsb-sky-heading">Time capsule unlocked · {capsuleReveal.title}</span>
   <span class="rsb-sky-sep" aria-hidden="true">·</span>
   <button class="rsb-sky-skip" type="button" onclick={dismissCapsule}>continue</button>
  </p>
  <span class="rsb-sky-beam" aria-hidden="true"></span>
  <p class="rsb-sky-quote">“{capsuleReveal.message.slice(0,220)}{capsuleReveal.message.length>220?'…':''}”</p>
 </div>
{/if}

{#if beliefTreeOpen&&!welcome}
 <BeliefTreeModal memories={[...memories.values()]} changes={cachedChanges} initialTopic={beliefTreeTopic} onClose={()=>{beliefTreeOpen=false;closeRoomModal();}}/>
{/if}
{#if capsulesOpen&&!welcome}
 <TimeCapsuleDrawer onClose={()=>{capsulesOpen=false;closeRoomModal();}} onCapsulesChanged={sealed=>{syncCapsulePhysics(sealed);if(!sealed.length)mind.engine?.setKerrState({mass:0,radiusUv:0});}} onDetonate={cap=>{capsulesOpen=false;closeRoomModal();emit('capsuleUnlocked',{id:cap.id,title:cap.title,message:cap.message,unlockedBy:cap.unlockedBy||'Deterministic trigger'});}}/>
{/if}
{#if proofMemory&&!welcome}
 <ProofOfCareModal memory={proofMemory} onClose={()=>proofMemory=null}/>
{/if}

<style>
 :global(html.reduced-motion *){animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}
 :global(html),:global(body){margin:0;background:#04040a;color:#e8e6f4;font:15px/1.6 ui-sans-serif,system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
 .sky{position:fixed;inset:0;width:100vw;height:100vh;z-index:0}
 .field{position:fixed;inset:0;width:100vw;height:100vh;z-index:0;background:#04040a;transition:opacity .32s ease}
 .field.off{opacity:0;pointer-events:none}
 .nebula{position:fixed;inset:0;z-index:0;pointer-events:none;background:
  radial-gradient(ellipse 65% 52% at 76% 20%,#5a24a655,transparent 72%),
  radial-gradient(ellipse 58% 48% at 18% 82%,#38187d4d,transparent 72%)}
 .room{position:fixed;inset:0;width:100%;height:100%;z-index:1;pointer-events:none}
 .room > :global(*){pointer-events:auto}
 .room[hidden]{display:none}
 /* Elevate Talk above nav when header details or AI chooser popover is open so nav never overlaps them. */
 :global(html.talk-overlay-open) .talkroom{z-index:18}

 .bringroom{position:fixed;top:0;right:0;bottom:0;width:min(600px,42vw);z-index:25;box-sizing:border-box;display:flex;flex-direction:column;background:linear-gradient(180deg,#070510f2,#050409f7);backdrop-filter:blur(20px);border-left:1px solid #2e2450}
 .roomscroll{flex:1;min-height:0;overflow-y:auto;padding:12px 40px 40px}
 .bringroom .x{all:unset;flex:none;align-self:flex-end;display:grid;place-items:center;min-width:44px;min-height:44px;margin:10px 14px 0 0;cursor:pointer;font-size:22px;line-height:1;color:#cdb8ff;transition:color .2s,text-shadow .2s}
 .bringroom .x:hover,.bringroom .x:focus-visible{color:#fff;text-shadow:0 0 12px #b48cff}
 @media (max-width:900px){.bringroom{width:100%}.roomscroll{padding:12px 20px 32px}.bringroom .x{margin-right:8px}}

 /* Navigation ribbon */
 nav.hidden{display:none;opacity:0;pointer-events:none}
 nav{transition:opacity .42s ease,filter .42s ease;position:fixed;top:12px;right:calc(var(--panel-w,600px) / 2);transform:translateX(min(50%,calc(var(--panel-w,600px) / 2 - 12px)));z-index:10;display:flex;align-items:center;gap:2px;padding:3px 12px 3px 4px;border-radius:999px;background:linear-gradient(100deg,rgba(24,16,52,.78),rgba(58,38,112,.68) 48%,rgba(24,16,52,.78));border:1px solid #b9a3ff30;backdrop-filter:blur(20px) saturate(1.3);box-shadow:0 6px 32px rgba(4,4,10,.55),inset 0 1px 0 #ffffff14}
 nav .gear{min-width:44px;min-height:40px;justify-content:center;padding:0 10px}
 nav .gear svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 4px #b48cff66)}
 nav .gear:hover svg,nav .gear.on svg{filter:drop-shadow(0 0 7px #d9c6ff)}
 nav .live{width:7px;height:7px;margin-left:6px;border-radius:50%;background:#77729a}
 nav .live.on{background:#6ff3d6;box-shadow:0 0 10px #6ff3d6}
 nav .live.off{background:#ff9b8a;box-shadow:0 0 10px #ff9b8a}
 nav button{all:unset;cursor:pointer;position:relative;display:flex;align-items:center;min-height:40px;padding:0 14px;border-radius:999px;font:600 12.5px ui-sans-serif,system-ui;color:#b5b0cd;white-space:nowrap;box-sizing:border-box}
 nav button:hover,nav button:focus-visible{color:#fff}
 nav button.on{color:#fff;background:radial-gradient(ellipse at 50% 120%,#b48cff4d,transparent 70%);text-shadow:0 0 12px #d9c6ff}
 nav button.on::after{content:'';position:absolute;left:22%;right:22%;bottom:4px;height:2px;border-radius:2px;background:linear-gradient(90deg,transparent,#e2d6ff,transparent);box-shadow:0 0 8px #c69aff}

 .tab-orb{display:inline-block;width:10px;height:10px;margin-right:8px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff 0,#b48cff 45%,#3a2470 100%);box-shadow:0 0 8px #b48cff99}
 .calling{color:#ffe2a8!important;text-shadow:0 0 14px #ffd58a}
 .calling .tab-orb{background:radial-gradient(circle at 35% 30%,#fff 0,#ffd58a 45%,#7a5418 100%);box-shadow:0 0 12px #ffd58a}
 .tab-orb.ignite{animation:ignite .6s cubic-bezier(.2,.7,.1,1)}
 @keyframes ignite{40%{transform:scale(1.8);box-shadow:0 0 26px #ffd58a,0 0 60px #ffb04a88}}
 .badge{margin-left:8px;color:#ffd58a;font:700 10px/16px ui-monospace,Menlo,monospace;text-shadow:0 0 10px #ffb04a;animation:pop .3s cubic-bezier(.3,1.6,.5,1)}
 @keyframes pop{from{transform:scale(0)}}

 /* Gleaming 4-point celestial diffraction stars traveling between field and chat */
 :global(.flight){position:fixed;left:0;top:0;z-index:40;pointer-events:none;will-change:transform;clip-path:polygon(50% 0%,60% 40%,100% 50%,60% 60%,50% 100%,40% 60%,0% 50%,40% 40%)}
 :global(.flight.gold){background:radial-gradient(circle,#fff 0,#ffe8ad 38%,#ffb04a 100%);filter:drop-shadow(0 0 8px #ffd58a) drop-shadow(0 0 20px #ffb04a)}
 :global(.flight.violet){background:radial-gradient(circle,#fff 0,#f6c8e4 38%,#d875a8 100%);filter:drop-shadow(0 0 8px #f6b8dc) drop-shadow(0 0 18px #c8649a)}
 :global(.flight.teal){background:radial-gradient(circle,#fff 0,#8ff9e2 38%,#2bc4a8 100%);filter:drop-shadow(0 0 8px #6ff3d6) drop-shadow(0 0 18px #2bc4a8)}
 :global(.flight.ghost){border-radius:50%;clip-path:none;filter:blur(2px)}
 :global(.flight-label){position:fixed;left:0;top:0;z-index:41;pointer-events:none;white-space:nowrap;font:600 11.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;color:#ffe7b5;text-shadow:0 0 12px #ffb04a,0 0 2px #000;will-change:transform,opacity}

 /* Gentle non-blocking 1.1s fade-in for brand-new sessions */
 .intro-fade{animation:gentleIntroFade 1.1s cubic-bezier(.22,1,.36,1) both}
 @keyframes gentleIntroFade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}

 /* Subtle side-sky whisper for Tier 1 recalls */
 .cameword{all:unset;position:fixed;z-index:6;transform:translate(-50%,-50%);padding:8px 12px;color:#ffe2a8;font:500 12.5px ui-sans-serif,system-ui,sans-serif;letter-spacing:.03em;text-shadow:0 0 14px #ffb04a,0 1px 6px #000;cursor:pointer;animation:wordin .45s cubic-bezier(.2,.7,.2,1) both}
 .cameword:hover,.cameword:focus-visible{color:#fff3d6;text-shadow:0 0 20px #ffb04a}
 @keyframes wordin{from{opacity:0;transform:translate(-50%,-34%) scale(.94)}}

 @media(max-width:767px){
  :global(html){height:100%;overflow:hidden;overscroll-behavior:none}
  :global(body){position:fixed;inset:0;width:100%;height:100%;overflow:hidden;overscroll-behavior:none}
  :global(#app){position:fixed;inset:0;width:100%;height:100%;overflow:hidden;overscroll-behavior:none}
  .field,.sky,.nebula{top:var(--view-top,0px);bottom:auto;height:100vh;height:100lvh}
  nav{top:calc(var(--view-top,0px) + 6px);max-width:calc(100vw - 12px);box-sizing:border-box;padding:2px 8px 2px 2px}
  nav button{min-height:44px;padding:0 10px;font-size:12px}
  nav :global(.trigger){min-width:44px;min-height:44px;padding:0 8px}
  nav .gear{min-width:44px;min-height:44px;padding:0 8px}
  nav .live{margin-left:4px}
  .bringroom{top:var(--view-top,0px);bottom:auto;height:var(--view-h,100dvh)}
 }

 :global(.flight.ghost.tail){filter:blur(3px)}
 :global(.flight-flash),:global(.flight-ring),:global(.flight-spark){position:fixed;left:0;top:0;z-index:41;border-radius:50%;pointer-events:none;will-change:transform,opacity}
 :global(.flight-flash.gold){background:radial-gradient(circle,#fff 0,#ffe7b0 25%,#ffb04a88 50%,#ffb04a00 72%);mix-blend-mode:screen}
 :global(.flight-ring.gold){border:2px solid #ffd58a;box-shadow:0 0 18px #ffb04a,inset 0 0 12px #ffd58a88}
 :global(.flight-spark.gold){background:#fff3d6;box-shadow:0 0 8px #ffd58a,0 0 16px #ffb04a}
 :global(.flight-flash.violet),:global(.flight-flash.teal){background:radial-gradient(circle,#fff 0,#d9c6ff88 40%,#8a5cff00 72%);mix-blend-mode:screen}
 :global(.flight-ring.violet),:global(.flight-ring.teal){border:2px solid #c9b0ff;box-shadow:0 0 14px #8a5cff}
 :global(.flight-spark.violet),:global(.flight-spark.teal){background:#efe8ff;box-shadow:0 0 8px #b48cff}
 @media (prefers-reduced-motion:reduce){.cameword,.calling,.badge,.tab-orb.ignite,.intro-fade{animation:none}}

 /* Soft chiaroscuro veil during Tier 2 ('remembered') opening — never a harsh blackout */
 .talkroom,.room{transition:opacity .52s cubic-bezier(.22,1,.36,1),transform .52s cubic-bezier(.22,1,.36,1),filter .52s cubic-bezier(.22,1,.36,1)}
 .talkroom.rsb-dim{opacity:0.14;filter:blur(3px);transform:translateX(14px);pointer-events:none}
 nav.rsb-dim{opacity:0.22;filter:blur(2px);pointer-events:none}

 /* Pure two-line emotional sky reveal: zero boxes, zero telemetry, zero receipt hashes */
 .rsb-cinema-top{position:fixed;top:max(22px,6.5vh);left:50%;transform:translateX(-50%);z-index:36;width:min(580px,calc(100vw - 36px));display:grid;justify-items:center;gap:8px;text-align:center;pointer-events:none;animation:skyRise .55s cubic-bezier(.16,1,.3,1) both}
 .rsb-sky-eyebrow{margin:0;display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;font:500 13px/1.4 ui-sans-serif,system-ui,-apple-system,sans-serif;letter-spacing:.04em;color:#fff7e6;text-shadow:0 1px 12px #000,0 0 20px var(--rsb-glow,#ffd58a)}
 .rsb-cinema-top.heads-up .rsb-sky-eyebrow{color:#ffefd2}
 .rsb-sky-star{color:var(--rsb-glow,#ffe2a8);text-shadow:0 0 14px var(--rsb-glow,#ffb04a),0 0 26px var(--rsb-glow,#ff8c00)}
 .rsb-sky-heading{color:#fff;font-weight:600}
 .rsb-sky-sep{color:#ffffff44}
 .rsb-sky-skip{all:unset;pointer-events:auto;cursor:pointer;padding:6px 8px;margin:-6px -4px;font-size:12px;color:#e4daf7cc;text-decoration:underline;text-decoration-color:#ffffff38;text-underline-offset:3px;transition:color .2s,text-shadow .2s}
 .rsb-sky-skip:hover,.rsb-sky-skip:focus-visible{color:#fff;text-shadow:0 0 12px var(--rsb-glow,#ffd58a)}
 .rsb-sky-beam{display:block;width:min(220px,56vw);height:1px;background:linear-gradient(90deg,transparent,var(--rsb-glow,#ffd58a) 50%,transparent);box-shadow:0 0 14px var(--rsb-glow,#ffb04a);animation:beamOpen .75s cubic-bezier(.16,1,.3,1) both}
 .rsb-sky-quote{margin:0;max-width:520px;color:#fffaf0;font:italic 400 clamp(15.5px,2vw,18.5px)/1.5 'Iowan Old Style','Palatino Linotype',Georgia,serif;letter-spacing:.005em;text-shadow:0 2px 18px #000,0 0 28px color-mix(in srgb,var(--rsb-glow,#ffd58a) 38%,transparent);display:-webkit-box;line-clamp:2;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
 .rsb-sky-quote.plain{font-style:normal}
 @keyframes skyRise{from{opacity:0;transform:translate(-50%,-8px);filter:blur(4px)}to{opacity:1;transform:translate(-50%,0);filter:none}}
 @keyframes beamOpen{from{transform:scaleX(0);opacity:0}to{transform:scaleX(1);opacity:1}}
</style>
