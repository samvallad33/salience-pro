<script lang="ts">
 // The app's home, one place in two rooms. Talk sits on glass over the Engram
 // Field: the user's own memories as light around a beating heart. What came
 // back holds every raise from any AI, with what to do about it. Light carries
 // every real event between them; nothing here is staged or simulated.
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
 import {owner,type OwnerMemory} from './lib/desktop/runtime';
 import {changes,score,isHandle,type Change} from './lib/rsb';
 import {machine} from './lib/universe';
 import {MindEngine} from './lib/mind/engine';
 import {followViewport} from './lib/mind/viewport';
 import {fly,burst,rsbSwarm} from './lib/mind/flight';
 import {captureSupported,captureCinemaClip} from './lib/mind/capture';
 import {openGuardianOrb} from './lib/mind/guardian-orb';
 import {deriveKerrSingularity} from './lib/mind/kerr-composite';
 import {listTimeCapsules,evaluateTimeCapsules} from './lib/web/time-capsules';
 import {previewDraft} from './lib/web/reflex-preview';
 import {selectRsbScene,rsbImportanceOf,playRsbSceneAudio,primeRsbAudio,RSB_SCENE_META,RSB_MODES,RSB_TIMING,type RsbSceneMode} from './lib/mind/rsb-director';
 import {mind,asField,panelLeft,NARROW,on,emit,cache,memories,seedSeen,pruneSeen,isSeen,markSeen,tabAnchor,isTalkSave,type CameBackMoment} from './lib/mind/bus';

 type Room={tab:'talk'|'came'|'connections';receiptId?:string;memoryId?:string};
 // First open (or ?onboard=1): meet Vestige and the companion before Talk.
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
 // Whether this device's Vestige answers, read from the owner every few seconds: the ribbon's status light.
 let linked=$state<boolean|null>(null);
 $effect(()=>{
  let alive=true;let timer:ReturnType<typeof setTimeout>;
  const check=()=>owner.status().then(s=>{if(alive)linked=s.connected;}).catch(()=>{if(alive)linked=false;}).finally(()=>{if(alive)timer=setTimeout(check,8000);});
  void check();
  return()=>{alive=false;clearTimeout(timer);};
 });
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
 let capsuleReveal=$state<{id:string;title:string;message:string;unlockedBy:string}|null>(null);
 let cachedChanges=$state<Change[]>([]);
 // 7.2s "Welcome to STARA" Introduction Scene: 'beats' (pink heartbeats) -> 'gold' (pink->gold + universe shines + "Welcome to STARA") -> 'morph' (transforms directly into first page!) -> null.
 let introPhase=$state<'beats'|'gold'|'morph'|null>(null);
 let introTimers:ReturnType<typeof setTimeout>[]=[];
 function finishIntroNow(){
  introTimers.forEach(clearTimeout);introTimers=[];
  mind.engine?.skipIntroScene();
  introPhase='morph';
  setTimeout(()=>{if(introPhase==='morph')introPhase=null;},1100);
 }
 function launchIntro(){
  if(still)return;
  introTimers.forEach(clearTimeout);introTimers=[];
  introPhase='beats';
  mind.engine?.startIntroScene(7.2);
  introTimers.push(setTimeout(()=>{
   introPhase='gold';
   primeRsbAudio();
   playRsbSceneAudio('eureka');
   const h=mind.engine?.heart();
   if(h)burst({x:h.x,y:h.y,r:Math.max(28,h.r*0.42)},'gold','big');
  },2050));
  introTimers.push(setTimeout(()=>{introPhase='morph';},5300));
  introTimers.push(setTimeout(()=>{introPhase=null;},7200));
 }
 const introHold=$derived(introPhase==='beats'||introPhase==='gold');
 const introMorph=$derived(introPhase==='morph');
 // The small gold words of a moment ("✦ Tessa came back"), sitting on the orb until its light flies.
 let tag=$state<{key:number;m:CameBackMoment;text:string;x:number;y:number}|null>(null);
 let rsbCinema=$state<{key:number;memoryId:string;entity:string;quote:string;rsbType:string;mode:RsbSceneMode;sceneLabel:string;glowHex:string;borderHex:string;oldScore:number;newScore:number;receiptId:string}|null>(null);
 // 5-second center-stage RSB takeover: small glowing card at TOP, Heart dead-center, orbs flying everywhere.
 let rsbTakeover=$state(false);
 let skipRsb=$state<(()=>void)|null>(null);
 let capturing=$state(false);
 async function recordCinema(modeName:string,durationMs=4500){
  if(capturing||!field||!captureSupported())return;
  capturing=true;
  try{await captureCinemaClip(field,durationMs,`stara-${modeName}`);}
  catch{/* user cancelled or codec unavailable */}
  finally{capturing=false;}
 }
 // Smart 45s cooldown: first RSB ignition (and high-surge / preview) gets full 5.0s IMAX takeover;
 // subsequent rapid ignitions within 45s run a snappy 1.8s top-card + heart pulse so chat is never held hostage.
 let lastFullRsbAt=0;
 let lastFullRsbMode:RsbSceneMode|null=null;
 let recentRsbModes:RsbSceneMode[]=[];
 const still=$derived(motion.reduced);
 $effect(()=>{const reduced=still;document.documentElement.classList.toggle('reduced-motion',reduced);mind.engine?.setReduced(reduced);if(reduced)mind.engine?.setKerrState({mass:0,radiusUv:0});});
 function syncCapsulePhysics(sealed:{id:string}[]){
  mind.engine?.setCapsuleStars(sealed);
  if(still){mind.engine?.setKerrState({mass:0,radiusUv:0});return;}
  if(sealed.length>0){
   mind.engine?.setKerrState(deriveKerrSingularity({unspokenCount:Math.max(5,sealed.length+4),conflictWeight:Math.min(0.65,0.2+sealed.length*0.14),anchorUv:[0.28,0.44]}));
  }
 }
 const wait=(ms:number)=>new Promise(r=>setTimeout(r,ms));
 const keyOf=(c:{receiptId:string|null;memoryId:string;triggerId:string})=>c.receiptId??`${c.memoryId}:${c.triggerId}`;
 const pretty=(tag:string)=>tag.includes(':')?tag.slice(tag.indexOf(':')+1):tag;
 // Stara's handle joins a raise she picked and names nobody, so her moments say "A memory came back".
 const came=(tag:string)=>isHandle(tag)?'A memory':pretty(tag);

 function goto(next:Room){
  const active=document.activeElement;
  if(active instanceof HTMLElement&&active.matches('textarea,input,[contenteditable="true"]'))active.blur();
  room=next;
  if(next.tab==='came'&&unseen.length){markSeen(unseen);unseen=[];}
 }
 // One universe: changing room moves the camera, the sky never goes away.
 // (The room is read first: an optional call skips its argument while the engine is still loading.)
 $effect(()=>{const r=room.tab==='talk'?'talk':room.tab==='connections'?'overview':'universe';mind.engine?.setRoom(r);});

 function boostsOf(rows:Change[]){
  const b=new Map<string,number>();
  for(const c of rows)if(c.direction==='raise'&&c.before&&c.after)b.set(c.memoryId,Math.min(1,(b.get(c.memoryId)??0)+(c.after-c.before)/c.before));
  return b;
 }
 const lookup=async(id:string)=>memories.get(id)??await owner.memory(id).then(m=>{cache([m]);return m;}).catch(()=>null);

 // ---------- the moment runner: one came-back at a time ----------
 const queue:CameBackMoment[]=[];
 let running=false;
 /** Another AI's save brought things back: the chat says so in one quiet line per save, however many came back. */
 async function announce(cs:Change[]){
  const ids=[...new Set(cs.map(c=>c.memoryId))];
  const trigger=await lookup(cs[0].triggerId);
  const who=trigger?.source||'Another AI';
  let text=`${who}'s save brought back ${ids.length} memories${isHandle(cs[0].entity)?'':` about ${pretty(cs[0].entity)}`}`;
  if(ids.length===1){const what=(await lookup(ids[0]))?.content??ids[0];text=`${who}'s save brought back "${what.length>60?what.slice(0,59)+'…':what}"`;}
  emit('event',{kind:'raised',text,memoryId:ids[0],receiptId:cs[0].receiptId??undefined});
 }
 function dock(m:CameBackMoment){
  if(memories.get(m.memoryId)?.importInvalidated||memories.get(m.triggerId)?.importInvalidated)return;
  const k=keyOf(m);
  if(room.tab==='came'){markSeen([k]);emit('arrival',m);return;}
  if(!unseen.includes(k))unseen=[...unseen,k];
  ignite++;
 }
 async function play(m:CameBackMoment){
  const [old,trigger]=await Promise.all([m.old??lookup(m.memoryId),m.trigger??lookup(m.triggerId)]);
  if(old?.importInvalidated||trigger?.importInvalidated||memories.get(m.memoryId)?.importInvalidated||memories.get(m.triggerId)?.importInvalidated)return;
  const e=mind.engine;
  if(old)e?.place(asField(old));
  const key=Date.now();
  const talk=room.tab==='talk';
  // No field to play in (no WebGPU, hidden window, reduced motion, a narrow Talk): no swell and
  // no flight; the light settles in gold and the moment still reaches the tab or the overview.
  if(!e||document.hidden||still){
   if(trigger&&m.source==='other')e?.place(asField(trigger));
   e?.settle(m.memoryId);
   // Moment words belong on the sky beside the chat, never over Talk's header (Sam, 2026-10-24).
   const left=panelLeft();
   if(talk&&left>0){tag={key,m,text:`✦ ${came(m.entity)} came back`,x:left/2,y:Math.round(innerHeight*0.22)};setTimeout(()=>{if(tag?.key===key)tag=null;},3000);}
   dock(m);
   return;
  }
  if(m.source==='other'&&trigger){e.comet(asField(trigger));await wait(1100);}
  if(memories.get(m.memoryId)?.importInvalidated||memories.get(m.triggerId)?.importInvalidated)return;
  e.swell(m.memoryId,m.entity);
  await wait(700);
  // In the overview the words are already on the page: the light goes to its hero orb instead.
  if(room.tab==='came'){
   await wait(1500);
   const from=e.release(m.memoryId);
   const hero=()=>{const r=document.querySelector('.horb')?.getBoundingClientRect();return r?{x:r.left+r.width/2,y:r.top+r.height/2,r:r.width/2}:tabAnchor();};
   // A shooting star that dives down onto the hero orb and lands with a burst.
   if(from)await fly({from,to:hero,tone:'gold',duration:1400,impact:'big',
    via:(f,t)=>[{x:f.x+(t.x-f.x)*0.15,y:Math.min(f.y,t.y)-120},{x:t.x+(f.x-t.x)*0.35,y:t.y-160}]});
   dock(m);
   return;
  }
  const words=`✦ ${came(m.entity)} came back`;
  const quoteText=old?.content||"";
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
  const rsbType=old?.tags?.find(t=>t.startsWith("rsb:")&&!t.startsWith("rsb:mode="))?.slice(4)||meta.label;
  const nowMs=Date.now();
  const isHighSurge=Boolean(m.before&&m.after&&m.before>0&&m.after/m.before>=1.5);
  const fullTakeover=Boolean(m.previewMode)||lastFullRsbAt===0||mode!==lastFullRsbMode||(nowMs-lastFullRsbAt>=RSB_TIMING.cooldownMs)||(isHighSurge&&mode==='alert');

  rsbCinema={
   key,memoryId:m.memoryId,entity:came(m.entity),quote:quoteText,rsbType,mode,
   sceneLabel:meta.label,glowHex:meta.glowHex,borderHex:meta.borderHex,
   oldScore:m.before??1,newScore:m.after??1.5,receiptId:m.receiptId||"",
  };

  if(!fullTakeover){
   // Smart cooldown active (<45s): snappy 1.8s glowing top-card + Heart pulse without blocking Talk!
   e.thread('heart',{id:m.memoryId},'gold',1.7,0.5);
   const spot=e.where(m.memoryId);
   if(spot)tag={key,m,text:words,x:spot.x,y:spot.y-spot.r-26};
   await wait(RSB_TIMING.quickMs);
   const from=e.release(m.memoryId);
   if(tag?.key===key)tag=null;
   if(rsbCinema?.key===key)rsbCinema=null;
   if(from)await fly({from,to:()=>tabAnchor(),tone:'gold',duration:900,impact:'big',label:words,
    via:(f,t)=>[{x:f.x,y:Math.max(4,t.y-32)},{x:t.x-70,y:Math.max(4,t.y-32)}]});
   dock(m);
   return;
  }

  if(!m.previewMode){lastFullRsbAt=nowMs;lastFullRsbMode=mode;}
  // ── 5-SECOND CENTER-STAGE RSB SCENE (FRAMELESS CELESTIAL SKY WORDS + HEART DEAD-CENTER + FLYING ORBS) ──
  rsbTakeover=true;
  if(mode==='alert'){
   e.setEmotionalPhase('viscoelastic');
   if(!still)e.setKerrState(deriveKerrSingularity({unspokenCount:8,conflictWeight:0.85,isAlertMode:true,anchorUv:[0.34,0.46]}));
  }else{
   e.setEmotionalPhase('liquid');
  }
  e.startRsbScene({mode,importance,durationSec:RSB_TIMING.totalSec});
  const stopAudio=playRsbSceneAudio(mode);
  const peerMems=[...memories.values()].filter(x=>!x.supersededBy&&x.id!==m.memoryId&&x.tags?.includes(m.entity)).slice(0,3);
  const clipWhisper=(s:string)=>s.length>42?`${s.slice(0,41)}…`:s;
  const starWhispers:string[]=[
   `✦ ${came(m.entity)}`,
   ...(quoteText?[`“${clipWhisper(quoteText)}”`]:[]),
   ...peerMems.map(pm=>`“${clipWhisper(pm.content)}”`),
   meta.label.toLowerCase(),
  ].filter(Boolean);
  const stopSwarm=rsbSwarm(()=>e.heart(),mode,3650,starWhispers);
  const sceneTimers:ReturnType<typeof setTimeout>[]=[];
  let skipped=false;
  const finishWait=new Promise<void>(resolve=>{
   skipRsb=()=>{skipped=true;resolve();};
   sceneTimers.push(setTimeout(resolve,Math.round(RSB_TIMING.cardHoldEnd*1000)));
  });
  // IGNITION right at 1.35s (after the 300ms dead-air freeze): warm Heart pulse + golden threads radiate smoothly.
  const detMs=Math.round(RSB_TIMING.detonateAt*1000);
  sceneTimers.push(setTimeout(()=>{
   if(skipped)return;
   if(mode==='alert')e.triggerSupersedesShatter(0.92);
   const h=e.heart();
   burst({x:h.x,y:h.y,r:Math.max(24,h.r*0.36)},'gold','small');
   e.thread('heart',{id:m.memoryId},'gold',2.2,0.5);
   const w=innerWidth,vh=innerHeight;
   e.thread('heart',[w*0.14,vh*0.26],'gold',1.4,0.6);
   e.thread('heart',[w*0.86,vh*0.28],meta.secondaryTone,1.4,0.6);
   const spot=e.where(m.memoryId);
   if(spot)tag={key,m,text:words,x:spot.x,y:spot.y-spot.r-26};
  },detMs));
  // Gentle secondary shimmer at 2.45s
  sceneTimers.push(setTimeout(()=>{
   if(skipped)return;
   const w=innerWidth,vh=innerHeight;
   e.thread('heart',[w*0.18,vh*0.76],meta.secondaryTone,1.3,0.6);
   e.thread('heart',[w*0.82,vh*0.74],'gold',1.3,0.6);
  },detMs+1100));

  await finishWait;
  skipRsb=null;
  sceneTimers.forEach(clearTimeout);
  stopSwarm();
  if(skipped)stopAudio();
  e.endRsbScene();
  if(mode==='alert'){
   e.setEmotionalPhase('liquid');
   const sealed=listTimeCapsules().filter(c=>c.status==='sealed');
   if(sealed.length&&!still)syncCapsulePhysics(sealed);else e.setKerrState({mass:0,radiusUv:0});
  }
  const from=e.release(m.memoryId);
  if(tag?.key===key)tag=null;
  if(rsbCinema?.key===key)rsbCinema=null;
  rsbTakeover=false;
  // The recalled golden crystal orb launches into the Universe tab as Talk glides back in.
  if(from&&!skipped)await fly({from,to:()=>tabAnchor(),tone:'gold',duration:1100,impact:'big',label:words,
   via:(f,t)=>[{x:f.x,y:Math.max(4,t.y-32)},{x:t.x-70,y:Math.max(4,t.y-32)}]});
  dock(m);
 }
 let playing:CameBackMoment|null=null;
 async function run(){
  if(running)return;
  running=true;
  while(queue.length){playing=queue.shift()!;await play(playing);playing=null;await wait(600);}
  running=false;
 }
 /** A raise that does not get its own moment: its light settles in gold and the tab counts it. */
 function quiet(m:CameBackMoment){
  if(memories.get(m.memoryId)?.importInvalidated||memories.get(m.triggerId)?.importInvalidated)return;
  const t=memories.get(m.triggerId);
  if(t&&m.source==='other')mind.engine?.place(asField(t));
  const o=memories.get(m.memoryId);
  if(o)mind.engine?.place(asField(o));
  mind.engine?.settle(m.memoryId);
  dock(m);
 }
 onMount(()=>{
  if(__WEB__){
   void import('./lib/web/instant').then(m=>m.prepareInstant()).catch(()=>{});
   void import('./lib/web/h2sk').then(m=>m.prepareH2sk()).catch(()=>{});
   void Promise.all([import('./lib/web/model'),import('./lib/web/local-model'),import('./lib/web/qwen')]).then(([model,library,runtime])=>{
    if(model.isLocalModel()&&!model.isQuoteMode()&&library.activeModelId()===library.DEFAULT_MODEL.id)void runtime.loadQwen().catch(()=>{});
   });
  }
  const stopViewport=followViewport(document.documentElement,window,composing=>mind.engine?.setImmersiveTyping(composing));
  // hardcode-scan: protocol (UI event bus subscriptions)
  const offs=[
   on('offRecord',v=>{offRecord=v;}),
   on('cameBack',m=>{
    // One save gets one moment, however many memories it brought back; the rest settle quietly.
    if(playing?.triggerId===m.triggerId||queue.some(q=>q.triggerId===m.triggerId)){quiet(m);return;}
    queue.push(m);
    // A storm of saves (another AI bulk-saving) plays the newest; the rest go straight to the tab.
    if(queue.length>3)for(const skipped of queue.splice(0,queue.length-1))quiet(skipped);
    void run();
   }),
   on('goto',r=>goto(r)),
   on('bring',()=>{bring=true;settings=false;}),
   on('pro',()=>{pro=true;bring=false;settings=false;}),
   on('settings',()=>{settings=true;bring=false;pro=false;}),
   // History moved in: one light on the tab and the new orbs in the sky, never a flight per memory.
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
    void recordCinema(mode,4600);
    queue.push({...m,previewMode:mode});
    void run();
   }),
   on('proofOfCare',m=>{proofMemory=m;beliefTreeOpen=false;capsulesOpen=false;}),
   on('beliefTree',topic=>{beliefTreeTopic=topic;beliefTreeOpen=true;proofMemory=null;capsulesOpen=false;}),
   on('capsules',()=>{capsulesOpen=true;proofMemory=null;beliefTreeOpen=false;}),
   on('capsuleUnlocked',cap=>{
    capsuleReveal=cap;
    const rem=listTimeCapsules().filter(c=>c.status==='sealed');
    syncCapsulePhysics(rem);
    if(!rem.length)mind.engine?.setKerrState({mass:0,radiusUv:0});
    mind.engine?.triggerSupersedesShatter(0.75);
    mind.engine?.tapHeart();
    primeRsbAudio();
    playRsbSceneAudio('timebridge');
    const h=mind.engine?.heart();
    if(h)burst({x:h.x,y:h.y,r:Math.max(26,h.r*0.42)},'gold','big');
    setTimeout(()=>{if(capsuleReveal?.id===cap.id)capsuleReveal=null;},9500);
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

  // The Engram Field: raw WebGPU (with WebGL2 fallback). Without it, a quiet starfield stays and every moment still reaches the tab.
  const engine=new MindEngine(field,{reduced:still});
  void engine.ok.then(async ok=>{
   if(!ok){gpu=false;frame=requestAnimationFrame(draw);return;}
   document.documentElement.classList.add('gpu');
   mind.attach(engine);place();engine.setImmersiveTyping(document.documentElement.classList.contains('composing'));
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
   if(params.get('nointro')!=='1'&&(params.get('intro')==='1'||!introSeen)){
    try{sessionStorage.setItem('stara.intro.v2','1');}catch{/* private mode */}
    launchIntro();
   }
   // Welcome back: what came back while the person was away wears gold and is waiting on the tab.
   seedSeen(raises.map(keyOf));
   const away=raises.filter(c=>!isSeen(keyOf(c)));
   if(away.length){
    unseen=away.map(keyOf);
    setTimeout(()=>engine.flare(away.map(c=>c.memoryId)),2600);
    emit('event',{kind:'away',text:`${away.length} ${away.length===1?'memory':'memories'} came back while you were away`});
   }
  });

  // Field → chat: the orb under the cursor shows in the chat; a click pins it there.
  let hover:string|null=null;
  const move=(e:PointerEvent)=>{
   // In Your universe the whole sky answers the cursor; in Talk only the open side beside the chat.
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
    if(!mind.busy){
     const [r,f]=await Promise.all([owner.receipts(),owner.field()]);
     const rows=changes(r.receipts);
     cache(f.memories);
     pruneSeen(rows.map(keyOf));
     // Raises Talk already played are skipped; a Talk save whose reply failed still plays, as Talk's, never as another AI's.
     const fresh=knownReceipts?rows.filter(c=>c.direction==='raise'&&!knownReceipts!.has(keyOf(c))&&!mind.isOwn(c.triggerId)).reverse():[];
     const triggers=new Set(fresh.map(c=>c.triggerId));
     const at=(m:OwnerMemory)=>Date.parse(m.createdAt)||0;
     if(knownMemories){
      // A plain save from another AI: teal light in from the edge, and a quiet line in the chat.
      // Only memories newer than any seen before count, so the newest-200 window shifting never announces an old one.
      // The gate's own receipts are bookkeeping, never something to tell the person about.
      for(const m of f.memories.filter(m=>!knownMemories!.has(m.id)&&at(m)>newestAt&&!isTalkSave(m.id)&&!triggers.has(m.id)&&!machine(m)).slice(0,3).reverse()){
       if(room.tab==='talk')mind.engine?.comet(asField(m));else mind.engine?.place(asField(m));
       emit('event',{kind:'other',text:`${m.source||'Another AI'} just remembered: ${((t:string)=>t.length>90?t.slice(0,89)+'…':t)(voice(m.content,persona.user))}`,memoryId:m.id});
      }
     }
     const bySave=new Map<string,Change[]>();
     for(const c of fresh)if(!isTalkSave(c.triggerId))bySave.set(c.triggerId,[...(bySave.get(c.triggerId)??[]),c]);
     for(const cs of bySave.values())void announce(cs);
     for(const c of fresh)emit('cameBack',{memoryId:c.memoryId,triggerId:c.triggerId,entity:c.entity,before:c.before,after:c.after,receiptId:c.receiptId,source:isTalkSave(c.triggerId)?'talk':'other'});
     if(knownReceipts)mind.engine?.setBoosts(boostsOf(rows));
     knownReceipts=new Set(rows.map(keyOf));
     knownMemories=new Set(f.memories.map(m=>m.id));
     newestAt=Math.max(newestAt,...f.memories.map(at));
    }
   }catch{/* owner offline: the rooms say so */}
   if(alive)timer=setTimeout(watch,4000);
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
   emit('cameBack',{memoryId:id,triggerId:`preview-trig-${Date.now()}`,entity,before:1.0,after:1.5,receiptId:`eff-${mode}`,source:'talk',old:mem,previewMode:mode});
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
  return()=>{stopViewport();offs.forEach(off=>off());introTimers.forEach(clearTimeout);alive=false;clearTimeout(timer);clearTimeout(idle);cancelAnimationFrame(frame);removeEventListener('resize',place);removeEventListener('pointermove',move);removeEventListener('pointerdown',onHeartTap);removeEventListener('deviceorientation',onOrient);removeEventListener('pointermove',poke);removeEventListener('keydown',onHotKey);mind.detach();engine.destroy();};
 });
</script>

<svelte:head><title>{room.tab==='talk'?'Stara · Talk':room.tab==='connections'?'Stara · Connections':'Stara · Your universe'}</title></svelte:head>
<svelte:window onkeydown={e=>{if(e.key==='Escape'&&!e.defaultPrevented){if(skipRsb){e.preventDefault();skipRsb();return;}if(settings||bring||pro){e.preventDefault();settings=false;bring=false;pro=false;}}}}/>
<canvas class="sky" bind:this={stars} aria-hidden="true"></canvas>
<div class="nebula" aria-hidden="true"></div>
<canvas class="field" class:off={!gpu} bind:this={field} aria-hidden="true"></canvas>

<nav aria-label="Vestige" class:hidden={welcome} class:rsb-dim={rsbTakeover||introPhase==='beats'||introPhase==='gold'} inert={welcome||rsbTakeover||introPhase==='beats'||introPhase==='gold'}>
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
  aria-label={linked===null?'Checking your Vestige':linked?'Your Vestige is connected':'Your Vestige is not answering'}
  title={linked===null?'Checking your Vestige':linked?'Your Vestige is connected':'Your Vestige is not answering'}></span>
</nav>

<!-- Talk stays mounted so a turn in flight keeps its reply while the person looks at What came back. -->
<div class="room talkroom" class:rsb-dim={rsbTakeover} class:intro-hold={introHold} class:intro-morph={introMorph} hidden={room.tab!=='talk'||welcome} inert={room.tab!=='talk'||welcome||bring||pro||settings||rsbTakeover||introHold}><Talk active={room.tab==='talk'&&!welcome&&!bring&&!pro&&!settings&&!rsbTakeover&&!introPhase}/></div>
{#if bring&&!welcome}<div class="bringroom" role="dialog" aria-modal="true" aria-label="Bring your memories home" transition:fade={{duration:still?0:220}}><button class="x" aria-label="Close" onclick={()=>bring=false}>×</button><div class="roomscroll"><Import onDone={()=>bring=false}/></div></div>{/if}
 {#if settings&&!welcome}<div class="bringroom" role="dialog" aria-modal="true" aria-label="Settings" transition:fade={{duration:still?0:220}}><button class="x" aria-label="Close" onclick={()=>settings=false}>×</button><div class="roomscroll"><Settings recording={!offRecord} onDone={()=>settings=false}/></div></div>{/if}
 {#if pro&&!welcome}<div class="bringroom" role="dialog" aria-modal="true" aria-label="Salience Pro" transition:fade={{duration:still?0:220}}><button class="x" aria-label="Close" onclick={()=>pro=false}>×</button><div class="roomscroll"><Pro onDone={()=>pro=false}/></div></div>{/if}
{#if welcome}<div class="welcome-shell" class:intro-hold={introHold} class:intro-morph={introMorph} out:fade={{duration:still?0:400}}><Onboarding/></div>{/if}

{#if introPhase}
 <div class="intro-sky" class:gold={introPhase==='gold'} class:morph={introPhase==='morph'} role="status" aria-live="polite">
  <p class="intro-title"><span class="intro-star" aria-hidden="true">✦</span> Welcome to STARA</p>
  <span class="intro-beam" aria-hidden="true"></span>
  {#if introPhase!=='morph'}
   <button type="button" class="intro-enter" onclick={finishIntroNow}>enter →</button>
  {/if}
 </div>
{/if}
<!-- Once, after the welcome: what the heart, Your universe and Talk are, each pointed at by a thread of light. -->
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

{#if rsbTakeover}
 <div class="rsb-letterbox top" aria-hidden="true" transition:fade={{duration:400}}></div>
 <div class="rsb-letterbox bottom" aria-hidden="true" transition:fade={{duration:400}}></div>
{/if}

{#if rsbCinema&&room.tab==='talk'}
 <div class="rsb-cinema-top" role="status" aria-live="polite" aria-label="Memory awakening"
  data-rsb-mode={rsbCinema.mode}
  style:--rsb-glow={rsbCinema.glowHex}
  transition:fade={{duration:360}}>
  <p class="rsb-sky-eyebrow">
   <span class="rsb-sky-star" aria-hidden="true">✦</span>
   <span class="rsb-sky-entity">{rsbCinema.entity.toUpperCase()}</span>
   <span class="rsb-sky-sep" aria-hidden="true">·</span>
   <span class="rsb-sky-mode">{rsbCinema.sceneLabel}</span>
   <span class="rsb-sky-sep" aria-hidden="true">·</span>
   <span class="rsb-sky-gain">{`${score(rsbCinema.oldScore)} → ${score(rsbCinema.newScore)}`}</span>
   {#if captureSupported()}<span class="rsb-sky-sep" aria-hidden="true">·</span><button class="rsb-sky-skip" type="button" disabled={capturing} onclick={()=>void recordCinema(rsbCinema!.mode,3600)}>{capturing?'recording…':'↓ capture'}</button>{/if}
   {#if skipRsb}<span class="rsb-sky-sep" aria-hidden="true">·</span><button class="rsb-sky-skip" type="button" onclick={()=>skipRsb?.()}>skip</button>{/if}
  </p>
  <span class="rsb-sky-beam" aria-hidden="true"></span>
  {#if rsbCinema.quote}<p class="rsb-sky-quote">“{rsbCinema.quote.slice(0, 155)}{rsbCinema.quote.length > 155 ? "…" : ""}”</p>{/if}
  {#if rsbCinema.receiptId}<p class="rsb-sky-receipt">{rsbCinema.receiptId.slice(0, 18)}</p>{/if}
 </div>
{/if}

{#if capsuleReveal}
 <div class="rsb-cinema-top capsule-sky" role="status" aria-live="polite" aria-label="Time Capsule Star Unlocked"
  style:--rsb-glow="#6ec2ff" transition:fade={{duration:420}}>
  <p class="rsb-sky-eyebrow">
   <span class="rsb-sky-star" aria-hidden="true">✦</span>
   <span class="rsb-sky-entity">TIME CAPSULE STAR UNLOCKED</span>
   <span class="rsb-sky-sep" aria-hidden="true">·</span>
   <span class="rsb-sky-mode">{capsuleReveal.title}</span>
   <span class="rsb-sky-sep" aria-hidden="true">·</span>
   <button class="rsb-sky-skip" type="button" onclick={()=>capsuleReveal=null}>dismiss</button>
  </p>
  <span class="rsb-sky-beam" aria-hidden="true"></span>
  <p class="rsb-sky-quote">“{capsuleReveal.message.slice(0, 220)}{capsuleReveal.message.length > 220 ? '…' : ''}”</p>
  <p class="rsb-sky-receipt">AES-GCM DECRYPTED LOCALLY · {capsuleReveal.unlockedBy}</p>
 </div>
{/if}

{#if beliefTreeOpen&&!welcome}
 <BeliefTreeModal memories={[...memories.values()]} changes={cachedChanges} initialTopic={beliefTreeTopic} onClose={()=>{beliefTreeOpen=false;mind.engine?.setRoom(room.tab==='talk'?'talk':room.tab==='connections'?'overview':'universe');}}/>
{/if}
{#if capsulesOpen&&!welcome}
 <TimeCapsuleDrawer onClose={()=>{capsulesOpen=false;mind.engine?.setRoom(room.tab==='talk'?'talk':room.tab==='connections'?'overview':'universe');}} onCapsulesChanged={sealed=>{syncCapsulePhysics(sealed);if(!sealed.length)mind.engine?.setKerrState({mass:0,radiusUv:0});}} onDetonate={cap=>{capsulesOpen=false;mind.engine?.setRoom(room.tab==='talk'?'talk':room.tab==='connections'?'overview':'universe');emit('capsuleUnlocked',{id:cap.id,title:cap.title,message:cap.message,unlockedBy:cap.unlockedBy||'Deterministic trigger'});}}/>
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
  radial-gradient(ellipse 60% 45% at 78% 18%,#3a1f6b55,transparent 70%),
  radial-gradient(ellipse 50% 40% at 12% 85%,#0f4a5a44,transparent 70%)}
 .room{position:fixed;inset:0;width:100%;height:100%;z-index:1;pointer-events:none}
 .room > :global(*){pointer-events:auto}
 .room[hidden]{display:none}
 /* The close mark keeps its own band above the scrolling page, so nothing ever slides under it. */
 .bringroom{position:fixed;top:0;right:0;bottom:0;width:min(600px,42vw);z-index:25;box-sizing:border-box;display:flex;flex-direction:column;background:linear-gradient(180deg,#070510f2,#050409f7);backdrop-filter:blur(18px);border-left:1px solid #2e2450}
 .roomscroll{flex:1;min-height:0;overflow-y:auto;padding:12px 40px 40px}
 .bringroom .x{all:unset;flex:none;align-self:flex-end;margin:14px 18px 0 0;padding:4px 6px;cursor:pointer;font-size:22px;line-height:1;color:#cdb8ff;transition:color .2s,text-shadow .2s}
 .bringroom .x:hover,.bringroom .x:focus-visible{color:#fff;text-shadow:0 0 12px #b48cff}
 @media (max-width:900px){.bringroom{width:100%}.roomscroll{padding:12px 20px 32px}.bringroom .x{margin-right:10px}}
 /* The navigation ribbon: a band of violet light that belongs to the sky, not a black pill. */
 nav.hidden{display:none;opacity:0;pointer-events:none}
 nav{transition:opacity .4s;position:fixed;top:14px;right:calc(var(--panel-w,600px) / 2);transform:translateX(min(50%,calc(var(--panel-w,600px) / 2 - 12px)));z-index:10;display:flex;align-items:center;gap:2px;padding:4px 12px 4px 4px;border-radius:999px;background:linear-gradient(100deg,#2a1c5a59,#5b3fb040 45%,#2a1c5a59);border:1px solid #b9a3ff2e;backdrop-filter:blur(18px) saturate(1.4);box-shadow:0 0 40px #8a5cff26,inset 0 1px 0 #ffffff14;animation:ribbon 9s ease-in-out infinite}
 @keyframes ribbon{50%{box-shadow:0 0 56px #8a5cff40,inset 0 1px 0 #ffffff1f}}
 nav .gear{padding:8px 10px}
 nav .gear svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 4px #b48cff66)}
 nav .gear:hover svg,nav .gear.on svg{filter:drop-shadow(0 0 7px #d9c6ff)}
 nav .live{width:7px;height:7px;margin-left:8px;border-radius:50%;background:#77729a}
 nav .live.on{background:#6ff3d6;box-shadow:0 0 10px #6ff3d6}
 nav .live.off{background:#ff9b8a;box-shadow:0 0 10px #ff9b8a}
 nav button{all:unset;cursor:pointer;display:flex;align-items:center;padding:8px 16px;border-radius:999px;font:600 12.5px ui-sans-serif,system-ui;color:#a9a5c2;white-space:nowrap}
 nav button:hover,nav button:focus-visible{color:#fff}
 nav button{position:relative}
 nav button.on{color:#fff;background:radial-gradient(ellipse at 50% 120%,#b48cff55,transparent 70%);text-shadow:0 0 14px #d9c6ff}
 nav button.on::after{content:'';position:absolute;left:22%;right:22%;bottom:3px;height:2px;border-radius:2px;background:linear-gradient(90deg,transparent,#e2d6ff,transparent);box-shadow:0 0 8px #c69aff}
 /* The ✦ of What came back is an orb: light that came back docks here. */
 .tab-orb{display:inline-block;width:10px;height:10px;margin-right:8px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff 0,#b48cff 45%,#3a2470 100%);box-shadow:0 0 8px #b48cff99}
 .calling{color:#ffe2a8!important;text-shadow:0 0 14px #ffd58a;animation:call 2.4s ease-in-out 25}
 .calling .tab-orb{background:radial-gradient(circle at 35% 30%,#fff 0,#ffd58a 45%,#7a5418 100%);box-shadow:0 0 12px #ffd58a}
 .tab-orb.ignite{animation:ignite .6s cubic-bezier(.2,.7,.1,1)}
 @keyframes ignite{40%{transform:scale(1.8);box-shadow:0 0 26px #ffd58a,0 0 60px #ffb04a88}}
 .badge{margin-left:8px;color:#ffd58a;font:700 10px/16px ui-monospace,Menlo,monospace;text-shadow:0 0 10px #ffb04a;animation:pop .3s cubic-bezier(.3,1.6,.5,1)}
 @keyframes pop{from{transform:scale(0)}}
 /* Light that travels between field and chat: gleaming 4-point celestial diffraction stars, NEVER generic round balls! */
 :global(.flight){position:fixed;left:0;top:0;z-index:40;pointer-events:none;will-change:transform;clip-path:polygon(50% 0%,60% 40%,100% 50%,60% 60%,50% 100%,40% 60%,0% 50%,40% 40%)}
 :global(.flight.gold){background:radial-gradient(circle,#fff 0,#ffe8ad 38%,#ffb04a 100%);filter:drop-shadow(0 0 8px #ffd58a) drop-shadow(0 0 20px #ffb04a)}
 :global(.flight.violet){background:radial-gradient(circle,#fff 0,#f6c8e4 38%,#d875a8 100%);filter:drop-shadow(0 0 8px #f6b8dc) drop-shadow(0 0 18px #c8649a)}
 :global(.flight.teal){background:radial-gradient(circle,#fff 0,#8ff9e2 38%,#2bc4a8 100%);filter:drop-shadow(0 0 8px #6ff3d6) drop-shadow(0 0 18px #2bc4a8)}
 :global(.flight.ghost){border-radius:50%;clip-path:none;filter:blur(2px)}
 :global(.flight-label){position:fixed;left:0;top:0;z-index:41;pointer-events:none;white-space:nowrap;font:600 11.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;color:#ffe7b5;text-shadow:0 0 12px #ffb04a,0 0 2px #000;will-change:transform,opacity}
 /* Magical Speaking Stars during RSB: gleaming 8-ray celestial star + whispered memory fragment! */
 :global(.speaking-star){position:fixed;z-index:39;pointer-events:none;display:grid;justify-items:center;gap:5px;transform:translate(-50%,-50%);will-change:transform,opacity}
 :global(.speaking-star .star-flare){position:relative;display:block;width:22px;height:22px;background:radial-gradient(circle,#fff 0,#ffe7b0 28%,transparent 70%);filter:drop-shadow(0 0 12px #ffd58a) drop-shadow(0 0 24px #ffb04a)}
 :global(.speaking-star .star-flare::before),:global(.speaking-star .star-flare::after){content:'';position:absolute;inset:0;background:linear-gradient(90deg,transparent,#fff8e3 50%,transparent)}
 :global(.speaking-star .star-flare::before){height:1.5px;top:10.25px;left:-9px;right:-9px;box-shadow:0 0 8px #ffd58a}
 :global(.speaking-star .star-flare::after){width:1.5px;left:10.25px;top:-9px;bottom:-9px;background:linear-gradient(180deg,transparent,#fff8e3 50%,transparent);box-shadow:0 0 8px #ffd58a}
 :global(.speaking-star.teal .star-flare){background:radial-gradient(circle,#fff 0,#98f9e5 28%,transparent 70%);filter:drop-shadow(0 0 12px #6ff3d6)}
 :global(.speaking-star.violet .star-flare){background:radial-gradient(circle,#fff 0,#ffd0e6 28%,transparent 70%);filter:drop-shadow(0 0 12px #ff94c2)}
 :global(.speaking-star .star-voice){max-width:210px;text-align:center;font:italic 400 12.5px/1.32 Georgia,'Times New Roman',serif;color:#fff7e6;text-shadow:0 1px 10px #000,0 0 16px rgba(255,205,112,.65);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

 /* 7.2s "Welcome to STARA" Introduction Scene + Direct Seamless Morph into First Page! */
 .welcome-shell,.talkroom{transition:opacity 1.35s cubic-bezier(.16,1,.3,1),transform 1.45s cubic-bezier(.16,1,.3,1),filter 1.35s cubic-bezier(.16,1,.3,1)}
 .intro-hold{opacity:0!important;transform:translate3d(42px,0,0) scale(.94);filter:blur(12px);pointer-events:none!important}
 .intro-morph{opacity:1;transform:translate3d(0,0,0) scale(1);filter:none}
 .intro-sky{position:fixed;top:max(24px,6.5vh);left:50%;transform:translateX(-50%);z-index:38;display:grid;justify-items:center;gap:8px;text-align:center;pointer-events:none;transition:opacity 1.1s ease,transform 1.3s cubic-bezier(.16,1,.3,1)}
 .intro-sky.morph{opacity:0;transform:translate(-50%,-22px) scale(.94)}
 .intro-title{margin:0;font:650 clamp(18px,2.8vw,28px)/1.15 ui-sans-serif,system-ui,-apple-system,sans-serif;letter-spacing:.22em;text-transform:uppercase;color:#ffd2e4;text-shadow:0 2px 20px #000,0 0 28px rgba(255,130,175,.55);transition:color .7s ease,text-shadow .7s ease,transform .8s cubic-bezier(.16,1,.3,1)}
 .intro-sky.gold .intro-title{color:#fff6de;text-shadow:0 2px 24px #000,0 0 34px #ffd58a,0 0 70px #ffb04a;transform:scale(1.05)}
 .intro-star{color:#ff94bc;transition:color .6s ease,text-shadow .6s ease}
 .intro-sky.gold .intro-star{color:#ffe29a;text-shadow:0 0 18px #ffb04a}
 .intro-beam{display:block;width:min(320px,72vw);height:1.5px;background:linear-gradient(90deg,transparent,#ff94bc 50%,transparent);box-shadow:0 0 14px #ff85b3;transform:scaleX(.35);opacity:.55;transition:transform .9s cubic-bezier(.16,1,.3,1),background .7s ease,box-shadow .7s ease,opacity .7s ease}
 .intro-sky.gold .intro-beam{transform:scaleX(1);opacity:1;background:linear-gradient(90deg,transparent,#ffd58a 50%,transparent);box-shadow:0 0 22px #ffb04a}
 .intro-enter{all:unset;pointer-events:auto;cursor:pointer;margin-top:4px;font:600 11px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.18em;text-transform:uppercase;color:rgba(255,244,224,.72);border-bottom:1px solid rgba(255,213,138,.35);padding-bottom:2px;transition:color .2s}
 .intro-enter:hover{color:#fff}
 /* The words of a moment, gold light on the sky: no plate behind them. */
 .cameword{all:unset;position:fixed;z-index:6;transform:translate(-50%,-50%);color:#ffe2a8;font:600 12px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;text-shadow:0 0 14px #ffb04a,0 0 2px #000;cursor:pointer;animation:wordin .5s cubic-bezier(.2,.7,.2,1) both}
 .cameword:hover,.cameword:focus-visible{color:#fff3d6;text-shadow:0 0 20px #ffb04a}
 @media(max-width:767px){
  :global(html){height:100%;overflow:hidden;overscroll-behavior:none}
  :global(body){position:fixed;inset:0;width:100%;height:100%;overflow:hidden;overscroll-behavior:none}
  :global(#app){position:fixed;inset:0;width:100%;height:100%;overflow:hidden;overscroll-behavior:none}
  .field,.sky,.nebula{top:var(--view-top,0px);bottom:auto;height:100vh;height:100lvh}
  nav{top:calc(var(--view-top,0px) + 8px);max-width:calc(100vw - 16px);box-sizing:border-box;padding:4px}
  nav button{padding:8px 6px}
  nav :global(.trigger){padding:8px 6px}
  nav .live{margin-left:4px}
  .bringroom{top:var(--view-top,0px);bottom:auto;height:var(--view-h,100dvh)}
 }
 @keyframes wordin{from{opacity:0;transform:translate(-50%,-30%) scale(.9)}}
 /* A landing comet's tail: soft, so the ghosts read as one streak of light. */
 :global(.flight.ghost.tail){filter:blur(3px)}
 /* The landing burst (flight.ts burst): a flash, rings and sparks, all local to the spot it hit. */
 :global(.flight-flash),:global(.flight-ring),:global(.flight-spark){position:fixed;left:0;top:0;z-index:41;border-radius:50%;pointer-events:none;will-change:transform,opacity}
 :global(.flight-flash.gold){background:radial-gradient(circle,#fff 0,#ffe7b0 25%,#ffb04a88 50%,#ffb04a00 72%);mix-blend-mode:screen}
 :global(.flight-ring.gold){border:2px solid #ffd58a;box-shadow:0 0 18px #ffb04a,inset 0 0 12px #ffd58a88}
 :global(.flight-spark.gold){background:#fff3d6;box-shadow:0 0 8px #ffd58a,0 0 16px #ffb04a}
 :global(.flight-flash.violet),:global(.flight-flash.teal){background:radial-gradient(circle,#fff 0,#d9c6ff88 40%,#8a5cff00 72%);mix-blend-mode:screen}
 :global(.flight-ring.violet),:global(.flight-ring.teal){border:2px solid #c9b0ff;box-shadow:0 0 14px #8a5cff}
 :global(.flight-spark.violet),:global(.flight-spark.teal){background:#efe8ff;box-shadow:0 0 8px #b48cff}
 @media (prefers-reduced-motion:reduce){.cameword,.calling,.badge,.tab-orb.ignite{animation:none}}

 .talkroom,.room{transition:opacity .48s cubic-bezier(.22,1,.36,1),transform .48s cubic-bezier(.22,1,.36,1)}
 .talkroom.rsb-dim{opacity:0!important;transform:translateX(28px);pointer-events:none!important}
 nav.rsb-dim{opacity:0!important;pointer-events:none!important}
 .rsb-letterbox{position:fixed;left:0;right:0;height:min(5.5vh,42px);background:#020206;z-index:34;pointer-events:none}
 .rsb-letterbox.top{top:0;box-shadow:0 10px 36px #020206cc}
 .rsb-letterbox.bottom{bottom:0;box-shadow:0 -10px 36px #020206cc}
 /* Frameless celestial cinema typography: pure words etched directly on the open cosmos — ZERO box, ZERO card, ZERO pills. */
 .rsb-cinema-top{position:fixed;top:max(16px,calc(5.5vh + 12px));left:50%;transform:translateX(-50%);z-index:36;width:min(620px,calc(100vw - 36px));display:grid;justify-items:center;gap:6px;text-align:center;pointer-events:none;animation:skyRise .65s cubic-bezier(.16,1,.3,1) both}
 .rsb-sky-eyebrow{margin:0;display:flex;align-items:baseline;justify-content:center;gap:8px;flex-wrap:wrap;font:600 10.5px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.2em;text-transform:uppercase;color:#fff6e3;text-shadow:0 1px 10px #000,0 0 18px var(--rsb-glow,#ffd58a)}
 .rsb-sky-star{color:var(--rsb-glow,#ffe2a8);text-shadow:0 0 14px var(--rsb-glow,#ffb04a),0 0 28px var(--rsb-glow,#ff8c00);animation:ignite .85s ease-in-out infinite alternate}
 .rsb-sky-entity{color:#fff;font-weight:700}
 .rsb-sky-mode{color:var(--rsb-glow,#ffd58a)}
 .rsb-sky-gain{color:#ffecc8;opacity:.9;letter-spacing:.12em}
 .rsb-sky-sep{color:#ffffff44;letter-spacing:0}
 .rsb-sky-skip{all:unset;pointer-events:auto;cursor:pointer;color:#d8c8f2b8;letter-spacing:.16em;text-decoration:underline;text-decoration-color:#ffffff33;text-underline-offset:3px;transition:color .2s,text-shadow .2s}
 .rsb-sky-skip:hover,.rsb-sky-skip:focus-visible{color:#fff;text-shadow:0 0 12px var(--rsb-glow,#ffd58a)}
 .rsb-sky-beam{display:block;width:min(280px,68vw);height:1px;background:linear-gradient(90deg,transparent,var(--rsb-glow,#ffd58a) 50%,transparent);box-shadow:0 0 14px var(--rsb-glow,#ffb04a);animation:beamOpen .9s cubic-bezier(.16,1,.3,1) both}
 .rsb-sky-quote{margin:2px 0 0;max-width:540px;color:#fffaf0;font:italic 400 clamp(15px,2vw,18.5px)/1.48 'Iowan Old Style','Palatino Linotype',Georgia,serif;letter-spacing:.005em;text-shadow:0 2px 18px #000,0 0 2px #000,0 0 30px color-mix(in srgb,var(--rsb-glow,#ffd58a) 42%,transparent);display:-webkit-box;line-clamp:2;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
 .rsb-sky-receipt{margin:0;font:500 9.5px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:var(--rsb-glow,#ffd58a);opacity:.68;text-shadow:0 1px 8px #000}
 @keyframes skyRise{from{opacity:0;transform:translate(-50%,-10px);filter:blur(4px)}to{opacity:1;transform:translate(-50%,0);filter:none}}
 @keyframes beamOpen{from{transform:scaleX(0);opacity:0}to{transform:scaleX(1);opacity:1}}
</style>
