<script lang="ts">
 // Talk: calm, voice-first conversation over dark velvet glass beside the Engram Field.
 // Each message is remembered in the user's local engine and crosses into the field as light.
 // When an older memory matters again, 3-tier emotional RSB surfaces it with restraint.
 import {onMount,tick} from 'svelte';
 import {owner,subscribeOwnerStatus,cachedOwnerStatus,MAX_TURN_HISTORY,type OwnerStatus,type Turn,type ChatLine,type OwnerMemory,type PlanStatus,type Coded,type Prefs} from './lib/desktop/runtime';
 import AiChooser from './AiChooser.svelte';
 import * as chats from './lib/chats';
 import {prefs,style} from './lib/prefs.svelte';
 import {score,isHandle,classifyRsbTier,normalizeRsbTone,stashRsbMomentMeta,onRsbHandoff,type RsbTier,type RsbTone} from './lib/rsb';
 import {createVoiceSession,isVoiceInputSupported,type VoiceInputState,type VoiceSession} from './lib/voice-input';
 import {mind,asField,on,emit,cache,supersede,memories,takeCompose,takeEvents,askAbout,ago,panelLeft,type ChatEvent} from './lib/mind/bus';
 import {fly,burst} from './lib/mind/flight';
 import {primeRsbAudio,selectRsbScene} from './lib/mind/rsb-director';
 import {speakWithStaraVoice,stopStaraVoice,primeStaraVoiceAudio} from './lib/web/neural-voice';
 import {captureSupported} from './lib/mind/capture';
 import {loadLivingDemoLife,resetLivingDemoLife} from './lib/web/demo-life';
 import {evaluateTimeCapsules} from './lib/web/time-capsules';
 import {persona} from './lib/persona.svelte';
 import {motion} from './lib/motion.svelte';
 import {voice,memoryVoice,isImported} from './lib/voice';
 import {kindColor,isPersonal} from './lib/mind/palette';
 import {moment} from './lib/universe';
 import {supportCue} from './lib/web/support-cue';

 let {active=true,ownerStatus=null}:{active?:boolean;ownerStatus?:OwnerStatus|null}=$props();

 // reveal: seconds before this reply's words start arriving (not persisted).
 // awaitingHandoff: holds reply text until Home's 3.35s Tier 2 rsbHandoff lands (not persisted).
 type Line={
  role:'user'|'assistant'|'event'|'notice';
  text:string;
  turn?:Turn;
  error?:string;
  errorCode?:string;
  reveal?:number;
  awaitingHandoff?:boolean;
  handoffTriggerId?:string;
  event?:ChatEvent;
  offRecord?:boolean;
  cameHome?:boolean;
  voiceKey?:string;
 };

 let pendingUser:Line|undefined,bornThisTurn:string|undefined;
 const playedThisTurn=new Set<string>();
 let lastTalkRememberedAt=0;

 function emitTurnMoments(turn:Turn):RsbTier{
  if(turn.saved&&bornThisTurn!==turn.saved.id){
   const saved:OwnerMemory={id:turn.saved.id,content:turn.saved.memory,nodeType:'note',tags:turn.saved.tags,createdAt:new Date().toISOString(),retentionStrength:1};
   cache([saved]);
   mind.engine?.born(asField(saved));
   bornThisTurn=turn.saved.id;
  }
  let highest:RsbTier='quiet';
  const nowMs=Date.now();
  const triggerId=turn.saved?.id??'';
  for(const c of turn.came_back){
   const dedupeKey=c.receipt_id??`${c.memory_id}:${triggerId}`;
   if(playedThisTurn.has(dedupeKey))continue;
   playedThisTurn.add(dedupeKey);
   const whyText=c.why?.trim()||null;
   const tone:RsbTone=normalizeRsbTone(c.tone)??((c.h2sk?.hasConstraint||c.h2sk?.hasConflict)?'heads-up':null);
   const tier=classifyRsbTier({
    before:c.old_score,
    after:c.new_score,
    why:whyText,
    tone,
    hasConstraint:c.h2sk?.hasConstraint,
    hasConflict:c.h2sk?.hasConflict,
    retrievabilityJump:c.h2sk?.retrievabilityJump,
    lastRememberedAt:lastTalkRememberedAt,
    nowMs,
    reducedMotion:still,
   });
   if(tier==='remembered'){
    lastTalkRememberedAt=nowMs;
    highest='remembered';
   }else if(tier==='whisper'&&highest==='quiet'){
    highest='whisper';
   }
   stashRsbMomentMeta({memoryId:c.memory_id,triggerId,receiptId:c.receipt_id},{why:whyText,tone,tier});
   emit('cameBack',{memoryId:c.memory_id,triggerId,entity:c.shared_entity,before:c.old_score,after:c.new_score,receiptId:c.receipt_id,source:'talk',h2sk:c.h2sk});
  }
  return highest;
 }

 const AI_NOTICE=$derived(`${persona.companion} is an AI: a computer program, not a person, and can’t feel human emotions.`);
 const NOTICE_EVERY=3*60*60*1000;
 const OPENER=$derived(`Hi${persona.user?` ${persona.user}`:''}, I'm ${persona.companion}. I remember what matters to you, and when something new makes an old moment matter again, I'll bring it back. Tell me about someone in your life—what did you do together lately?`);

 let status=$state<OwnerStatus|null>(cachedOwnerStatus());
 $effect(()=>{
  if(ownerStatus)status=ownerStatus;
 });

 let plan=$state<PlanStatus|null>(null);
 const free=$derived(plan?.tier==='free');
 const left=(used:number,limit:number)=>Math.max(0,limit-used);
 const outOfMessages=$derived(free&&!!plan&&plan.messagesUsed>=plan.messagesLimit);
 const refreshPlan=()=>owner.plan().then(p=>plan=p).catch(()=>{});

 let app=$state<Prefs|null>(null);
 $effect(()=>{
  if(!active)return;
  let current=true;
  if(!status)void owner.status().then(s=>{if(current)status=s;}).catch(()=>{});
  void owner.prefs().then(p=>{if(current)app=p;}).catch(()=>{});
  return()=>{current=false;};
 });

 const ageAsked=$derived(!!app&&!app.adult);
 let under18=$state(false);
 const healthAsked=$derived(!!app&&app.adult&&app.health===null);
 async function choose(changes:{health?:boolean;adult?:boolean}){
  try{app=await owner.setPrefs(changes);}catch{/* question remains until answered */}
 }

 // Conversations stored on this device (lib/chats.ts)
 const opening=chats.load<Line>();
 const openingLines=opening.chats.find(c=>c.id===opening.current)?.lines??[];
 let library=$state(opening);
 let lines=$state<Line[]>(openingLines);
 const showSupport=$derived(supportCue(lines.filter(l=>l.role==='user').at(-1)?.text??''));
 let noticedAt=$state(openingLines.length?0:Date.now());
 let born=$state(openingLines.length);

 let showChats=$state(false);
 let chatQuery=$state('');
 let renaming=$state<string|null>(null);
 let renameText=$state('');
 let confirmDelete=$state<string|null>(null);
 let copied=$state<string|null>(null);
 let undoChat=$state<{chat:chats.Chat<Line>;wasCurrent:boolean;persisted:chats.Chat<Line>|null}|null>(null);
 let undoTimer:ReturnType<typeof setTimeout>|undefined;
 let found=$state('');
 const current=$derived(library.chats.find(c=>c.id===library.current)??null);
 const savedChatCount=$derived(library.chats.filter(c=>chats.said(c.lines)).length);
 const listed=$derived(chats.grouped(chats.search(library.chats.filter(c=>chats.said(c.lines)||c.id===library.current),chatQuery)));
 const saidCount=(c:chats.Chat<Line>)=>c.lines.filter(l=>l.role==='user').length;

 let draft=$state('');
 let busy=$state(false);
 let offRecord=$state(false);
 let thread:HTMLElement|undefined=$state();
 let composer:HTMLFormElement;
 let input:HTMLTextAreaElement;
 const still=$derived(motion.reduced);

 // Voice input + hands-free Voice Mode state
 let voiceSupported=$state(false);
 let voiceState=$state<VoiceInputState>('idle');
 let voiceMode=$state(false);
 let micRms=$state(0);
 let voiceError=$state('');
 let voiceSession:VoiceSession|null=null;
 let turnAbort:AbortController|null=null;
 const isListening=$derived(voiceState==='listening'||voiceState==='starting');

 // Composer warmth
 let heat=$state(0);
 let focused=$state(false);
 let detailsOpen=$state(false);
 let choosing=$state(false);

 // Keep Home informed when an overlay inside Talk is open so `nav` never overlaps `.details-body` or mobile `.choose`.
 $effect(()=>{
  const overlayOpen=active&&(detailsOpen||Boolean(status&&(!status.ai||choosing)));
  if(typeof document!=='undefined'){
   document.documentElement.classList.toggle('talk-overlay-open',overlayOpen);
  }
  return()=>{
   if(typeof document!=='undefined')document.documentElement.classList.remove('talk-overlay-open');
  };
 });

 $effect(()=>{
  if(!active){
   input?.blur();
   focused=false;
   detailsOpen=false;
   mind.engine?.setTyping(false);
   mind.engine?.setVoiceEnvelope(0,0);
   voiceSession?.stop();
   micRms=0;
   stopStaraVoice();
   speakingLine=null;
   voiceWarmPct=null;
  }
 });

 let localProgress=$state<{phase:string;loaded:number;total:number;detail?:string;modelLabel?:string}|null>(null);
 let replyDraft=$state('');
 async function cancelLocal(){(await import('./lib/web/qwen')).cancelQwen();}
 let heatRaf=0;
 let peek=$state<{memory:OwnerMemory;pinned:boolean}|null>(null);
 let openCame=$state<number|null>(null);
 let openSaved=$state<number|null>(null);
 let openLens=$state<{line:number;key:string;memory:OwnerMemory}|null>(null);
 let heldLines=$state<number[]>([]);
 let speakingLine=$state<number|null>(null);
 let voiceWarmPct=$state<number|null>(null);
 let handoffTimers=new Map<string,ReturnType<typeof setTimeout>>();

 let demoLoading=$state(false);
 let demoActive=$state(false);
 let demoPrompts=$state<string[]>([]);
 let demoError=$state('');
 async function startDemoLife(){
  if(demoLoading||busy)return;
  demoLoading=true;demoError='';
  try{
   const loaded=await loadLivingDemoLife();
   demoActive=true;demoPrompts=loaded.samplePrompts;
   app=await owner.prefs().catch(()=>app);
   const field=await owner.field();
   cache(field.memories);
   mind.engine?.setMemories(field.memories.map(asField));
   mind.engine?.tapHeart();
   emit('imported',loaded.saved);
   if(loaded.samplePrompts[0]){draft=loaded.samplePrompts[0];void tick().then(()=>input?.focus());}
  }catch(e){demoError=e instanceof Error?e.message:String(e);}
  finally{demoLoading=false;}
 }
 async function exitDemoLife(){
  if(demoLoading||busy)return;
  demoLoading=true;demoError='';
  try{
   await resetLivingDemoLife();
   memories.clear();
   mind.engine?.setMemories([]);
   demoActive=false;demoPrompts=[];lines=[];born=0;draft='';resetView();keep();
   void refreshPlan();
  }catch(e){demoError=e instanceof Error?e.message:String(e);}
  finally{demoLoading=false;}
 }
 let hoverId=$state<string|null>(null);
 let link:number|null=null;

 // hardcode-scan: protocol (Strata entity and constraint tag namespaces for live inline word & radar linking)
 const ENTITY_NS=/^(?:person|place|project|pet|object):/;
 const GUARD_NS=/^(?:allergy|boundary|health|condition|medication|fear|avoid):/;
 type EntityCluster={key:string;label:string;tag:string;ids:string[];latest:OwnerMemory;guarded:boolean;guardLabel:string};
 const entityIndex=$derived.by(()=>{
  const map=new Map<string,EntityCluster>();
  for(const m of memories.values()){
   if(m.supersededBy||m.importInvalidated||m.tags?.includes('companion-link'))continue;
   const guardTag=m.tags?.find(t=>GUARD_NS.test(t));
   for(const tag of m.tags??[]){
    if(!ENTITY_NS.test(tag))continue;
    const label=tag.slice(tag.indexOf(':')+1).replaceAll('-',' ').trim();
    const key=label.toLocaleLowerCase();
    if(key.length<3)continue;
    const prev=map.get(key);
    if(prev){
     if(!prev.ids.includes(m.id))prev.ids.push(m.id);
     if(m.createdAt>prev.latest.createdAt)prev.latest=m;
     if(guardTag&&!prev.guarded){prev.guarded=true;prev.guardLabel=pretty(guardTag);}
    }else{
     map.set(key,{key,label,tag,ids:[m.id],latest:m,guarded:!!guardTag,guardLabel:guardTag?pretty(guardTag):''});
    }
   }
  }
  return map;
 });

 const freshSparks=$derived.by(()=>[...entityIndex.values()].sort((a,b)=>b.ids.length-a.ids.length).slice(0,3));

 function escapeRegExp(s:string):string{
  return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 }

 function matchesWholeWord(text:string,key:string):boolean{
  const esc=escapeRegExp(key);
  if(/^[a-z0-9][a-z0-9\s-]*[a-z0-9]$/i.test(key)){
   return new RegExp(`\\b${esc}(?:['’]s)?\\b`,'i').test(text);
  }
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${esc}(?:['’]s)?(?=$|[^\\p{L}\\p{N}])`,'iu').test(text);
 }

 const composerRadar=$derived.by(()=>{
  const text=draft.trim();
  if(text.length<2)return [] as EntityCluster[];
  const hits:EntityCluster[]=[];
  for(const [key,cluster] of entityIndex){
   if(matchesWholeWord(text,key))hits.push(cluster);
   if(hits.length>=3)break;
  }
  return hits;
 });

 function matchEntityToken(rawWord:string):EntityCluster|undefined{
  const clean=rawWord.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'').replace(/['’]s$/i,'').toLocaleLowerCase();
  return clean.length>=3?entityIndex.get(clean):undefined;
 }

 /** Restrict inline dotted underlines strictly to entities grounded in `turn.used` or `turn.came_back`. */
 function matchGroundedEntityToken(rawWord:string,turn?:Turn):(EntityCluster&{groundedMemory:OwnerMemory})|undefined{
  if(!turn||(!turn.used.length&&!turn.came_back.length))return undefined;
  const ent=matchEntityToken(rawWord);
  if(!ent)return undefined;
  const groundedIds=new Set([...turn.used,...turn.came_back.map(c=>c.memory_id)]);
  const matchedId=ent.ids.find(id=>groundedIds.has(id));
  const sharedHit=turn.came_back.find(c=>c.shared_entity===ent.tag);
  if(!matchedId&&!sharedHit)return undefined;
  const mem=(matchedId?memories.get(matchedId):undefined)??(sharedHit?memories.get(sharedHit.memory_id):undefined)??ent.latest;
  return {...ent,groundedMemory:mem};
 }

 function holdInHeart(lineIdx:number,el:HTMLElement|null,memId?:string){
  if(!heldLines.includes(lineIdx))heldLines=[...heldLines,lineIdx];
  const e0=mind.engine;
  if(memId)e0?.flare([memId]);
  if(e0&&el&&!still){
   const r=el.getBoundingClientRect();
   void fly({from:{x:r.left+r.width/2,y:r.top+r.height/2,r:5},to:()=>{const h=e0.heart();return {x:h.x,y:h.y,r:5};},tone:'gold',duration:760,impact:'small',onDock:()=>e0.tapHeart()});
  }else e0?.tapHeart();
 }

 function bargeInStopTts(){
  if(speakingLine!==null){
   stopStaraVoice();
   speakingLine=null;
   voiceWarmPct=null;
  }
 }

 function speakLine(lineIdx:number,line:{text:string;turn?:Turn},opts?:{autoResumeMic?:boolean}){
  if(typeof window==='undefined')return;
  if(speakingLine===lineIdx&&!opts?.autoResumeMic){
   bargeInStopTts();
   return;
  }
  stopStaraVoice();
  primeStaraVoiceAudio();
  // Pause mic recognition while Stara speaks so speaker output is never self-transcribed;
  // user can still tap Mic anytime for instant barge-in!
  if(voiceSession?.isListening())voiceSession.stop();

  const cb0=line.turn?.came_back[0];
  const mem=cb0?memories.get(cb0.memory_id):undefined;
  const rsbMode=cb0?selectRsbScene({
   tags:mem?.tags,
   nodeType:mem?.nodeType,
   createdAt:mem?.createdAt,
   hasConstraint:cb0.h2sk?.hasConstraint,
   hasConflict:cb0.h2sk?.hasConflict,
   hops:cb0.h2sk?.hops,
   retrievabilityJump:cb0.h2sk?.retrievabilityJump,
   surprisal:cb0.h2sk?.surprisal,
   before:cb0.old_score,
   after:cb0.new_score,
   vocalRegister:cb0.h2sk?.vocalRegister,
   engagementMove:cb0.h2sk?.engagementMove
  }):'embrace';

  speakingLine=lineIdx;
  voiceWarmPct=null;
  void speakWithStaraVoice(plain(line.text),{
   rsbMode,
   onProgress:(pct)=>{if(speakingLine===lineIdx)voiceWarmPct=pct;},
   onStart:()=>{if(speakingLine===lineIdx)voiceWarmPct=null;},
   onEnd:()=>{
    const wasCurrent=speakingLine===lineIdx;
    if(wasCurrent){
     speakingLine=null;
     voiceWarmPct=null;
     if(opts?.autoResumeMic&&voiceMode&&active&&!busy&&!outOfMessages&&!ageAsked){
      voiceSession?.clearBuffer();
      voiceSession?.start('');
     }
    }
   }
  });
 }

 function toggleVoiceMode(){
  voiceError='';
  primeRsbAudio();
  primeStaraVoiceAudio();
  if(voiceMode){
   voiceMode=false;
   voiceSession?.setAutoSubmit(false);
   voiceSession?.stop();
   bargeInStopTts();
   return;
  }
  if(!voiceSupported){
   voiceError='Voice input isn’t supported in this browser — try Safari, Chrome, or Edge.';
   return;
  }
  voiceMode=true;
  voiceSession?.setAutoSubmit(true,1050);
  if(speakingLine!==null){
   bargeInStopTts();
  }
  if(!busy&&!outOfMessages&&!ageAsked){
   voiceSession?.start(draft);
  }
 }

 function onMicClick(){
  voiceError='';
  primeRsbAudio();
  primeStaraVoiceAudio();
  // Instant barge-in if Stara is currently speaking!
  if(speakingLine!==null){
   bargeInStopTts();
   if(voiceSupported&&!busy){
    voiceSession?.setAutoSubmit(voiceMode,1050);
    voiceSession?.start(draft);
   }
   return;
  }
  // If a turn is in flight and user taps mic to interrupt, cancel in-flight turn cleanly.
  if(busy&&turnAbort){
   turnAbort.abort();
  }
  if(!voiceSupported){
   voiceError='Voice input isn’t supported in this browser — try Safari, Chrome, or Edge.';
   return;
  }
  voiceSession?.setAutoSubmit(voiceMode,1050);
  voiceSession?.toggle(draft);
 }

 function pullThread(line:Line){
  const cbEntity=line.turn?.came_back[0]?.shared_entity;
  const matched=words(line.text).map(w=>matchGroundedEntityToken(w.w,line.turn)).find(Boolean);
  const focusTopic=cbEntity&&!isHandle(cbEntity)?pretty(cbEntity):matched?.label;
  draft=focusTopic?`Tell me more about how ${focusTopic} connects to this — `:`Let’s pull this thread further — `;
  void tick().then(()=>input?.focus());
 }

 function ready(s:OwnerStatus){status=s;if(s.ai)choosing=false;lines=lines.filter(l=>!l.error);keep();}
 function chooseAI(){detailsOpen=false;choosing=true;}
 const answering=$derived(!status?.provider?'':status.provider.kind==='ollama'?`${status.provider.model} on this device`:status.provider.kind==='anthropic'?'Claude':status.provider.model);
 const where=$derived.by(()=>{
  if(__WEB__)return 'stays on this device';
  const p=status?.provider;
  if(!p)return '';
  if(p.kind==='ollama')return 'stays on this device';
  if(p.kind==='anthropic')return 'sent to Anthropic with your key';
  try{const h=new URL(p.url).hostname;return /^(localhost|127\.|\[?::1)/.test(h)?'stays on this device':`sent to ${h} with your key`;}catch{return 'sent to your AI service';}
 });
 const onMac=$derived(where.startsWith('stays'));
 const privacy=$derived(onMac?'This chat and your memories stay on this device':`Your messages are ${where} · your memories stay on this device`);

 let openUsed=$state<number|null>(null);
 let litRows=$state<string[]>([]);
 let missing=$state<string[]>([]);
 const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));

 async function showUsed(i:number,ids:string[],focusId?:string){
  if(openUsed===i&&!focusId){openUsed=null;return;}
  openUsed=i;litRows=[];
  await Promise.all(ids.filter(id=>!memories.has(id)).map(id=>owner.memory(id).then(m=>cache([m])).catch(()=>{if(!missing.includes(id))missing=[...missing,id];})));
  const e=mind.engine;
  let placed=false;
  for(const id of ids){const m=memories.get(id);if(e&&m&&!e.has(id)){e.place(asField(m));placed=true;}}
  e?.flare(ids);
  await tick();
  const list=thread?.querySelector(`[data-used="${i}"]`);
  if(focusId)list?.querySelector(`[data-mem="${focusId}"]`)?.scrollIntoView({block:'nearest',behavior:'smooth'});
  else list?.scrollIntoView({block:'nearest',behavior:'smooth'});
  if(!e||still||panelLeft()<=0){litRows=[...ids];return;}
  if(placed)await sleep(450);
  ids.filter(id=>memories.has(id)).forEach((id,k)=>setTimeout(()=>{
   const row=thread?.querySelector(`[data-used="${i}"] [data-mem="${id}"] .udot`);
   const from=e.orbAt(id);
   if(!row||!from){litRows=[...litRows,id];return;}
   const to=()=>{const r=row.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,r:5};};
   void fly({from:{x:from.x,y:from.y,r:Math.max(4,from.r)},to,tone:'violet',duration:780,
    via:(f,t)=>[{x:f.x+(t.x-f.x)*0.35,y:f.y-90},{x:t.x-150,y:t.y}],
    onDock:()=>{litRows=[...litRows,id];burst(to(),'violet','small');}});
  },k*170));
 }

 let untagging=$state<{line:number;tag:string}|null>(null);
 let untagError=$state('');
 async function untag(i:number,tag:string){
  const l=lines[i];const t=l?.turn;
  if(!t?.saved)return;
  untagError='';
  try{
   const was=t.saved.id;
   const fixed=await owner.untag(was,tag);
   supersede(was,fixed.nodeId);
   const next=await owner.memory(fixed.nodeId).catch(()=>null);
   if(next){cache([next]);mind.engine?.place(asField(next));}
   t.saved={...t.saved,id:fixed.nodeId,tags:t.saved.tags.filter(x=>x!==tag)};
   lines=[...lines];untagging=null;keep();
  }catch(e){untagError=e instanceof Error?e.message:String(e);}
 }

 let undone=$state<string[]>([]);
 let example=$state(false);
 let undoError=$state<{receipt:string;text:string}|null>(null);
 async function undoCame(receipt:string){
  undoError=null;
  try{await owner.undo(receipt);undone=[...undone,receipt];}
  catch(e){undoError={receipt,text:e instanceof Error?e.message:String(e)};}
 }

 const agoOf=(m:OwnerMemory)=>{const at=moment(m);return at===null?'date unknown':ago(new Date(at).toISOString());};

 function stored(l:Line[]):Line[]{
  return l.filter(x=>x.role!=='event'&&x.role!=='notice'&&!x.offRecord).map(({reveal:_,awaitingHandoff:_a,handoffTriggerId:_h,...x})=>x.turn?{...x,turn:{...x.turn,
   saved:x.turn.saved?{...x.turn.saved,memory:''}:null,
   came_back:x.turn.came_back.map(c=>({...c,content:''}))}}:x);
 }

 function keep(){
  const now=Date.now();
  library.chats=library.chats.map(c=>c.id!==library.current?c:{...c,lines:stored(lines),updatedAt:chats.said(lines)?now:c.updatedAt,title:c.named?c.title:chats.titleOf(lines)});
  if(prefs.keepChats)chats.save(library);
 }

 function startChat(){
  if(busy)return;
  keep();
  if(chats.said(lines)||!current){const c=chats.blank<Line>();library={current:c.id,chats:[c,...library.chats]};}
  lines=[];born=0;noticedAt=Date.now();resetView();showChats=false;
  if(prefs.keepChats)chats.save(library);
  input?.blur();
 }

 function openChat(id:string,query=''){
  if(busy)return;
  keep();
  const c=library.chats.find(x=>x.id===id);
  if(!c)return;
  library={...library,current:id};
  lines=c.lines;born=lines.length;noticedAt=lines.length?0:Date.now();resetView();showChats=false;
  if(prefs.keepChats)chats.save(library);
  void rehydrate();
  const q=query.trim().toLowerCase();
  const at=q?lines.findIndex(l=>l.text.toLowerCase().includes(q)):-1;
  if(at>=0){found=q;void tick().then(()=>thread?.querySelector(`[data-line="${at}"]`)?.scrollIntoView({block:'center',behavior:'smooth'}));setTimeout(()=>{if(found===q)found='';},4000);}
  else void scrollDown();
 }

 function renameChat(id:string){
  const t=renameText.trim().slice(0,80);
  library.chats=library.chats.map(c=>c.id===id?{...c,title:t||chats.titleOf(c.lines),named:!!t}:c);
  renaming=null;chats.saveManagement(library,prefs.keepChats);
 }
 function picked(el:HTMLInputElement){el.focus();el.select();}
 function pinChat(id:string){library.chats=library.chats.map(c=>c.id===id?{...c,pinned:!c.pinned}:c);chats.saveManagement(library,prefs.keepChats);}

 function deleteChat(id:string){
  confirmDelete=null;
  const gone=library.chats.find(c=>c.id===id);
  if(gone){undoChat={chat:gone,wasCurrent:id===library.current,persisted:chats.savedChat<Line>(id)};clearTimeout(undoTimer);undoTimer=setTimeout(()=>undoChat=null,10000);}
  const rest=library.chats.filter(c=>c.id!==id);
  if(id===library.current){
   const next=rest.filter(c=>chats.said(c.lines)).sort((a,b)=>b.updatedAt-a.updatedAt)[0]??chats.blank<Line>();
   library={current:next.id,chats:rest.some(c=>c.id===next.id)?rest:[next,...rest]};
   lines=next.lines;born=lines.length;resetView();
  }else library={...library,chats:rest};
  chats.saveManagement(library,prefs.keepChats);
 }

 function restoreChat(){
  if(!undoChat)return;
  const {chat,wasCurrent,persisted}=undoChat;undoChat=null;clearTimeout(undoTimer);
  library={current:wasCurrent?chat.id:library.current,chats:[chat,...library.chats.filter(c=>c.id!==chat.id)]};
  if(wasCurrent){lines=chat.lines;born=lines.length;resetView();}
  chats.saveManagement(library,prefs.keepChats,persisted??undefined);
 }

 async function copyChat(c:chats.Chat<Line>){
  try{await navigator.clipboard.writeText(chats.transcript(c,persona.user??'You',persona.companion));copied=c.id;setTimeout(()=>{if(copied===c.id)copied=null;},2000);}catch{/* selectable by hand */}
 }

 function resetView(){peek=null;draft='';detailsOpen=false;choosing=false;openCame=null;openSaved=null;openLens=null;openUsed=null;litRows=[];unlink();}

 /** Parallelized rehydration of recalled memory text from the local store. */
 async function rehydrate(){
  const cards=lines.flatMap(l=>l.turn?.came_back??[]).filter(c=>!c.content);
  if(!cards.length)return;
  const uniqueIds=[...new Set(cards.map(c=>c.memory_id))];
  const resolved=new Map<string,OwnerMemory|null>();
  await Promise.all(
   uniqueIds.map(async id=>{
    const hit=memories.get(id);
    if(hit){resolved.set(id,hit);return;}
    const m=await owner.memory(id).catch(()=>null);
    if(m)cache([m]);
    resolved.set(id,m);
   })
  );
  for(const c of cards){
   const m=resolved.get(c.memory_id);
   c.content=m?.content??'This memory is no longer shown.';
  }
  lines=[...lines];
 }

 const NAMES=['person','place','food','service','file','symbol'];
 function pretty(tag:string):string{
  const i=tag.indexOf(':');if(i<0)return tag.replaceAll('-',' ');
  const kind=tag.slice(0,i),value=tag.slice(i+1).replaceAll('-',' ');
  if(NAMES.includes(kind))return value;
  if(kind==='allergy')return `${value} allergy`;
  if(kind==='preference'){const j=value.indexOf('=');return j<0?value:`${value.slice(0,j)}: ${value.slice(j+1)}`;}
  return `${kind}: ${value}`;
 }

 function cameLabel(cb:Turn['came_back']):string{
  if(!cb.length)return '';
  const first=cb[0].shared_entity&&!isHandle(cb[0].shared_entity)?pretty(cb[0].shared_entity):'';
  if(cb.length===1)return first?`Remembered · ${first}`:'Remembered · a moment';
  return first?`Remembered · ${first} +${cb.length-1}`:`Remembered · ${cb.length} memories`;
 }

 const note=(e:string)=>e.includes('ANTHROPIC_API_KEY')?'Paste your Anthropic key above to start talking.':e;
 const today=()=>new Date().toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'});
 const scrollDown=async()=>{await tick();thread?.scrollTo({top:thread.scrollHeight,behavior:'smooth'});};

 function warm(){
  if(heatRaf)return;
  const step=()=>{
   const floor=focused||isListening?0.16:0;
   heat=Math.max(floor,heat*0.962);
   heatRaf=heat>floor+0.004?requestAnimationFrame(step):0;
  };
  heatRaf=requestAnimationFrame(step);
 }

 function linkTo(id:string|undefined,el:Element|null,tone:'violet'|'gold'='violet'){
  const e=mind.engine;
  if(!id||!e||!el)return;
  unlink();
  const r=el.getBoundingClientRect();
  e.focus(id);link=e.link(id,r.top+r.height/2,tone);
 }
 function unlink(){
  if(link!==null)mind.engine?.unthread(link);
  link=null;mind.engine?.focus(null);
 }

 const plain=(text:string)=>text.replace(/(\*\*|\*|__|_)(\S[^*_]*?\S|\S)\1/g,'$2');
 function words(text:string){
  const parts=plain(text).split(/(\s+)/);
  const count=parts.filter(p=>p.trim()).length;
  const step=Math.min(35,1600/Math.max(1,count));
  let t=0;
  const out=parts.map(w=>{const d=t;if(w.trim()){t+=step;if(/[.,;:!?]$/.test(w))t+=120;}return {w,d};});
  const scale=t>1900?1900/t:1;
  return out.map(x=>({w:x.w,d:x.d*scale/1000}));
 }

 function releaseAwaitingReply(triggerId:string){
  const timer=handoffTimers.get(triggerId);
  if(timer){clearTimeout(timer);handoffTimers.delete(triggerId);}
  let idx=-1;
  lines=lines.map((l,i)=>{
   if(l.awaitingHandoff&&(l.handoffTriggerId===triggerId||!triggerId)){
    idx=i;
    return {...l,awaitingHandoff:false,reveal:still?0:0.04};
   }
   return l;
  });
  if(idx>=0){
   const released=lines[idx];
   if(released.turn?.used.length){
    setTimeout(()=>mind.engine?.flare(released.turn!.used),240);
   }
   void scrollDown();
   if(voiceMode&&active){
    speakLine(idx,released,{autoResumeMic:true});
   }
  }
 }

 async function send(opts?:{fromVoice?:boolean}){
  primeRsbAudio();
  if(voiceMode||opts?.fromVoice)primeStaraVoiceAudio();
  const message=draft.trim();
  if(!message||busy)return;
  bargeInStopTts();
  if(voiceSession?.isListening()){
   voiceSession.stop();
  }
  voiceSession?.clearBuffer();
  detailsOpen=false;

  // Cap conversation history sent on owner.turn to the latest 24 messages.
  const priorTurns=lines
   .filter(l=>(l.role==='user'||l.role==='assistant')&&!l.error)
   .slice(-(MAX_TURN_HISTORY-1))
   .map(l=>({role:l.role as 'user'|'assistant',text:l.text}));
  const history:ChatLine[]=[{role:'assistant' as const,text:OPENER},...priorTurns].slice(-MAX_TURN_HISTORY) as ChatLine[];

  const quiet=offRecord;
  if(Date.now()-noticedAt>=NOTICE_EVERY){lines=[...lines,{role:'notice',text:AI_NOTICE}];noticedAt=Date.now();}
  lines=[...lines,{role:'user',text:message,...(quiet?{offRecord:true}:{})}];
  draft='';replyDraft='';busy=true;keep();

  const mine=lines[lines.length-1];
  pendingUser=mine;bornThisTurn=undefined;playedThisTurn.clear();
  const controller=new AbortController();
  turnAbort=controller;

  await scrollDown();
  const at=lines.indexOf(mine);
  mind.begin();

  const e0=mind.engine;
  const bubble=thread?.querySelector(`[data-line="${at}"] .text`)?.getBoundingClientRect();
  if(e0&&bubble&&panelLeft()>0&&!still){
   void fly({from:{x:bubble.left,y:bubble.top+bubble.height/2,r:5},to:()=>{const h=e0.heart();return {x:h.x,y:h.y,r:4};},tone:'violet',duration:700,
    via:(f,t)=>[{x:f.x-120,y:f.y},{x:t.x+e0.heart().r+160,y:t.y}],onDock:()=>{e0.takeIn();e0.setThinking(busy);}});
  }else e0?.setThinking(true);

  let savedId:string|undefined;
  try{
   const turn=await owner.turn(message,history,today(),false,!quiet,{
    companion:persona.companion,
    user:persona.user,
    ...style(),
    voice:Boolean(voiceMode||opts?.fromVoice),
    signal:controller.signal,
   });
   savedId=turn.saved?.id;
   mind.engine?.setThinking(false);
   mine.turn=turn;
   await tick();
   const rsbTier=emitTurnMoments(turn);

   void evaluateTimeCapsules({
    message,
    recalledEntities:turn.came_back.map(c=>c.shared_entity).filter(Boolean),
    recalledContents:turn.came_back.map(c=>c.content).filter(Boolean),
   }).then(hits=>{
    for(const cap of hits){
     emit('capsuleUnlocked',{id:cap.id,title:cap.title,message:cap.message,unlockedBy:cap.unlockedBy||'Deterministic causal trigger'});
    }
   }).catch(()=>{});

   void Promise.all([...new Set([...turn.used,...turn.came_back.map(c=>c.memory_id)])].filter(id=>!memories.has(id)).map(id=>owner.memory(id).then(m=>cache([m])).catch(()=>{})));

   const voiceKey=crypto.randomUUID();
   const triggerKey=savedId??'';
   const gpuSceneReady=typeof document!=='undefined'&&document.documentElement.classList.contains('gpu')&&!document.hidden&&!still;
   const holdForTier2=rsbTier==='remembered'&&gpuSceneReady;

   if(holdForTier2){
    lines=[...lines,{
     role:'assistant',
     text:turn.reply,
     turn,
     voiceKey,
     awaitingHandoff:true,
     handoffTriggerId:triggerKey,
     ...(quiet?{offRecord:true}:{}),
    }];
    // Safety fallback if scene is skipped or tab backgrounds before 3.35s handoff.
    const fb=setTimeout(()=>releaseAwaitingReply(triggerKey),3700);
    handoffTimers.set(triggerKey,fb);
   }else{
    const delay=still?0:0.06;
    lines=[...lines,{
     role:'assistant',
     text:turn.reply,
     turn,
     voiceKey,
     ...(replyDraft||turn.memoryEngine==='browser-rust-quote-v1'||turn.memoryEngine==='browser-h2sk-v1'?{}:{reveal:delay}),
     ...(quiet?{offRecord:true}:{}),
    }];
    const replyIdx=lines.length-1;
    setTimeout(()=>mind.engine?.flare(turn.used),(delay+0.25)*1000);
    if(voiceMode&&active){
     speakLine(replyIdx,lines[replyIdx],{autoResumeMic:true});
    }
   }
  }catch(err){
   mind.engine?.setThinking(false);
   if((err as Coded).code==='aborted'){
    draft=draft||message;
   }else{
    mine.error=err instanceof Error?err.message:String(err);
    mine.errorCode=(err as Coded).code;
    if(mine.errorCode==='hosted_quota'||mine.errorCode==='hosted_unavailable')draft=message;
    if((err as Coded).code==='free_limit_messages'){draft=message;emit('pro',true);}
    if((err as Coded).code==='age_unconfirmed'){draft=message;app=app?{...app,adult:false}:app;}
   }
   status=await owner.status().catch(()=>status);
  }finally{
   if(turnAbort===controller)turnAbort=null;
   mind.end(savedId??pendingUser?.turn?.saved?.id);
   busy=false;
   replyDraft='';
   pendingUser=undefined;
   keep();
   void refreshPlan();
   await scrollDown();
  }
 }

 async function resumeOnDevice(line:Line){
  if(busy)return;busy=true;
  try{
   await(await import('./lib/web/model')).selectModel(true);
   status=await owner.status({force:true});emit('aiChanged',status);draft=line.text;
   await tick();input?.focus();
  }catch(e){line.error=e instanceof Error?e.message:String(e);line.errorCode=undefined;lines=[...lines];}
  finally{busy=false;keep();}
 }

 function onInput(){
  heat=Math.min(1,heat+0.24);warm();
  mind.engine?.setIdle(false);
  const r=composer?.getBoundingClientRect();
  const top=input?.ownerDocument.defaultView?.visualViewport?.offsetTop??0;
  if(r)mind.engine?.keystroke(r.top+r.height/2-top);
 }
 function onKey(ev:KeyboardEvent){
  if(ev.key==='Enter'&&!ev.shiftKey&&!ev.isComposing){ev.preventDefault();void send();}
 }
 function ask(m:OwnerMemory){draft=askAbout(m);peek=null;void tick().then(()=>input?.focus());}

 onMount(()=>{
  voiceSupported=isVoiceInputSupported();
  voiceSession=createVoiceSession({
   autoSubmit:false,
   autoSubmitPauseMs:1050,
   onStateChange:(s)=>{
    voiceState=s;
    if(s==='listening')warm();
    if(s!=='listening'&&s!=='starting')micRms=0;
   },
   onEnvelope:(rms,treble)=>{
    micRms=rms;
    mind.engine?.setVoiceEnvelope(rms,treble);
   },
   onSpeechDetected:()=>{
    if(speakingLine!==null)bargeInStopTts();
   },
   onTranscript:({combined})=>{
    draft=combined;
    heat=Math.min(1,heat+0.14);
    warm();
    mind.engine?.setIdle(false);
   },
   onAutoSubmit:(finalText)=>{
    if(!active||busy||outOfMessages||ageAsked)return;
    draft=finalText;
    void send({fromVoice:true});
   },
   onError:(msg)=>{
    voiceError=msg;
   },
  });

  const unsubStatus=subscribeOwnerStatus(s=>{status=s;});
  const unsubHandoff=onRsbHandoff(detail=>{
   releaseAwaitingReply(detail.triggerId);
  });

  const modelProgress=(event:Event)=>{localProgress=(event as CustomEvent).detail;};
  window.addEventListener('stara-local-progress',modelProgress);
  const modelReply=(event:Event)=>{if(busy){replyDraft=(event as CustomEvent<string>).detail;void scrollDown();}};
  window.addEventListener('stara-local-reply',modelReply);
  const memoryReady=(event:Event)=>{
   const data=(event as CustomEvent<{message:string;turn:Turn}>).detail;
   if(!busy||!pendingUser||data.message!==pendingUser.text)return;
   pendingUser.turn=data.turn;
   lines=[...lines];
   emitTurnMoments(data.turn);
   void scrollDown();
  };
  window.addEventListener('stara-reflex-result',memoryReady);

  if(!status)void owner.status().then(s=>status=s).catch(()=>{});
  void refreshPlan();
  void owner.prefs().then(p=>app=p).catch(()=>{});
  void rehydrate();

  const queued=takeCompose();
  if(queued){draft=queued;void tick().then(()=>input?.focus());}
  const add=(ev:ChatEvent)=>{lines=[...lines,{role:'event',text:ev.text,event:ev}];keep();void scrollDown();};
  takeEvents().forEach(add);

  // hardcode-scan: protocol (event bus listener bindings)
  const offs=[
   on('aiChanged',s=>{status=s;}),
   on('newChat',()=>startChat()),
   on('chats',()=>{detailsOpen=false;showChats=true;}),
   on('chatsCleared',()=>{const c=chats.blank<Line>();library={current:c.id,chats:[c]};lines=[];born=0;noticedAt=Date.now();resetView();}),
   on('firstWords',text=>{draft=text;void tick().then(()=>void send());}),
   on('offRecord',v=>{offRecord=v;}),
   on('choose',()=>{detailsOpen=false;choosing=true;showChats=false;}),
   on('peek',p=>{if(p?.pinned||!peek?.pinned)peek=p;}),
   on('hover',id=>hoverId=id),
   on('compose',text=>{draft=text;setTimeout(()=>input?.focus(),180);}),
   on('event',add),
   on('undone',receipt=>{if(!undone.includes(receipt))undone=[...undone,receipt];}),
   on('example',v=>{example=v;if(v)void tick().then(()=>thread?.querySelector('.example')?.scrollIntoView({block:'end'}));}),
   on('plan',p=>{plan=p;if(p.tier==='pro'&&lines.some(l=>l.turn?.held&&!l.cameHome)){lines=lines.map(l=>l.turn?.held?{...l,cameHome:true}:l);keep();}}),
   on('imported',()=>{void refreshPlan();void owner.status({force:true}).then(s=>status=s).catch(()=>{});}),
  ];
  void scrollDown();
  return()=>{
   window.removeEventListener('stara-local-progress',modelProgress);
   window.removeEventListener('stara-local-reply',modelReply);
   window.removeEventListener('stara-reflex-result',memoryReady);
   unsubStatus();
   unsubHandoff();
   for(const t of handoffTimers.values())clearTimeout(t);
   handoffTimers.clear();
   voiceSession?.destroy();
   voiceSession=null;
   stopStaraVoice();
   offs.forEach(off=>off());
   unlink();
   cancelAnimationFrame(heatRaf);
   clearTimeout(undoTimer);
  };
 });
</script>

<main class="talk" onpointerdown={(ev)=>{if(detailsOpen&&!(ev.target as Element|null)?.closest('.chat-details'))detailsOpen=false;}}>
 <header class="talk-header">
  <details class="chat-details" bind:open={detailsOpen}>
   <summary aria-label={`${persona.companion} chat details`}>
    <span class="companion-title">{persona.companion}</span>
    <span class="dot" class:live={status?.connected} aria-hidden="true"></span>
    <span class="chevron" aria-hidden="true">⌄</span>
   </summary>
   <div class="details-body">
    <p class="who"><span class="name">{persona.companion}</span><span class="role">your companion</span>
     {#if plan?.tier==='pro'}<span class="badge">✦ Salience Pro</span>{/if}</p>
    {#if status?.connected && status.health}
     <p class="line"><span class="dot live"></span><span><b>{status.health.totalMemories.toLocaleString()}</b> memories in your universe</span></p>
     {#if status.ai && answering}
      <p class="line"><span class="dot live"></span><span>Answering with {answering}</span><button class="textlink" onclick={chooseAI}>change</button></p>
     {/if}
     {#if status.ai && where}
      <p class="line" class:safe={onMac}><span class="dot" class:live={onMac} class:away={!onMac}></span><span>{privacy}</span></p>
     {/if}
     {#if plan && free}
      <p class="line free"><span class="dot gold"></span><span>Free: <b>{left(plan.messagesUsed,plan.messagesLimit)}</b> messages left, <b>{plan.memories}</b> memories, <b>{left(plan.moments,plan.momentsLimit)}</b> remembered moments left{#if plan.held+plan.heldImports}<span class="waiting"> · ✦ {plan.held+plan.heldImports} waiting</span>{/if}</span><button class="textlink gold" onclick={()=>{detailsOpen=false;emit('pro',true);}}>Go Pro</button></p>
     {/if}
    {:else if status}
     <p class="line"><span class="dot"></span><span>Your memory engine isn’t answering yet</span></p>
     {#if status.ai && answering}<p class="line"><span class="dot live"></span><span>Answering with {answering}</span><button class="textlink" onclick={chooseAI}>change</button></p>{/if}
    {/if}
    <p class="line chatline"><span class="dot" class:live={chats.said(lines)}></span><span>{current&&chats.said(lines)?current.title:'New conversation'} · {lines.filter(l=>l.role==='user').length} messages</span></p>
   </div>
  </details>

  <div class="header-actions" role="toolbar" aria-label="Conversation controls">
   <button type="button" class="hdr-btn voice-toggle" class:on={voiceMode} aria-pressed={voiceMode}
    title={voiceMode?'Turn off hands-free Voice Mode':'Speak back-and-forth with Stara'}
    onclick={toggleVoiceMode}>
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10v0M7 6.5v7M10 4v12M13 6.5v7M16 9v2"/></svg>
    <span>{voiceMode?'Voice on':'Voice'}</span>
   </button>
   <button type="button" class="hdr-btn" class:on={showChats} aria-pressed={showChats}
    onclick={()=>{detailsOpen=false;showChats=!showChats;}}>
    <span>{showChats?'Back':'Chats'}{!showChats&&savedChatCount>0?` (${savedChatCount})`:''}</span>
   </button>
   <button type="button" class="hdr-btn" disabled={busy} aria-label="New chat" onclick={startChat}>
    <span>+ New</span>
   </button>
  </div>
 </header>

 {#if status && (!status.ai || choosing)}
  <aside class="choose" aria-label="Choose your AI">
   <p class="chooselead"><b>Choose the AI you talk to.</b> Any AI works: Stara remembers for it the same way. {#if status.ai}<button class="textlink" onclick={()=>choosing=false}>close</button>{/if}</p>
   <AiChooser onReady={ready} done={!!status.ai}/>
  </aside>
 {/if}

 {#if showChats}
  <section class="chats" aria-label="Your chats">
   <p class="chats-bar"><b>Your chats</b><button class="textlink" onclick={()=>showChats=false}>back to chat</button></p>
   <label class="sr" for="chat-search">Search your chats</label>
   <input id="chat-search" class="chatsearch" type="search" bind:value={chatQuery} placeholder="Search your chats" autocomplete="off"/>
   {#if undoChat}<p class="chathint undo" role="status">“{undoChat.chat.title}” was deleted from this device. <button class="textlink" onclick={restoreChat}>undo</button></p>{/if}
   {#if !prefs.keepChats}<p class="chathint">Keeping chats is off in Settings: new conversations aren’t saved on this device.</p>{/if}
   {#each listed as g (g.label)}
    <p class="chatgroup">{g.label}</p>
    <ol class="chatlist">
     {#each g.chats as c (c.id)}
      <li class:on={c.id===library.current}>
       {#if renaming===c.id}
        <form class="renameform" onsubmit={(e)=>{e.preventDefault();renameChat(c.id);}}>
         <input bind:value={renameText} maxlength="80" aria-label="Name this chat" use:picked onkeydown={(e)=>{if(e.key==='Escape'){e.preventDefault();renaming=null;}}}/>
         <button class="textlink" type="submit">save</button><button class="textlink" type="button" onclick={()=>renaming=null}>cancel</button>
        </form>
       {:else}
        <button class="chatopen" onclick={()=>openChat(c.id,chatQuery)}><span class="ctitle">{#if c.pinned}<span class="pin" aria-label="Pinned">✦ </span>{/if}{c.title}</span>
         <span class="cmeta">{ago(new Date(c.updatedAt).toISOString())} · {saidCount(c)} {saidCount(c)===1?'message':'messages'}{c.id===library.current?' · open now':''}</span></button>
        {#if confirmDelete===c.id}
         <p class="cacts warn">Delete this chat from this device? What {persona.companion} remembered stays in your memory engine.
          <button class="textlink warn" onclick={()=>deleteChat(c.id)}>delete it</button><button class="textlink" onclick={()=>confirmDelete=null}>keep it</button></p>
        {:else}
         <p class="cacts">
          <button class="textlink" onclick={()=>pinChat(c.id)}>{c.pinned?'unpin':'pin'}</button>
          <button class="textlink" onclick={()=>{renaming=c.id;renameText=c.title;}}>rename</button>
          <button class="textlink" onclick={()=>void copyChat(c)}>{copied===c.id?'copied ✓':'copy'}</button>
          <button class="textlink" onclick={()=>confirmDelete=c.id}>delete</button>
         </p>
        {/if}
       {/if}
      </li>
     {/each}
    </ol>
   {:else}
    <p class="chathint">{chatQuery.trim()?`No chat mentions “${chatQuery.trim()}”.`:'Your conversations will gather here.'}</p>
   {/each}
  </section>
 {:else}

 {#snippet staraSigil(mode:'rest'|'gold'|'pulse',live=false)}
  <button type="button" class="avatar" class:gold={mode==='gold'} class:pulse={mode==='pulse'} class:live={live||mode==='pulse'} aria-label="Pulse Stara's heart"
   onclick={(ev)=>{const r=ev.currentTarget.getBoundingClientRect();mind.engine?.thread([r.left+r.width/2,r.top+r.height/2],'heart',mode==='gold'?'gold':'violet',0.95,0.38);mind.engine?.tapHeart();}}>
   <svg viewBox="0 0 28 28" aria-hidden="true">
    <g class="orb-a"><ellipse cx="14" cy="14" rx="11.6" ry="4.5" transform="rotate(-34 14 14)"/></g>
    <g class="orb-b"><ellipse cx="14" cy="14" rx="11.6" ry="4.5" transform="rotate(34 14 14)"/></g>
    <path class="sigil-star" d="M14 3.8 L15.5 12.5 L24.2 14 L15.5 15.5 L14 24.2 L12.5 15.5 L3.8 14 L12.5 12.5 Z"/>
    <path class="sigil-heart" d="M14 17.6 C14 17.6 10.3 15.1 10.3 12.7 C10.3 11.4 11.3 10.5 12.4 10.5 C13.2 10.5 13.7 11.0 14 11.6 C14.3 11.0 14.8 10.5 15.6 10.5 C16.7 10.5 17.7 11.4 17.7 12.7 C17.7 15.1 14 17.6 14 17.6 Z"/>
   </svg>
  </button>
 {/snippet}

 <section class="thread" bind:this={thread} aria-live="polite">
  <p class="ainotice" role="note">{AI_NOTICE}</p>
  <article class="assistant">
   {@render staraSigil('rest',speakingLine===-1)}
   <div class="said">
    <p>{OPENER}</p>
    <div class="reply-acts">
     <button type="button" class="listen-pill" class:speaking={speakingLine===-1} aria-pressed={speakingLine===-1}
      aria-label={speakingLine===-1?'Stop listening':'Listen to greeting'}
      onclick={()=>speakLine(-1,{text:OPENER})}>
      {#if speakingLine===-1}<span class="voice-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span>{voiceWarmPct!==null?`Voice ${voiceWarmPct}%`:'Stop'}</span>{:else}<span>◈ Listen</span>{/if}
     </button>
    </div>
   </div>
  </article>

  {#if lines.length===0&&entityIndex.size===0&&__WEB__&&!busy}
   <div class="fresh-sparks demo-invite" aria-label="Try a living demo universe">
    <button type="button" class="spark-line guarded" disabled={demoLoading} onclick={()=>void startDemoLife()}>
     <span class="spark-glyph" aria-hidden="true">✦</span>
     <span class="spark-topic">{demoLoading?'waking a living universe…':'step into a living demo life'}</span>
     <span class="spark-meta">· watch Stara remember →</span>
    </button>
    {#if demoError}<p class="chathint" role="alert">{demoError}</p>{/if}
   </div>
  {:else if demoActive&&demoPrompts.length>0&&!busy}
   <div class="fresh-sparks demo-invite" aria-label="Demo universe prompts">
    {#each demoPrompts.slice(0,2) as q (q)}
     <button type="button" class="spark-line guarded" onclick={()=>{draft=q;void tick().then(()=>input?.focus());}}>
      <span class="spark-glyph" aria-hidden="true">✦</span>
      <span class="spark-topic">“{q}”</span>
     </button>
    {/each}
    <p class="umeta"><span>demo universe active</span><button type="button" class="textlink" disabled={demoLoading} onclick={()=>void exitDemoLife()}>exit demo &amp; start fresh</button></p>
   </div>
  {:else if lines.length===0&&freshSparks.length>0}
   <div class="fresh-sparks" aria-label="Threads in your universe">
    {#each freshSparks as sp (sp.key)}
     <button type="button" class="spark-line" class:guarded={sp.guarded}
      onpointerenter={(ev)=>{mind.engine?.flare(sp.ids);linkTo(sp.latest.id,ev.currentTarget,sp.guarded?'gold':'violet');}} onpointerleave={unlink}
      onclick={()=>{mind.engine?.flare(sp.ids);draft=`What should we keep in mind about ${sp.label} today?`;void tick().then(()=>input?.focus());}}>
      <span class="spark-glyph" aria-hidden="true">✦</span>
      <span class="spark-topic">{sp.label}</span>
      <span class="spark-meta">· {sp.ids.length} {sp.ids.length===1?'memory':'memories'}{sp.guardLabel?` · ${sp.guardLabel}`:''} →</span>
     </button>
    {/each}
   </div>
  {/if}

  {#each lines as line, i (i)}
   {#if line.role==='notice'}
    <p class="ainotice" role="note" data-line={i}>{line.text}</p>
   {:else if line.role==='event'}
    <p class="event {line.event?.kind??''}" data-line={i}
     onpointerenter={(ev)=>linkTo(line.event?.memoryId,ev.currentTarget,line.event?.kind==='other'?'violet':'gold')} onpointerleave={unlink}>
     <span class="spark" aria-hidden="true">✦</span><span>{line.text}</span>
     {#if line.event?.kind!=='other'}<button class="textlink gold" onclick={()=>emit('goto',{tab:'came',receiptId:line.event?.receiptId})}>{line.event?.receiptId?'what to do →':'see them →'}</button>{/if}
    </p>
   {:else if line.role==='user'}
    {@const t=line.turn}
    <article class="user" data-line={i} class:old={i<born} class:saved={!!t?.saved} class:personal={!!t?.saved&&isPersonal(t.saved.tags)} class:cause={!!t?.came_back.length} class:linked={!!hoverId&&t?.saved?.id===hoverId}
     onpointerenter={(ev)=>{if(t?.saved)linkTo(t.saved.id,ev.currentTarget.querySelector('.text'),t.came_back.length?'gold':'violet');}} onpointerleave={unlink}>
     <p class="text" class:found={!!found&&line.text.toLowerCase().includes(found)}>{line.text}</p>
     {#if t?.crisis}
      <div class="chips"><span class="chip">not saved · your safety comes first</span></div>
     {:else if t?.saved}
      <div class="chips" aria-label="Remembered">
       {#if t.learned}
        <span class="chip lead">learned</span><span class="chip personal" title={t.learned}>{t.learned}</span>
       {:else}
        <button type="button" class="chip lead action" aria-expanded={openSaved===i} onclick={()=>openSaved=openSaved===i?null:i}>remembered</button>
        {#each t.saved.tags as tag}<span class="chip tagged" class:personal={isPersonal([tag])} title={tag}><button type="button" class="tagword" onpointerenter={()=>{const ids=[...memories.values()].filter(m=>!m.supersededBy&&m.tags?.includes(tag)).map(m=>m.id);if(ids.length)mind.engine?.flare(ids);}} onclick={()=>{const hit=[...memories.values()].find(m=>!m.supersededBy&&m.tags?.includes(tag));if(hit){mind.engine?.flare([hit.id]);peek={memory:hit,pinned:true};}}}>{pretty(tag)}</button><button class="untag" aria-label={`Remove ${pretty(tag)} from this memory`} onclick={()=>{untagging={line:i,tag};untagError='';}}>×</button></span>{:else}<span class="chip">as a note</span>{/each}
       {/if}
      </div>
      {#if openSaved===i}
       <div class="saved-lens">
        <p class="saved-quote">“{t.saved.memory}”</p>
        <p class="saved-meta">
         <span>{t.saved.id}</span>
         <button type="button" class="textlink gold" onclick={(ev)=>holdInHeart(i,ev.currentTarget,t.saved?.id)}>{heldLines.includes(i)?'✦ held in heart':'✦ hold in heart'}</button>
         <button type="button" class="textlink" onclick={()=>{if(t.saved){const full=memories.get(t.saved.id)??{id:t.saved.id,content:t.saved.memory,nodeType:'note',tags:t.saved.tags,createdAt:new Date().toISOString(),retentionStrength:1};emit('proofOfCare',full);}}}>✦ proof-of-care</button>
         <button type="button" class="textlink" onclick={()=>emit('goto',{tab:'came',memoryId:t.saved?.id})}>show in universe →</button>
        </p>
       </div>
      {/if}
     {:else if t?.held}
      <div class="chips"><button class="chip held" onclick={()=>emit('pro',true)} title={t.held.memory}>{line.cameHome?'✦ came home with Pro':'✦ waiting for Pro · 5 free moments used'}</button></div>
     {:else if t?.save_skipped==='health_off'||t?.save_skipped==='health_consent'}
      <div class="chips"><span class="chip">not saved · health details are off{app?.health===null?' until you choose':''}</span></div>
     {:else if t?.save_skipped}
      <div class="chips"><button class="chip" onclick={()=>emit('pro',true)}>not saved · upgrade for unlimited moments</button></div>
     {:else if t?.save_error}
      <div class="chips"><span class="chip warn">not saved · {t.save_error}</span></div>
     {:else if t?.asked}
      <div class="chips"><span class="chip">{'Word' in t.asked?`asked what “${t.asked.Word}” means`:`asked if you meant ${t.asked.Name[1]}`}</span></div>
     {:else if line.offRecord}
      <div class="chips"><span class="chip">off the record</span></div>
     {:else if t}
      <div class="chips"><span class="chip">nothing to remember</span></div>
     {/if}
     {#if untagging?.line===i && t?.saved}
      <p class="note ask" role="group" aria-label="Remove a label">Take “{pretty(untagging.tag)}” off this memory? {persona.companion} saves it again without that label; the old version stays in your log.
       <button class="textlink" onclick={()=>{if(untagging)void untag(i,untagging.tag);}}>remove it</button>
       <button class="textlink" onclick={()=>{untagging=null;untagError='';}}>keep it</button></p>
      {#if untagError}<p class="note" role="alert">{untagError}</p>{/if}
     {/if}
     {#if line.error}<p class="note" role="alert">{note(line.error)}{#if __WEB__&&(line.errorCode==='hosted_quota'||line.errorCode==='hosted_unavailable')} · <button class="textlink" onclick={()=>void resumeOnDevice(line)}>Switch to on-device AI</button> · <button class="textlink" onclick={chooseAI}>Choose another AI</button>{/if}</p>{/if}
    </article>
   {:else}
    <article class="assistant reply" class:old={i<born} data-line={i}>
     {@render staraSigil(line.turn?.came_back.length?'gold':'rest',Boolean(speakingLine===i||line.awaitingHandoff))}
     <div class="said">
      {#if line.awaitingHandoff}
       <p class="handoff-wait" aria-live="polite">✦ Remembering…</p>
      {:else}
       <p class:found={!!found&&line.text.toLowerCase().includes(found)}>{#each words(line.text) as w}{#if w.w.trim()}{@const ent=matchGroundedEntityToken(w.w,line.turn)}{#if ent}<button type="button" class="living-word" class:w={line.reveal!=null&&!still} class:guarded={ent.guarded} style:--d={`${(line.reveal??0)+w.d}s`} onpointerenter={(ev)=>{mind.engine?.flare(ent.ids);linkTo(ent.groundedMemory.id,ev.currentTarget,ent.guarded?'gold':'violet');}} onpointerleave={unlink} onclick={()=>openLens=openLens?.line===i&&openLens.key===ent.key?null:{line:i,key:ent.key,memory:ent.groundedMemory}}>{w.w}</button>{:else if line.reveal!=null&&!still}<span class="w" style:--d={`${(line.reveal??0)+w.d}s`}>{w.w}</span>{:else}{w.w}{/if}{:else}{w.w}{/if}{/each}</p>
       {#if openLens?.line===i}
        {@const lens=entityIndex.get(openLens.key)}
        {#if lens}
         <div class="inline-lens" class:goldline={lens.guarded}>
          <p class="cl-who">{lens.label} · {lens.ids.length} {lens.ids.length===1?'memory':'memories'}{lens.guardLabel?` · ${lens.guardLabel}`:''}</p>
          <p class="cl-old">“{openLens.memory.content}”</p>
          <p class="umeta">
           <button type="button" class="textlink" onclick={()=>{if(openLens)ask(openLens.memory);openLens=null;}}>ask deeper ↵</button>
           <button type="button" class="textlink gold" onclick={()=>emit('goto',{tab:'came',memoryId:openLens!.memory.id})}>open in universe →</button>
           <button type="button" class="textlink" onclick={()=>openLens=null}>close</button>
          </p>
         </div>
        {/if}
       {/if}

       {#if line.turn?.crisis}
        <div class="help" role="note" aria-label="Where to reach a person now">
         <p class="hlead">{line.turn.crisis==='someone-else'?'You can reach people who help with this, for them and for you, any time, free and confidential:':'You don’t have to carry this alone. You can talk to someone now, any time, free and confidential:'}</p>
         <p>Call or text <b>988</b>, or <button class="textlink" onclick={()=>void owner.helpOpen('988').catch(()=>{})}>chat with 988</button> <span class="where">US</span></p>
         <p>Text <b>HOME</b> to <b>741741</b> <span class="where">US</span></p>
         <p>Anywhere else: <button class="textlink" onclick={()=>void owner.helpOpen('world').catch(()=>{})}>find a helpline near you</button></p>
         <p class="urgent">In danger right now? Call 911 or your local emergency number.</p>
        </div>
       {/if}

       {#if line.turn?.came_back.length}
        {@const cb=line.turn.came_back}
        <button class="cameback" class:fresh={i>=born&&line.reveal!=null} aria-expanded={openCame===i} data-receipt={cb[0].receipt_id}
         style:--d={`${Math.max(0,(line.reveal??0)+0.35)}s`}
         onpointerenter={(ev)=>linkTo(cb[0].memory_id,ev.currentTarget,'gold')} onpointerleave={unlink}
         onclick={()=>openCame=openCame===i?null:i}>
         <span class="spark" aria-hidden="true">✦</span><span>{cameLabel(cb)}</span><span class="came-caret" aria-hidden="true">{openCame===i?'▴':'▾'}</span>
        </button>
        {#if openCame===i}
         <ol class="stars goldline">
          {#each cb as c (c.memory_id)}
           <li class="lit gold" data-came={c.memory_id} data-receipt={c.receipt_id} onpointerenter={(ev)=>linkTo(c.memory_id,ev.currentTarget,'gold')} onpointerleave={unlink}>
            <span class="udot" style:--c="#ffd58a" aria-hidden="true"></span>
            <p class="cl-who">{c.shared_entity&&!isHandle(c.shared_entity)?pretty(c.shared_entity):'Stara noticed'} · <span>{score(c.old_score)}</span> → <b>{score(c.new_score)}</b> {__WEB__?'importance':'days'}</p>
            <p class="cl-old">{c.content?voice(c.content,persona.user,isImported(memories.get(c.memory_id))):c.memory_id}</p>
            {#if c.why}
             <p class="cl-why">{c.why}</p>
             {#if c.path&&c.path.length===1&&c.path[0].startsWith('applies:')}<p class="cl-why">Stara filed it for this kind of moment when it was saved.</p>
             {:else if c.path&&c.path.length>1}<p class="cl-why">Joined by {c.path.map(p=>p.includes(':')&&!p.includes(' ')?pretty(p):`“${p}”`).join(' → ')}, never connected before.</p>
             {:else if c.path&&c.path.length===1&&c.path[0].startsWith('person:')}<p class="cl-why">It’s about {pretty(c.path[0])}, who you named.</p>
             {:else if c.path&&c.path.length===1}<p class="cl-why">Both carry {pretty(c.path[0])}.</p>{/if}
            {:else if c.shared_entity&&!isHandle(c.shared_entity)}
             <p class="cl-why">Connected through {pretty(c.shared_entity)}.</p>
            {/if}
            {#if c.receipt_id}<code class="proof-id">{c.receipt_id}</code>{/if}
            <p class="umeta">
             <button class="textlink gold" onclick={()=>emit('goto',{tab:'came',receiptId:c.receipt_id??undefined})}>Open in Universe →</button>
             {#if c.shared_entity&&!isHandle(c.shared_entity)}<button class="textlink" onclick={()=>{draft=`What should I keep in mind about ${pretty(c.shared_entity)}?`;void tick().then(()=>input?.focus());}}>Ask about it</button>{/if}
             {#if c.receipt_id}<button class="textlink" disabled={undone.includes(c.receipt_id)} onclick={()=>{if(c.receipt_id)void undoCame(c.receipt_id);}}>{undone.includes(c.receipt_id)?'Undone ✓':'Undo'}</button>{/if}
            </p>
            {#if undoError&&undoError.receipt===c.receipt_id}<p class="cl-why" role="alert">{undoError.text}</p>{/if}
           </li>
          {/each}
         </ol>
        {/if}
       {/if}

       {#if line.turn?.used.length}
        {@const used=line.turn.used}
        {@const turnCame=line.turn.came_back}
        <div class="proof">
         {#each used as id, k (id)}
          {@const m=memories.get(id)}
          {@const gold=turnCame.some(c=>c.memory_id===id)}
          <button class="pdot" class:gold style:--c={kindColor(m?.nodeType??'note')} style:--k={`${(line.reveal??0)+0.3+k*0.14}s`}
           aria-label={`Memory behind this reply: ${m?memoryVoice(m,persona.user):id}`} title={m?memoryVoice(m,persona.user):'Open the memories behind this reply'}
           onpointerenter={(ev)=>linkTo(id,ev.currentTarget,gold?'gold':'violet')} onpointerleave={unlink}
           onclick={()=>void showUsed(i,used,id)}></button>
         {/each}
         <button class="plabel" aria-expanded={openUsed===i} onclick={()=>void showUsed(i,used)}>{used.length} {used.length===1?'memory':'memories'} behind this reply <span aria-hidden="true">{openUsed===i?'▴':'▾'}</span></button>
        </div>
        {#if openUsed===i}
         <ol class="stars" data-used={i}>
          {#each used as id (id)}
           {@const m=memories.get(id)}
           <li data-mem={id} class:lit={litRows.includes(id)} class:gold={turnCame.some(c=>c.memory_id===id)}
            onpointerenter={(ev)=>linkTo(id,ev.currentTarget,turnCame.some(c=>c.memory_id===id)?'gold':'violet')} onpointerleave={unlink}>
            <span class="udot" style:--c={kindColor(m?.nodeType??'note')} aria-hidden="true"></span>
            <p class="utext" class:gone={!m&&missing.includes(id)}>{m?.content??(missing.includes(id)?'This memory isn’t in your universe anymore.':'Reading this memory…')}</p>
            {#if m}<p class="umeta"><span>{m.nodeType} · {agoOf(m)}</span>
             <button class="textlink" onclick={()=>ask(m)}>ask about it</button>
             <button class="textlink" onclick={()=>emit('goto',{tab:'came',memoryId:id})}>show in universe</button></p>{/if}
           </li>
          {/each}
         </ol>
        {/if}
       {/if}

       <div class="reply-acts">
        <button type="button" class="listen-pill" class:speaking={speakingLine===i} aria-pressed={speakingLine===i}
         aria-label={speakingLine===i?'Stop listening':'Listen to reply'}
         onclick={()=>speakLine(i,line)}>
         {#if speakingLine===i}<span class="voice-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span>{voiceWarmPct!==null?`Voice ${voiceWarmPct}%`:'Stop'}</span>{:else}<span>◈ Listen</span>{/if}
        </button>
        <button type="button" class="act-word" class:gold={heldLines.includes(i)} onclick={(ev)=>holdInHeart(i,ev.currentTarget,line.turn?.used[0])}>{heldLines.includes(i)?'✦ held in heart':'✦ hold close'}</button>
        <button type="button" class="act-word" onclick={()=>pullThread(line)}>↳ pull thread</button>
        {#if line.turn?.came_back.length&&captureSupported()}
         {@const cb0=line.turn.came_back[0]}
         <button type="button" class="act-word gold" onclick={()=>emit('recordMoment',{memoryId:cb0.memory_id,triggerId:line.turn?.saved?.id??'',entity:cb0.shared_entity,before:cb0.old_score,after:cb0.new_score,receiptId:cb0.receipt_id,source:'talk',h2sk:cb0.h2sk})}>↓ capture</button>
        {/if}
       </div>
      {/if}
     </div>
    </article>
   {/if}
  {/each}

  {#if example}
   <div class="example" role="note" aria-label="An example of a memory coming back. Nothing is saved.">
    <p class="exlabel">✦ Example · nothing is saved</p>
    <article class="user saved personal cause">
     <p class="text">Maya just found out she’s allergic to peanuts.</p>
     <div class="chips"><span class="chip lead">remembered</span><span class="chip">Maya</span><span class="chip personal">peanut allergy</span></div>
    </article>
    <article class="assistant reply">
     {@render staraSigil('gold',false)}
     <div class="said">
      <p>I remember that dinner with Maya, when she felt off afterwards. It could be worth checking what was in that meal.</p>
      <span class="cameback fresh" style:--d="0.5s"><span class="spark" aria-hidden="true">✦</span>Remembered · Maya</span>
      <ol class="stars goldline">
       <li class="lit gold">
        <span class="udot" style:--c="#ffd58a" aria-hidden="true"></span>
        <p class="cl-who">Maya · <span>{__WEB__?'1.00':'2.40'}</span> → <b>{__WEB__?'1.50':'3.60'}</b> {__WEB__?'importance':'days'}</p>
        <p class="cl-old">Dinner with Maya last month. She felt off afterwards.</p>
        <p class="cl-why">Connected through Maya, with a one-tap Undo in its disclosure.</p>
       </li>
      </ol>
     </div>
    </article>
   </div>
  {/if}

  {#if busy}
   <article class="assistant" class:thinking={!replyDraft}>
    {@render staraSigil('pulse',true)}
    <p aria-live="polite" aria-atomic="false">{replyDraft||(localProgress?.phase==='download'?`Warming sovereign neural engine · ${Math.min(100,Math.round(localProgress.loaded/Math.max(1,localProgress.total)*100))}%`:localProgress?.phase==='loading'?`Opening Stara 350M…`:localProgress?.phase==='generating'?localProgress.detail||'Writing your reply…':'Thinking…')}{#if __WEB__&&localProgress} <button class="textlink" onclick={()=>void cancelLocal()}>cancel</button>{/if}</p>
   </article>
  {/if}
 </section>
 {/if}

 {#if peek}
  <div class="peek" class:pinned={peek.pinned} role="status">
   <span class="pdot" style:--c={kindColor(peek.memory.nodeType)} aria-hidden="true"></span>
   <span class="ptext">{memoryVoice(peek.memory,persona.user)}</span>
   <span class="when">{agoOf(peek.memory)}</span>
   <span class="acts">
    <button class="textlink" onclick={()=>{if(peek)ask(peek.memory);}}>ask about it ↵</button>
    {#if peek.pinned}
     <button class="textlink" onclick={()=>{const m=peek?.memory;peek=null;if(m)emit('goto',{tab:'came',memoryId:m.id});}}>open in universe</button>
     <button class="textlink x" aria-label="Close" onclick={()=>peek=null}>×</button>
    {/if}
   </span>
  </div>
 {/if}

 {#if ageAsked}
  <div class="offrecord ask" role="group" aria-label="Your age">
   {#if under18}
    <span aria-hidden="true">◌</span> Stara is made for adults, so {persona.companion} can’t chat with you here. If you need someone to talk to now, call or text 988 in the US, or <button class="textlink" onclick={()=>void owner.helpOpen('world').catch(()=>{})}>find a helpline near you</button>.
   {:else}
    <span aria-hidden="true">✦</span> Stara is for adults 18 and older. Companion chatbots may not be suitable for some minors.
    <button class="textlink" onclick={()=>void choose({adult:true})}>I’m 18 or older</button>
    <button class="textlink" onclick={()=>under18=true}>I’m under 18</button>
   {/if}
  </div>
 {:else if healthAsked}
  <div class="offrecord ask" role="group" aria-label="Health details">
   <span aria-hidden="true">✦</span> May {persona.companion} remember health details, allergies, and boundaries on this device so she can look out for you later?
   <button class="textlink" onclick={()=>void choose({health:true})}>Yes, remember them</button>
   <button class="textlink" onclick={()=>void choose({health:false})}>No, leave them out</button>
  </div>
 {/if}
 {#if outOfMessages}
  <p class="offrecord limit" role="status"><span aria-hidden="true">✦</span> You’ve used your {plan?.messagesLimit??50} free messages. Everything you’ve saved stays yours.
   <button class="textlink gold" onclick={()=>emit('pro',true)}>Unlock Salience Pro</button></p>
 {/if}
 {#if offRecord}
  <p class="offrecord" role="status"><span aria-hidden="true">◌</span> Off the record: nothing you say now is saved, so nothing can come back from it.
   <button class="textlink" onclick={()=>{offRecord=false;emit('offRecord',false);}}>remember again</button></p>
 {/if}

 <!-- Stabilized pre-composer slot (`min-height: 32px`) so radar & voice status never jump the thread -->
 <div class="pre-composer" aria-live="polite">
  {#if voiceError}
   <p class="voice-status err" role="status">
    <span>{voiceError}</span>
    <button type="button" class="textlink" onclick={()=>voiceError=''}>dismiss</button>
   </p>
  {:else if isListening}
   <p class="voice-status live" role="status">
    <span class="listen-dot" aria-hidden="true"></span>
    <span>{voiceMode?'Voice Mode · listening (pause to send)':'Listening… tap mic or Send when ready'}</span>
   </p>
  {:else if voiceMode&&speakingLine!==null}
   <p class="voice-status gold" role="status">
    <span class="spark" aria-hidden="true">◈</span>
    <span>{persona.companion} is speaking · tap mic or speak to interrupt</span>
   </p>
  {:else if composerRadar.length>0&&!busy}
   <p class="radar-line" role="status">
    <span class="spark" aria-hidden="true">✦</span>
    <span class="radar-lead">in your universe</span>
    {#each composerRadar as hit (hit.key)}
     <button type="button" class="radar-word" class:guarded={hit.guarded}
      onpointerenter={()=>mind.engine?.flare(hit.ids)}
      onclick={()=>{mind.engine?.flare(hit.ids);peek={memory:hit.latest,pinned:true};}}>
      {hit.label} <small>{hit.ids.length}{hit.guardLabel?` · ${hit.guardLabel}`:''}</small>
     </button>
    {/each}
   </p>
  {/if}
 </div>

 <form class="composer" class:quiet={offRecord} class:listening={isListening} style:--heat={heat} bind:this={composer} onsubmit={(e)=>{e.preventDefault();void send();}}>
  <button type="button" class="mic-btn" class:listening={isListening} style:--mic-rms={micRms}
   disabled={outOfMessages||ageAsked}
   aria-pressed={isListening}
   aria-label={isListening?'Stop voice input':speakingLine!==null?`Interrupt ${persona.companion} and speak`:`Speak to ${persona.companion}`}
   title={isListening?'Stop listening':speakingLine!==null?'Interrupt and speak':'Tap to speak'}
   onclick={onMicClick}>
   <span class="mic-ring" aria-hidden="true"></span>
   <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="9" y="3" width="6" height="11" rx="3"/>
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>
   </svg>
  </button>
  <textarea data-stara-compose bind:this={input} bind:value={draft} onkeydown={onKey} oninput={onInput} rows="2" placeholder={isListening?'Listening…':`Talk to ${persona.companion}…`} aria-label="Message"
   onfocus={()=>{focused=true;detailsOpen=false;mind.engine?.setTyping(true);}}
   onblur={()=>{focused=false;mind.engine?.setTyping(false);}}></textarea>
  <button type="submit" class="send-btn" disabled={busy||!draft.trim()||outOfMessages||ageAsked}>Send <span aria-hidden="true">↵</span></button>
 </form>
 <button class="leave-compose" aria-label="Return to conversation" onclick={()=>input.blur()}>Back to chat</button>
 {#if showSupport}<p class="helpline">Need to talk to someone now? Call or text 988 in the US · <button class="textlink" onclick={()=>void owner.helpOpen('world').catch(()=>{})}>helplines everywhere</button></p>{/if}
</main>

<style>
 /* Readable dark velvet glass scrim with soft feathered left edge — stays legible under WebGPU orbs */
 .talk{
  position:fixed;
  top:0;
  right:0;
  bottom:0;
  width:var(--panel-w,600px);
  z-index:1;
  isolation:isolate;
  pointer-events:none;
  display:flex;
  flex-direction:column;
  padding:66px 28px 20px;
  box-sizing:border-box;
  color:#e8e6f4;
  font:15px/1.6 ui-sans-serif,system-ui,-apple-system,sans-serif;
  background:transparent;
 }
 .talk > *{pointer-events:auto}
 .talk::before,
 :global(html.gpu) .talk::before{
  content:'';
  position:absolute;
  top:0;
  right:0;
  bottom:0;
  left:-36px;
  z-index:-1;
  pointer-events:none;
  background:linear-gradient(180deg,rgba(7,5,16,0.76),rgba(5,4,12,0.85));
  -webkit-backdrop-filter:blur(20px) saturate(1.15);
  backdrop-filter:blur(20px) saturate(1.15);
  -webkit-mask-image:linear-gradient(90deg,transparent 0px,rgba(0,0,0,0.56) 36px,#000 88px);
  mask-image:linear-gradient(90deg,transparent 0px,rgba(0,0,0,0.56) 36px,#000 88px);
 }

 .chip,.proof-id,.plabel,.when,.umeta,.cl-who,.role,.badge{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.11em;text-transform:uppercase}

 /* Clean 1-tap header bar + Chat details popover */
 .talk-header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 4px;padding-bottom:10px;position:relative;z-index:26}
 .talk-header::after{content:'';position:absolute;left:0;right:0;bottom:0;height:1px;background:linear-gradient(90deg,#b48cff55,#b48cff18 65%,transparent)}
 .chat-details{position:relative;min-width:0}
 .chat-details summary{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 8px 0 2px;cursor:pointer;list-style:none;font-size:16px;font-weight:600;color:#efe8ff;border-radius:10px;box-sizing:border-box}
 .chat-details summary::-webkit-details-marker{display:none}
 .chat-details summary:hover,.chat-details summary:focus-visible{color:#fff;text-shadow:0 0 14px #b48cff88}
 .companion-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .chevron{font-size:13px;color:#a89cc8}
 .details-body{position:absolute;top:calc(100% + 6px);left:0;width:min(420px,calc(100vw - 32px));z-index:32;padding:16px;max-height:min(62vh,400px);overflow:auto;overscroll-behavior:contain;background:rgba(13,9,28,0.96);-webkit-backdrop-filter:blur(22px);backdrop-filter:blur(22px);border:1px solid #b48cff40;border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.78)}

 .header-actions{display:flex;align-items:center;gap:6px;flex:none}
 .hdr-btn{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;min-width:44px;padding:0 12px;border-radius:999px;font:600 12px ui-sans-serif,system-ui;color:#cfc7ea;background:rgba(180,140,255,0.08);border:1px solid rgba(185,163,255,0.2);transition:color .2s,background .2s,border-color .2s,box-shadow .2s;white-space:nowrap}
 .hdr-btn:hover:not(:disabled),.hdr-btn:focus-visible{color:#fff;background:rgba(180,140,255,0.16);border-color:rgba(217,198,255,0.42)}
 .hdr-btn.on{color:#fff5dc;background:rgba(255,213,138,0.14);border-color:rgba(255,213,138,0.45);box-shadow:0 0 16px rgba(255,196,90,0.22)}
 .hdr-btn:disabled{opacity:.42;cursor:default}
 .voice-toggle svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round}

 .leave-compose{display:none}
 .who{display:flex;align-items:baseline;gap:12px;margin:0 0 8px}
 .name{font-size:20px;font-weight:600;letter-spacing:-.01em;color:#f4efff;text-shadow:0 0 24px #b48cff66}
 .role{font-size:10px;color:#8f89ad}
 .badge{margin-left:auto;font-size:10.5px;color:#ffd98a;text-shadow:0 0 12px #ffc95a99}
 .line{display:flex;align-items:baseline;gap:10px;margin:4px 0;font-size:13px;color:#c9c3e2;min-width:0}
 .line>span:not(.dot){min-width:0;overflow-wrap:break-word}
 .line>.dot{align-self:flex-start;margin-top:7px}
 .line b{color:#fff;font-weight:650}
 .line.safe{color:#a8f0d0}
 .line.free{color:#d8cfee}
 .line .waiting{color:#ffd98a}
 .dot{flex:none;width:6px;height:6px;border-radius:50%;background:#6b6785}
 .dot.live{background:#5ce0a0;box-shadow:0 0 10px #5ce0a0}
 .dot.away{background:#c9b3ff;box-shadow:0 0 10px #b48cff}
 .dot.gold{background:#ffd98a;box-shadow:0 0 10px #ffc95a}

 .textlink{all:unset;cursor:pointer;flex:none;font:500 12.5px ui-sans-serif,system-ui;color:#cdb8ff;letter-spacing:.01em;text-decoration:underline;text-decoration-color:#cdb8ff44;text-underline-offset:3px;transition:color .2s,text-shadow .2s,text-decoration-color .2s}
 .textlink:hover,.textlink:focus-visible{color:#fff;text-decoration-color:#fff;text-shadow:0 0 12px #b48cffcc}
 .textlink.gold{color:#ffd98a;text-decoration-color:#ffd98a55}
 .textlink.gold:hover,.textlink.gold:focus-visible{color:#fff3d6;text-shadow:0 0 12px #ffc95acc}
 .textlink:disabled{opacity:.4;cursor:default;text-shadow:none}
 .line .textlink{margin-left:2px}

 /* AI Chooser stacked cleanly above thread and mobile nav */
 .choose{position:relative;z-index:30;display:grid;gap:12px;margin:6px 0 14px;max-height:52vh;overflow-y:auto;padding:14px 16px;background:rgba(13,9,28,0.92);border:1px solid rgba(180,140,255,0.28);border-radius:14px;scrollbar-width:thin}
 .chooselead{margin:0;font-size:13.5px;color:#d9d4ef}
 .chooselead b{color:#fff}

 .chatline{margin-top:6px}
 .chatline>span:not(.dot){color:#d9d0f5;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .chats{flex:1;min-height:0;overflow-y:auto;display:grid;align-content:start;gap:6px;padding:12px 4px 24px;scrollbar-width:thin}
 .chats-bar{display:flex;align-items:center;justify-content:space-between;min-height:44px;margin:0 0 4px;font-size:14px;color:#e8defa}
 .chatsearch{box-sizing:border-box;width:100%;min-height:44px;padding:8px 0;margin-bottom:6px;border:0;border-bottom:1px solid #483978;background:transparent;color:#f4f0ff;font:15px ui-sans-serif,system-ui}
 .chatsearch:focus{outline:none;border-bottom-color:#b48cff}
 .chatsearch::placeholder{color:#7a7496}
 .chatgroup{margin:14px 0 2px;font:600 10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;text-transform:uppercase;color:#8f84b8}
 .chathint{margin:6px 0;font-size:13px;color:#9993b5}
 .chathint.undo{color:#d9d0f5}
 .found{animation:found 3.8s ease-out}
 @keyframes found{0%,40%{text-shadow:0 0 16px #ffd58aaa;color:#fff3d6}}
 .chatlist{list-style:none;margin:0;padding:0 0 0 16px;position:relative;display:grid;gap:12px}
 .chatlist::before{content:'';position:absolute;left:3px;top:6px;bottom:6px;width:1px;background:linear-gradient(#b48cff00,#b48cff77 12%,#b48cff44 88%,#b48cff00)}
 .chatlist li{position:relative;display:grid;gap:3px;min-width:0}
 .chatlist li::before{content:'';position:absolute;left:-16px;top:10px;width:7px;height:7px;border-radius:50%;background:#6e5aa8;transition:background .3s,box-shadow .3s}
 .chatlist li.on::before,.chatlist li:hover::before{background:#e6dbff;box-shadow:0 0 10px #b48cff}
 .chatopen{all:unset;cursor:pointer;display:grid;gap:2px;min-width:0;padding:4px 0}
 .ctitle{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:14.5px;color:#ece7fb;line-height:1.4;transition:color .2s,text-shadow .2s}
 .chatopen:hover .ctitle,.chatopen:focus-visible .ctitle{color:#fff;text-shadow:0 0 12px #b48cff88}
 .chatlist li.on .ctitle{color:#fff}
 .pin{color:#ffd98a}
 .cmeta{font-size:11.5px;color:#8580a6}
 .cacts{display:flex;flex-wrap:wrap;gap:6px 14px;margin:0;font-size:12px}
 .cacts .textlink{font-size:12px;color:#a89bd1;padding:4px 0}
 .cacts.warn{color:#ffd9d2;font-size:12.5px}
 .textlink.warn{color:#ffb3a6;text-decoration-color:#ff9b8a66}
 .renameform{display:flex;gap:12px;align-items:center}
 .renameform input{flex:1;min-width:0;min-height:40px;padding:5px 0;border:0;border-bottom:1px solid #6e5aa8;background:transparent;color:#fff;font:15px ui-sans-serif,system-ui}
 .renameform input:focus{outline:none;border-bottom-color:#d9c6ff}
 .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}

 /* Conversation thread */
 .thread{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:20px;padding:12px 4px 20px;scrollbar-width:thin}
 article{display:flex;gap:12px;max-width:90%}
 article p{margin:0;white-space:pre-wrap}
 .assistant{align-self:flex-start;align-items:flex-start}
 .assistant p{padding:2px 0;font-size:16px;line-height:1.62;color:#f2effc}
 .handoff-wait{color:#ffe5b4!important;font-size:14px!important;letter-spacing:.03em;opacity:.88}

 /* Calm static sigil on settled turns; animated ONLY when `.live` (thinking, speaking, or awaiting handoff) */
 .avatar{all:unset;cursor:pointer;flex:none;width:30px;height:30px;margin-top:2px;display:grid;place-items:center;position:relative;filter:drop-shadow(0 0 8px #b48cff66);transition:transform .25s ease,filter .25s ease}
 .avatar:hover,.avatar:focus-visible{transform:scale(1.14);filter:drop-shadow(0 0 14px #e6c6ff)}
 .avatar svg{width:100%;height:100%;overflow:visible}
 .avatar .orb-a,.avatar .orb-b{transform-origin:14px 14px;fill:none;stroke-width:1.15;stroke-linecap:round}
 .avatar .orb-a{stroke:#d7b8ffb0;stroke-dasharray:18 6}
 .avatar .orb-b{stroke:#ff8ec688;stroke-dasharray:14 8}
 .avatar .sigil-star{fill:#efe2ff;opacity:.78;transform-origin:14px 14px}
 .avatar .sigil-heart{fill:#ff7eb8;filter:drop-shadow(0 0 3px #ff7eb8aa);transform-origin:14px 14px}
 .avatar.gold{filter:drop-shadow(0 0 11px #ffc95a88)}
 .avatar.gold .orb-a{stroke:#ffe29ed8}
 .avatar.gold .orb-b{stroke:#ffb347b8}
 .avatar.gold .sigil-star{fill:#fff5d6;opacity:.9}
 .avatar.gold .sigil-heart{fill:#ffd56b;filter:drop-shadow(0 0 5px #ffc95a)}

 .avatar.live .orb-a{animation:sigilSpinA 8s linear infinite}
 .avatar.live .orb-b{animation:sigilSpinB 11s linear infinite}
 .avatar.live .sigil-star{animation:sigilStar 3.2s ease-in-out infinite}
 .avatar.live .sigil-heart{animation:sigilBeat 1.25s ease-in-out infinite}
 .avatar.pulse{animation:pulse 1.15s ease-in-out infinite}
 .avatar.pulse .orb-a{animation-duration:1.8s;stroke:#fff0ff}
 .avatar.pulse .orb-b{animation-duration:2.3s;stroke:#ffd58a}
 @keyframes sigilSpinA{to{transform:rotate(360deg)}}
 @keyframes sigilSpinB{to{transform:rotate(-360deg)}}
 @keyframes sigilStar{0%,100%{transform:scale(.9);opacity:.6}50%{transform:scale(1.06);opacity:.96}}
 @keyframes sigilBeat{0%,100%{transform:scale(1)}14%{transform:scale(1.2)}28%{transform:scale(1.04)}42%{transform:scale(1.12)}}
 @keyframes pulse{8%{transform:scale(1.14);filter:drop-shadow(0 0 20px #ffd58a)}24%{transform:scale(1.03)}34%{transform:scale(1.1)}}
 .thinking p{color:#b0aacb}

 .fresh-sparks{display:grid;gap:8px;margin:2px 0 6px 42px;padding-left:14px;border-left:1px solid #b48cff55;animation:fadeup .35s ease-out both}
 .spark-line{all:unset;cursor:pointer;display:flex;align-items:baseline;flex-wrap:wrap;gap:6px;min-height:38px;color:#dcd2f8;font-size:13.5px;transition:color .2s,text-shadow .2s}
 .spark-line:hover,.spark-line:focus-visible{color:#fff;text-shadow:0 0 14px #b48cffaa}
 .spark-line.guarded:hover,.spark-line.guarded:focus-visible{text-shadow:0 0 14px #ffc95aaa}
 .spark-glyph{color:#c9b0ff;font-size:11px;text-shadow:0 0 8px #b48cff}
 .spark-line.guarded .spark-glyph{color:#ffd58a;text-shadow:0 0 10px #ffb04a}
 .spark-topic{font-weight:560;color:#f5efff;text-decoration:underline;text-decoration-color:#b48cff55;text-underline-offset:3px}
 .spark-line.guarded .spark-topic{color:#ffe8ba;text-decoration-color:#ffd58a66}
 .spark-meta{font:500 10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.1em;text-transform:uppercase;color:#988ec0}

 /* Dotted underline strictly for entities grounded in `turn.used` or `turn.came_back` */
 .living-word{all:unset;cursor:pointer;display:inline;color:#f7f1ff;text-decoration:underline;text-decoration-style:dotted;text-decoration-color:#c9b0ff99;text-underline-offset:4px;transition:color .2s,text-shadow .2s,text-decoration-color .2s}
 .living-word:hover,.living-word:focus-visible{color:#fff;text-decoration-style:solid;text-decoration-color:#e6d4ff;text-shadow:0 0 14px #b48cffbb}
 .living-word.guarded{color:#fff0d1;text-decoration-color:#ffd58aaa}
 .living-word.guarded:hover,.living-word.guarded:focus-visible{color:#fff9eb;text-decoration-color:#ffe2a8;text-shadow:0 0 14px #ffc95abb}
 .inline-lens{display:grid;gap:3px;margin:4px 0 2px;padding-left:14px;border-left:1px solid #b48cff88;animation:fadeup .2s ease-out}
 .inline-lens.goldline{border-left-color:#ffd58aaa}

 /* Accessible reply actions & promoted one-tap ◈ Listen control */
 .reply-acts{display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px;margin-top:4px}
 .listen-pill{all:unset;box-sizing:border-box;cursor:pointer;position:relative;display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:0 12px;border-radius:999px;font:600 11.5px ui-sans-serif,system-ui;letter-spacing:.02em;color:#e6dcff;background:rgba(180,140,255,0.12);border:1px solid rgba(196,170,255,0.26);transition:color .2s,background .2s,border-color .2s,box-shadow .2s}
 .listen-pill::after{content:'';position:absolute;inset:-5px -2px}
 .listen-pill:hover,.listen-pill:focus-visible{color:#fff;background:rgba(180,140,255,0.22);border-color:rgba(220,200,255,0.5);box-shadow:0 0 14px rgba(180,140,255,0.25)}
 .listen-pill.speaking{color:#fff4da;background:rgba(255,213,138,0.18);border-color:rgba(255,213,138,0.52);box-shadow:0 0 16px rgba(255,196,90,0.28)}
 .act-word{all:unset;cursor:pointer;display:inline-flex;align-items:center;min-height:34px;padding:0 4px;gap:5px;font:500 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.1em;text-transform:uppercase;color:#a096c7;transition:color .2s,text-shadow .2s}
 .act-word:hover,.act-word:focus-visible{color:#f2ebff;text-shadow:0 0 12px #b48cffaa}
 .act-word.gold{color:#ffd98a;text-shadow:0 0 12px #ffc95a88}
 .voice-bars{display:inline-flex;align-items:flex-end;gap:2px;height:10px}
 .voice-bars i{display:block;width:1.5px;height:4px;background:#ffd98a;box-shadow:0 0 6px #ffc95a;animation:vbar .55s ease-in-out infinite alternate}
 .voice-bars i:nth-child(2){animation-delay:.12s}.voice-bars i:nth-child(3){animation-delay:.24s}.voice-bars i:nth-child(4){animation-delay:.36s}
 @keyframes vbar{from{height:3px}to{height:10px}}

 .chip.action,.tagword{all:unset;cursor:pointer;font:inherit;letter-spacing:inherit;text-transform:inherit;color:inherit;text-decoration:underline;text-decoration-color:transparent;text-underline-offset:3px;transition:color .18s,text-shadow .18s,text-decoration-color .18s}
 .chip.action:hover,.chip.action:focus-visible,.tagword:hover,.tagword:focus-visible{color:#fff;text-decoration-color:#ffffff88;text-shadow:0 0 10px #b48cffaa}
 .saved-lens{display:grid;gap:3px;margin:6px 18px 2px 0;padding-right:12px;border-right:1px solid #b48cff77;text-align:right;animation:fadeup .2s ease-out}
 .saved-quote{margin:0;font-size:13px;font-style:italic;color:#ece4ff}
 .saved-meta{margin:0;display:flex;justify-content:flex-end;align-items:baseline;flex-wrap:wrap;gap:6px 12px;font:500 10px ui-monospace,SFMono-Regular,Menlo,monospace;color:#8c85b0}
 .w{animation:word .65s ease-out both;animation-delay:var(--d)}
 @keyframes word{0%{opacity:0;filter:blur(3px);text-shadow:0 0 16px #c9b0ff}45%{opacity:1;filter:none;color:#f6efff;text-shadow:0 0 12px #b48cff99}100%{color:#f2effc;text-shadow:0 0 0 #b48cff00}}
 .said{display:grid;gap:8px;min-width:0}
 .reply{animation:fadeup .45s ease-out both}
 @keyframes fadeup{from{opacity:0;transform:translateY(5px)}}

 .user{align-self:flex-end;flex-direction:column;align-items:flex-end}
 .user .text{position:relative;padding:2px 18px 2px 0;font-size:15.5px;color:#e3dafc;text-align:left}
 .user .text::after{content:'';position:absolute;right:0;top:1px;bottom:1px;width:2px;border-radius:2px;background:linear-gradient(#b8a8f000,#b8a8f0dd 20%,#b8a8f0dd 80%,#b8a8f000);box-shadow:0 0 8px #8a5cff77;transition:box-shadow .4s,background .4s}
 .user.saved .text::after{background:linear-gradient(#b48cff00,#c9a8ff,#b48cff00);box-shadow:0 0 10px #a77bff88;animation:saved 1.6s ease-out}
 .user.personal .text::after{background:linear-gradient(#e6dbff00,#f2e6ff,#e6dbff00);box-shadow:0 0 14px #b48cffaa}
 .user.cause .text::after{background:linear-gradient(#ffd58a00,#ffe2a8,#ffd58a00);box-shadow:0 0 14px #ffd58aaa;animation:cause 2.2s ease-out}
 .user.linked .text::after,.user:hover.saved .text::after{box-shadow:0 0 18px #d9c6ff}
 .user.cause.linked .text::after,.user:hover.cause .text::after{box-shadow:0 0 20px #ffd58a}
 @keyframes saved{0%{box-shadow:0 0 22px #e6dbff}}
 @keyframes cause{0%,30%{box-shadow:0 0 24px #fff3d6}}

 .chips{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;margin:2px 18px 0 0}
 .chip{all:unset;font:10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.11em;text-transform:uppercase;color:#988ec0}
 .chip+.chip::before{content:'·';margin:0 7px;color:#524973}
 .chip.lead{color:#5ce0a0}
 .chip.personal{color:#e6dbff;text-shadow:0 0 10px #b48cff99}
 .chip.warn{color:#ff9b8a;text-transform:none;letter-spacing:0}
 .chip.held{cursor:pointer;color:#ffe7b0;text-shadow:0 0 10px #ffc95a88}
 .untag{all:unset;cursor:pointer;margin-left:5px;color:#988ec0;opacity:0;transition:opacity .15s,color .15s}
 .chip.tagged:hover .untag,.untag:focus-visible{opacity:1}
 .untag:hover,.untag:focus-visible{color:#fff}
 .note.ask{color:#e6dcff}
 .note.ask .textlink{margin-left:8px}
 button.chip:hover{color:#fff}
 .note{margin:4px 16px 0 0;color:#ffb3a6;font-size:12.5px;text-align:right}

 .event{align-self:stretch;display:flex;align-items:baseline;gap:10px;margin:0;font-size:13px;color:#e8cf9a}
 .event.other{color:#9fe6d6}
 .event .spark{flex:none;color:#ffd58a;text-shadow:0 0 10px #ffb04a}.event.other .spark{color:#6ff3d6;text-shadow:0 0 10px #6ff3d6}
 .event span:nth-child(2){flex:1;display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}

 /* Softened "✦ Remembered · {entity}" disclosure button */
 .cameback{all:unset;cursor:pointer;justify-self:start;display:inline-flex;align-items:center;gap:7px;min-height:32px;margin-top:2px;color:#ffe4b0;font:500 13px ui-sans-serif,system-ui;text-shadow:0 0 12px #ffc95a55;transition:text-shadow .2s,color .2s}
 .cameback .spark{color:#ffd58a;text-shadow:0 0 10px #ffb04a}
 .came-caret{font-size:11px;color:#d6be92;margin-left:2px}
 .cameback:hover,.cameback:focus-visible,.cameback[aria-expanded="true"]{color:#fff5de;text-shadow:0 0 16px #ffc95abb}
 .cameback.fresh{animation:glowonce 1.5s ease-out both;animation-delay:var(--d,0s)}
 @keyframes glowonce{0%{opacity:0;text-shadow:0 0 0 #ffd58a00}35%{opacity:1;text-shadow:0 0 22px #ffd58a,0 0 4px #fff3d6}100%{opacity:1}}

 .proof{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
 .pdot{all:unset;cursor:pointer;width:8px;height:8px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff 0,var(--c) 45%,#1a0f30 100%);box-shadow:0 0 8px var(--c);animation:lit .6s ease-out both;animation-delay:var(--k,0s)}
 .pdot.gold{--c:#ffd58a}
 .pdot:hover,.pdot:focus-visible{transform:scale(1.4)}
 @keyframes lit{0%{opacity:0;transform:scale(.4)}50%{opacity:1;transform:scale(1.6);box-shadow:0 0 18px var(--c)}}
 .plabel{all:unset;cursor:pointer;font-size:9.5px;color:#9a94b8;margin-left:6px;transition:color .2s,text-shadow .2s}
 .plabel:hover,.plabel:focus-visible,.plabel[aria-expanded="true"]{color:#efe8ff;text-shadow:0 0 10px #b48cffaa}

 .stars{list-style:none;margin:6px 0 2px;padding:0 0 0 24px;position:relative;display:grid;gap:14px;animation:fadeup .25s ease-out both}
 .stars::before{content:'';position:absolute;left:4px;top:8px;bottom:8px;width:1px;background:linear-gradient(#b48cff00,#b48cffaa 12%,#b48cff66 88%,#b48cff00)}
 .stars.goldline::before{background:linear-gradient(#ffd58a00,#ffd58acc 12%,#ffd58a77 88%,#ffd58a00)}
 .stars li{position:relative;display:grid;gap:3px;opacity:.5;transition:opacity .6s}
 .stars li.lit{opacity:1}
 .udot{position:absolute;left:-24px;top:6px;width:9px;height:9px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff 0,var(--c) 45%,#1a0f30 100%);box-shadow:0 0 6px var(--c);transition:box-shadow .5s,transform .5s}
 .stars li.lit .udot{box-shadow:0 0 14px var(--c),0 0 3px #fff;transform:scale(1.1)}
 .utext{font-size:14px;line-height:1.5;color:#ece7fb;display:-webkit-box;-webkit-line-clamp:3;line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
 .utext.gone{color:#8f89ad;font-style:italic}
 .umeta{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 14px;font-size:9.5px;color:#8580a6;margin:0}
 .umeta .textlink{font-size:12px;text-transform:none;letter-spacing:.01em}
 .cl-who{font-size:10.5px;color:#ffd58a;margin:0}
 .cl-who b{color:#ffe2a8}
 .cl-old{font-size:14px;line-height:1.45;color:#fff;margin:0}
 .cl-why{font-size:12.5px;color:#b8b3d1;margin:0}
 .proof-id{display:block;font-size:10px;color:#7d7799;margin:2px 0 0;letter-spacing:.04em;text-transform:none;overflow-wrap:anywhere}

 .peek{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:2px 12px;margin:0 0 8px;padding:6px 10px;border-radius:10px;background:rgba(180,140,255,0.08);animation:fadeup .16s ease-out}
 .peek .ptext{font-size:13.5px;color:#e4dff5;display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
 .peek.pinned .ptext{color:#fff;text-shadow:0 0 14px #b48cff55}
 .peek .when{font-size:9.5px;color:#8a84a8}
 .peek .acts{grid-column:2/4;display:flex;gap:16px;flex-wrap:wrap;align-items:center}
 .peek .x{margin-left:auto;text-decoration:none;font-size:18px;padding:2px 6px}
 .peek>.pdot{animation:none;cursor:default}

 .ainotice{align-self:stretch;margin:0;font-size:12px;color:#a9a5c2;text-align:center;letter-spacing:.01em}
 .help{display:grid;gap:3px;margin-top:6px;padding-left:12px;border-left:1px solid #9fe6d6aa;color:#e6f7f2;font-size:13.5px}
 .help p{margin:0;font-size:13.5px;line-height:1.5;color:#e6f7f2}
 .help b{color:#fff}
 .help .hlead{color:#c9f2e8}
 .help .where{font:10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;color:#8fbfb3}
 .help .urgent{color:#ffd9d2}
 .helpline{margin:4px 0 0;font-size:11.5px;color:#9993b5}
 .helpline .textlink{font-size:11.5px}

 .offrecord{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin:0 0 6px;color:#cec7e8;font-size:12.5px}
 .offrecord>span{color:#b48cff}
 .offrecord .textlink{margin-left:auto}
 .offrecord.limit{color:#ffe7b0}
 .offrecord.ask{color:#e6dcff;line-height:1.5}
 .offrecord.ask .textlink{margin-left:0}
 .offrecord.limit>span{color:#ffd98a;text-shadow:0 0 10px #ffc95a}

 /* Stabilized pre-composer slot prevents thread layout jumps when typing or toggling mic */
 .pre-composer{flex:none;min-height:32px;display:flex;align-items:center;padding:0 2px 4px;box-sizing:border-box;transition:min-height .2s ease,opacity .2s ease}
 .radar-line,.voice-status{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;margin:0;font-size:12px;color:#c2b9df}
 .radar-line .spark,.voice-status .spark{color:#ffd58a;text-shadow:0 0 10px #ffb04a}
 .radar-lead{font:600 9.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;color:#988ec0}
 .radar-word{all:unset;cursor:pointer;color:#e6dcff;text-decoration:underline;text-decoration-color:#b48cff66;text-underline-offset:3px;transition:color .2s,text-shadow .2s}
 .radar-word:hover,.radar-word:focus-visible{color:#fff;text-shadow:0 0 12px #b48cffcc}
 .radar-word.guarded{color:#ffe2a8;text-decoration-color:#ffd58a88}
 .radar-word.guarded:hover,.radar-word.guarded:focus-visible{color:#fff5dc;text-shadow:0 0 14px #ffc95acc}
 .radar-word small{font:500 9.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em;color:#a59bc7}
 .voice-status.live{color:#e8defa}
 .voice-status.gold{color:#ffe7b5}
 .voice-status.err{color:#ffb3a6;justify-content:space-between;width:100%}
 .listen-dot{width:7px;height:7px;border-radius:50%;background:#ff8ec6;box-shadow:0 0 10px #ff8ec6;animation:micDot 1.1s ease-in-out infinite alternate}
 @keyframes micDot{from{opacity:.55;transform:scale(.88)}to{opacity:1;transform:scale(1.22)}}

 /* Composer with 44x44px Mic button + live RMS pulse ring + 44x44px Send target */
 .composer{position:relative;display:grid;grid-template-columns:44px minmax(0,1fr) auto;align-items:end;gap:10px;padding:8px 10px;flex-shrink:0;min-width:0;border:1px solid #b48cff50;border-radius:16px;background:rgba(16,11,32,0.92);box-shadow:0 8px 28px rgba(0,0,0,.42);isolation:isolate;transition:border-color .22s,box-shadow .22s}
 .composer:focus-within,.composer.listening{border-color:#cbb0ff;box-shadow:0 0 0 2px #b48cff22,0 0 24px #9b6bff30}
 .composer::after{content:'';position:absolute;left:12px;right:12px;bottom:0;height:1px;
  background:linear-gradient(90deg,transparent,color-mix(in srgb,#5a4f86,#e6dbff calc(var(--heat,0) * 100%)) 18%,color-mix(in srgb,#5a4f86,#e6dbff calc(var(--heat,0) * 100%)) 82%,transparent);
  box-shadow:0 0 calc(4px + var(--heat,0) * 18px) color-mix(in srgb,transparent,#b48cff calc(30% + var(--heat,0) * 60%))}
 .composer.quiet::after{background:repeating-linear-gradient(90deg,#5a4f86 0 6px,transparent 6px 12px);box-shadow:none}

 .mic-btn{all:unset;box-sizing:border-box;cursor:pointer;position:relative;width:44px;height:44px;border-radius:50%;display:grid;place-items:center;color:#d8cef5;background:rgba(180,140,255,0.1);border:1px solid rgba(196,170,255,0.24);transition:color .2s,background .2s,border-color .2s,transform .18s}
 .mic-btn:hover:not(:disabled),.mic-btn:focus-visible{color:#fff;background:rgba(180,140,255,0.2);border-color:rgba(220,200,255,0.5)}
 .mic-btn:disabled{opacity:.38;cursor:default}
 .mic-btn svg{position:relative;z-index:1;width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
 .mic-ring{position:absolute;inset:-2px;border-radius:50%;pointer-events:none;opacity:0;border:1.5px solid rgba(255,213,138,0.75);transform:scale(1);transition:opacity .2s,transform .09s ease-out}
 .mic-btn.listening{color:#fff6e2;background:radial-gradient(circle at 50% 40%,rgba(255,158,205,0.34),rgba(180,140,255,0.24));border-color:rgba(255,213,138,0.7);box-shadow:0 0 18px rgba(255,180,120,0.35)}
 .mic-btn.listening .mic-ring{opacity:1;transform:scale(calc(1.06 + var(--mic-rms,0) * 0.42));box-shadow:0 0 calc(10px + var(--mic-rms,0) * 20px) rgba(255,200,120,0.55);animation:micRingPulse 1.6s ease-in-out infinite}
 @keyframes micRingPulse{50%{border-color:rgba(255,168,214,0.9)}}

 textarea{all:unset;display:block;box-sizing:border-box;width:100%;min-width:0;padding:8px 2px;font-size:16px;line-height:1.48;color:#fff;-webkit-text-fill-color:#fff;caret-color:#edddff;min-height:44px;max-height:156px;overflow:auto;overscroll-behavior:contain;white-space:pre-wrap}
 textarea::placeholder{color:#bcb0d8;-webkit-text-fill-color:#bcb0d8;opacity:1}
 .send-btn{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;min-width:44px;min-height:44px;padding:0 10px;border-radius:12px;font:600 13.5px ui-sans-serif,system-ui;color:color-mix(in srgb,#d9c9fa,#ffffff calc(var(--heat,0) * 100%));text-shadow:0 0 calc(var(--heat,0) * 16px) #b48cff;transition:color .2s,background .2s}
 .send-btn:hover:not(:disabled),.send-btn:focus-visible{color:#fff;background:rgba(180,140,255,0.14);text-shadow:0 0 14px #b48cff}
 .send-btn:disabled{opacity:.4;cursor:default}

 .example{display:grid;gap:18px;padding:4px 0 4px 16px;position:relative;animation:fadeup .4s ease-out both}
 .example::before{content:'';position:absolute;left:0;top:0;bottom:0;width:1px;background:linear-gradient(#ffd58a00,#ffd58a88 12%,#ffd58a55 88%,#ffd58a00)}
 .exlabel{margin:0;font:600 10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;text-transform:uppercase;color:#ffd58a;text-shadow:0 0 10px #ffb04a88}
 .example .cameback{cursor:default}
 .user.old .text::after,.reply.old,.reply.old .pdot{animation:none}

 /* Mobile UX: 12lvh top sky cutout (56px when keyboard-open), dark velvet scrim, 44x44px targets, clean chooser z-index */
 @media(max-width:767px){
  .talk{
   top:var(--view-top,0px);
   bottom:auto;
   height:var(--view-h,100vh);
   height:var(--view-h,100dvh);
   width:100%;
   min-height:0;
   overflow:hidden;
   overflow-anchor:none;
   padding:max(56px,12vh) 14px max(10px,env(safe-area-inset-bottom));
   padding:max(56px,12lvh) 14px max(10px,env(safe-area-inset-bottom));
  }
  .talk::before,
  :global(html.gpu) .talk::before{
   left:0;
   -webkit-mask-image:linear-gradient(180deg,transparent 0px,transparent calc(12lvh - 26px),rgba(0,0,0,0.72) calc(12lvh + 10px),#000 calc(12lvh + 42px));
   mask-image:linear-gradient(180deg,transparent 0px,transparent calc(12lvh - 26px),rgba(0,0,0,0.72) calc(12lvh + 10px),#000 calc(12lvh + 42px));
   background:linear-gradient(180deg,rgba(7,5,16,0.78),rgba(5,4,12,0.9));
  }
  .talk-header{margin:0 0 2px;padding-bottom:6px}
  .hdr-btn{padding:0 10px;font-size:11.5px}
  .details-body{left:0;right:0;width:auto}
  .thread{padding:8px 2px 14px;gap:14px}
  .thread,.chats{overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
  .composer{flex-shrink:0;padding:6px 8px;gap:8px}
  .choose{position:fixed;top:calc(var(--view-top,0px) + 58px);left:12px;right:12px;z-index:34;max-height:calc(var(--view-h,100dvh) - 76px);box-sizing:border-box;padding:18px;overflow:auto;background:rgba(14,10,30,0.97);-webkit-backdrop-filter:blur(22px);backdrop-filter:blur(22px);border:1px solid #b48cff40;border-radius:14px;box-shadow:0 24px 72px rgba(0,0,0,.85)}
  :global(html.keyboard-open) .talk{padding:56px 14px 8px}
  :global(html.keyboard-open) .talk::before,
  :global(html.gpu.keyboard-open) .talk::before{
   -webkit-mask-image:linear-gradient(180deg,transparent 0px,rgba(0,0,0,0.75) 44px,#000 72px);
   mask-image:linear-gradient(180deg,transparent 0px,rgba(0,0,0,0.75) 44px,#000 72px);
  }
  :global(html.keyboard-open) .talk-header{margin:0;padding-bottom:4px}
  :global(html.keyboard-open) .thread{padding:6px 2px 10px;gap:12px}
  :global(html.keyboard-open) textarea{min-height:44px;max-height:72px}
  :global(html.keyboard-open) .helpline{display:none}
  textarea,input{font-size:16px}
 }
 @media (prefers-reduced-motion:reduce){.avatar.pulse,.avatar.live .orb-a,.avatar.live .orb-b,.avatar.live .sigil-star,.avatar.live .sigil-heart,.reply,.w,.pdot,.user .text::after,.cameback.fresh,.stars,.mic-btn.listening .mic-ring,.listen-dot{animation:none}}
</style>
