<script lang="ts">
 // Talk: the paid turn, seen, and the other half of one system with the field.
 // Each message is remembered with exact tags in the user's own Vestige and its
 // light crosses into the field as a new orb. When that save makes an older memory
 // matter, Backfill raises it: the cause glows gold, the old orb swells and flies
 // to What came back, and the reply shows the memories it was built from.
 import {onMount,tick} from 'svelte';
 import {owner,type OwnerStatus,type Turn,type ChatLine,type OwnerMemory,type PlanStatus,type Coded,type Prefs} from './lib/desktop/runtime';
 import AiChooser from './AiChooser.svelte';
 import * as chats from './lib/chats';
 import {prefs,style} from './lib/prefs.svelte';
 import {score} from './lib/rsb';
 import {mind,asField,on,emit,cache,supersede,memories,takeCompose,takeEvents,askAbout,ago,panelLeft,type ChatEvent} from './lib/mind/bus';
 import {fly,burst} from './lib/mind/flight';
 import {primeRsbAudio,selectRsbScene} from './lib/mind/rsb-director';
 import {speakWithStaraVoice,stopStaraVoice,primeStaraVoiceAudio,getSelectedVoicePersona,warmupNeuralVoice,isNeuralVoiceWarmed} from './lib/web/neural-voice';
 import {isVoiceSpeechEnabled,setVoiceSpeechEnabled} from './lib/web/speech-pico';
 import {captureSupported} from './lib/mind/capture';
 import {loadLivingDemoLife,resetLivingDemoLife} from './lib/web/demo-life';
 import {evaluateTimeCapsules} from './lib/web/time-capsules';
 import {persona} from './lib/persona.svelte';
 import {motion} from './lib/motion.svelte';
 import {voice,memoryVoice,isImported} from './lib/voice';
 import {kindColor,isPersonal} from './lib/mind/palette';
 import {moment} from './lib/universe';
 import {supportCue} from './lib/web/support-cue';
 let {active=true}:{active?:boolean}=$props();

 // reveal: seconds before this reply's words start arriving (not persisted).
 // offRecord: said off the record, so never saved to Vestige and never kept on this device either.
 // cameHome: a save held for Pro that came home when Pro unlocked (kept even if Pro later ends).
 type Line={role:'user'|'assistant'|'event'|'notice';text:string;turn?:Turn;error?:string;errorCode?:string;reveal?:number;event?:ChatEvent;offRecord?:boolean;cameHome?:boolean;voiceKey?:string};
 let pendingUser:Line|undefined,bornThisTurn:string|undefined;
 const playedThisTurn=new Set<string>();
 let reflexCard=$state<Turn|null>(null);
 function playReflex(turn:Turn){
  if(turn.saved&&bornThisTurn!==turn.saved.id){const saved:OwnerMemory={id:turn.saved.id,content:turn.saved.memory,nodeType:'note',tags:turn.saved.tags,createdAt:new Date().toISOString(),retentionStrength:1};cache([saved]);mind.engine?.born(asField(saved));bornThisTurn=turn.saved.id;}
  for(const c of turn.came_back){if(c.receipt_id&&playedThisTurn.has(c.receipt_id))continue;if(c.receipt_id)playedThisTurn.add(c.receipt_id);emit('cameBack',{memoryId:c.memory_id,triggerId:turn.saved?.id??'',entity:c.shared_entity,before:c.old_score,after:c.new_score,receiptId:c.receipt_id,source:'talk',h2sk:c.h2sk});}
 }
 // Who the person is talking to, said at the start of every conversation and again after every three
 // hours of continued talk (New York's AI companion law asks for both; California asks that it be clear).
 const AI_NOTICE=$derived(`${persona.companion} is an AI: a computer program, not a person, and can’t feel human emotions.`);
 const NOTICE_EVERY=3*60*60*1000;
 // Stara speaks first, by the names the person chose in onboarding.
 const OPENER=$derived(`Hi${persona.user?` ${persona.user}`:''}, I'm ${persona.companion}. Tell me what's on your mind. When an older moment matters again later, I'll bring it back.`);

 let status=$state<OwnerStatus|null>(null);
 // Free or Salience Pro, counted in Rust from the store; this only shows what's left.
 let plan=$state<PlanStatus|null>(null);
 const free=$derived(plan?.tier==='free');
 const left=(used:number,limit:number)=>Math.max(0,limit-used);
 const outOfMessages=$derived(free&&!!plan&&plan.messagesUsed>=plan.messagesLimit);
 const outOfMoments=$derived(free&&!!plan&&plan.moments>=plan.momentsLimit);
 const refreshPlan=()=>owner.plan().then(p=>plan=p).catch(()=>{});
 // The person's own choices, kept and enforced in Rust: they confirmed 18+, and whether health
 // details may be saved (null until they answer). A host without settings leaves both open.
 let app=$state<Prefs|null>(null);
 // Talk remains mounted under Settings, so refresh consent/provider choices
 // before it becomes interactive again after that dialog closes.
 $effect(()=>{
  if(!active)return;
  let current=true;
  void owner.status().then(s=>{if(current)status=s;}).catch(()=>{});
  void owner.prefs().then(p=>{if(current)app=p;}).catch(()=>{});
  return()=>{current=false;};
 });
 const ageAsked=$derived(!!app&&!app.adult);
 let under18=$state(false);
 let whisper=$state<import('./lib/web/reflex-preview').ReflexMatch[]>([]);
 $effect(()=>{
  const text=draft.trim();
  whisper=[];
  if(!__WEB__||!active||busy||!app?.adult||outOfMoments||text.length<3)return;
  let alive=true;
  const timer=setTimeout(()=>{void import('./lib/web/reflex-preview').then(m=>m.previewDraft(text)).then(matches=>{if(alive){whisper=matches;if(matches.length)mind.engine?.flare(matches.map(m=>m.id));}}).catch(()=>{});},45);
  return()=>{alive=false;clearTimeout(timer);};
 });
 const healthAsked=$derived(!!app&&app.adult&&app.health===null);
 async function choose(changes:{health?:boolean;adult?:boolean}){
  try{app=await owner.setPrefs(changes);}catch{/* the question stays until it's answered */}
 }
 // Every conversation, kept on this device (lib/chats.ts); `lines` is the one open now.
 const opening=chats.load<Line>();
 const openingLines=opening.chats.find(c=>c.id===opening.current)?.lines??[];
 let library=$state(opening);
 let lines=$state<Line[]>(openingLines);
 const showSupport=$derived(supportCue(lines.filter(l=>l.role==='user').at(-1)?.text??''));
 // When the AI notice was last shown in this conversation. A new chat shows it at the top; a chat
 // carried over from before gets it again with the first message of this session.
 let noticedAt=$state(openingLines.length?0:Date.now());
 // Lines already in the thread when it opened arrive still; only what happens now arrives in light.
 let born=$state(openingLines.length);
 // The list of your chats, shown in place of the thread.
 let showChats=$state(false);
 let chatQuery=$state('');
 let renaming=$state<string|null>(null);
 let renameText=$state('');
 let confirmDelete=$state<string|null>(null);
 let copied=$state<string|null>(null);
 // The chat just deleted, for a moment: one word brings it back.
 let undoChat=$state<{chat:chats.Chat<Line>;wasCurrent:boolean;persisted:chats.Chat<Line>|null}|null>(null);
 let undoTimer:ReturnType<typeof setTimeout>|undefined;
 // A search that opened a chat: the matching message is shown and lit.
 let found=$state('');
 const current=$derived(library.chats.find(c=>c.id===library.current)??null);
 const listed=$derived(chats.grouped(chats.search(library.chats.filter(c=>chats.said(c.lines)||c.id===library.current),chatQuery)));
 const saidCount=(c:chats.Chat<Line>)=>c.lines.filter(l=>l.role==='user').length;
 let draft=$state('');
 let busy=$state(false);
 // Off the record (from the menu): nothing said now is saved, so nothing can come back from it.
 let offRecord=$state(false);
 let thread:HTMLElement|undefined=$state();
 let composer:HTMLFormElement;
 let input:HTMLTextAreaElement;
 const still=$derived(motion.reduced);
 // The composer's warmth: every key adds heat, focus keeps an ember, and it cools when you stop.
 let heat=$state(0);
 let focused=$state(false);
 $effect(()=>{if(!active){input?.blur();focused=false;detailsOpen=false;mind.engine?.setTyping(false);stopLiveVoice();stopStaraVoice();speakingLine=null;voiceWarmPct=null;}});
 let detailsOpen=$state(false);
 let localProgress=$state<{phase:string;loaded:number;total:number;detail?:string;modelLabel?:string}|null>(null);
 let replyDraft=$state('');
 async function cancelLocal(){(await import('./lib/web/qwen')).cancelQwen();}
 let heatRaf=0;
 // The memory under the cursor in the field (or pinned by a click), shown above the composer.
 let peek=$state<{memory:OwnerMemory;pinned:boolean}|null>(null);
 // The reply whose "memories came back" light is open, if any.
 let openCame=$state<number|null>(null);
 let openSaved=$state<number|null>(null);
 let openLens=$state<{line:number;key:string}|null>(null);
 let heldLines=$state<number[]>([]);
 let speakingLine=$state<number|null>(null);
 let voiceWarmPct=$state<number|null>(null);
 let liveVoice=$state(false);
 let listening=$state(false);
 let voiceError=$state('');
 let recognition:{stop:()=>void;abort:()=>void}|null=null;
 const micSupported=typeof window!=='undefined'&&Boolean((window as unknown as {SpeechRecognition?:unknown;webkitSpeechRecognition?:unknown}).SpeechRecognition||(window as unknown as {webkitSpeechRecognition?:unknown}).webkitSpeechRecognition);
 function stopListening(){
  if(recognition){try{recognition.abort();}catch{/* ignore */}recognition=null;}
  listening=false;
 }
 function stopLiveVoice(){
  liveVoice=false;
  stopListening();
 }
 function startListening(){
  if(!__WEB__||!micSupported||!active||busy||outOfMessages||ageAsked)return;
  stopListening();
  stopStaraVoice();speakingLine=null;voiceWarmPct=null;voiceError='';
  const Ctor=(window as unknown as {SpeechRecognition?:new()=>any;webkitSpeechRecognition?:new()=>any}).SpeechRecognition??(window as unknown as {webkitSpeechRecognition?:new()=>any}).webkitSpeechRecognition;
  if(!Ctor)return;
  const rec=new Ctor();
  rec.continuous=false;
  rec.interimResults=true;
  rec.lang=navigator.language||'en-US';
  let finalText='';
  rec.onstart=()=>{listening=true;mind.engine?.setIdle(false);};
  rec.onresult=(ev:any)=>{
   let interim='';
   for(let k=ev.resultIndex;k<ev.results.length;k++){
    const txt=String(ev.results[k][0]?.transcript??'');
    if(ev.results[k].isFinal)finalText+=txt;
    else interim+=txt;
   }
   const combined=(finalText+interim).trim();
   if(combined){draft=combined;pulseUniverseHeat(0.06);}
  };
  rec.onerror=(ev:any)=>{
   listening=false;recognition=null;
   if(ev.error==='not-allowed'||ev.error==='service-not-allowed'){
    liveVoice=false;
    voiceError='Microphone access was denied. Allow mic permission to use Live Voice Mode.';
   }
  };
  rec.onend=()=>{
   listening=false;recognition=null;
   const readyText=draft.trim();
   if(readyText&&!busy&&!outOfMessages&&!ageAsked){void send();}
   else if(liveVoice&&active&&!busy&&speakingLine===null){setTimeout(()=>{if(liveVoice&&active&&!busy&&speakingLine===null&&!listening)startListening();},450);}
  };
  recognition=rec;
  try{rec.start();}catch{listening=false;recognition=null;}
 }
 function toggleLiveVoice(){
  primeStaraVoiceAudio();
  primeRsbAudio();
  voiceError='';
  if(liveVoice){
   stopLiveVoice();
   stopStaraVoice();speakingLine=null;voiceWarmPct=null;
   return;
  }
  liveVoice=true;
  setVoiceSpeechEnabled(true);
  if(!isNeuralVoiceWarmed())void warmupNeuralVoice().catch(()=>{});
  if(micSupported)startListening();
 }
 let demoLoading=$state(false);
 let demoActive=$state(false);
 let confirmExitDemo=$state(false);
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
  confirmExitDemo=false;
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
 const composerRadar=$derived.by(()=>{
  const text=draft.trim().toLocaleLowerCase();
  if(text.length<3)return [] as EntityCluster[];
  const hits:EntityCluster[]=[];
  for(const [key,cluster] of entityIndex){
   if(!cluster.guarded&&key.length<4)continue;
   const esc=key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
   if(new RegExp(`\\b${esc}\\b`,'i').test(text))hits.push(cluster);
   if(hits.length>=3)break;
  }
  return hits.some(h=>h.guarded)||hits.length>=2?hits:[] as EntityCluster[];
 });
 function matchEntityToken(rawWord:string):EntityCluster|undefined{
  const clean=rawWord.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'').replace(/['’]s$/i,'').toLocaleLowerCase();
  return clean.length>=3?entityIndex.get(clean):undefined;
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
 function speakLine(lineIdx:number,line:Line,autoResume=false){
  if(typeof window==='undefined')return;
  if(speakingLine===lineIdx&&!autoResume){stopStaraVoice();speakingLine=null;voiceWarmPct=null;return;}
  primeStaraVoiceAudio();
  voiceError='';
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
   rsbAwakened:Boolean(cb0),
   onProgress:(pct)=>{if(speakingLine===lineIdx)voiceWarmPct=pct;},
   onStart:()=>{if(speakingLine===lineIdx)voiceWarmPct=null;},
   onError:(msg)=>{voiceError=msg;},
   onEnd:()=>{
    if(speakingLine===lineIdx){speakingLine=null;voiceWarmPct=null;}
    if((autoResume||liveVoice)&&active&&!busy&&micSupported&&!outOfMessages&&!ageAsked){
     setTimeout(()=>{if(liveVoice&&active&&!busy&&speakingLine===null&&!listening)startListening();},380);
    }
   }
  });
 }
 function pullThread(line:Line){
  const cbEntity=line.turn?.came_back[0]?.shared_entity;
  const matched=words(line.text).map(w=>matchEntityToken(w.w)).find(Boolean);
  const focusTopic=cbEntity?pretty(cbEntity):matched?.label;
  draft=focusTopic?`Tell me more about how ${focusTopic} connects to this — `:`Let’s pull this thread further — `;
  void tick().then(()=>input?.focus());
 }

 // Any AI can answer: a free model on this device, Claude, or any OpenAI-compatible service (AiChooser.svelte).
 let choosing=$state(false);
 /** Attempts made before an AI was ready saved nothing; start the thread clean once one is. */
 function ready(s:OwnerStatus){status=s;if(s.ai)choosing=false;lines=lines.filter(l=>!l.error);keep();}
 function chooseAI(){detailsOpen=false;choosing=true;}
 const answering=$derived(!status?.provider?'':status.provider.kind==='ollama'?`${status.provider.model} on this device`:status.provider.kind==='anthropic'?'Claude':status.provider.model);
 // Where this conversation goes, said plainly: a model on this device keeps it here; a cloud key sends it to that service.
 const where=$derived.by(()=>{
  const p=status?.provider;
  if(!p)return '';
  if(__WEB__){
   if(p.kind==='browser'||p.kind==='ollama')return 'stays on this device';
   if(p.hasKey){try{return `sent to ${new URL(p.url).hostname} with Ghost Shield`;}catch{return 'sent to your AI provider with Ghost Shield';}}
   return 'sent to Stara Edge with Ghost Shield';
  }
  if(p.kind==='ollama')return 'stays on this device';
  if(p.kind==='anthropic')return 'sent to Anthropic with your key';
  try{const h=new URL(p.url).hostname;return /^(localhost|127\.|\[?::1)/.test(h)?'stays on this device':`sent to ${h} with your key`;}catch{return 'sent to your AI service';}
 });
 const onMac=$derived(where.startsWith('stays'));
 const privacy=$derived(onMac?'This chat and your memories stay on this device':`Your messages are ${where} · your memories stay on this device`);
 // The memories behind one reply, opened in place: each one's light shoots from the sky into its row.
 let openUsed=$state<number|null>(null);
 let litRows=$state<string[]>([]);
 // Ids the store no longer shows (suppressed, or saved in another Vestige): said plainly, never left loading.
 let missing=$state<string[]>([]);
 const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
 async function showUsed(i:number,ids:string[],focusId?:string){
  if(openUsed===i&&!focusId){openUsed=null;return;}
  openUsed=i;litRows=[];
  // Old replies were saved by id only: read their memories again from the store.
  await Promise.all(ids.filter(id=>!memories.has(id)).map(id=>owner.memory(id).then(m=>cache([m])).catch(()=>{if(!missing.includes(id))missing=[...missing,id];})));
  const e=mind.engine;
  // A memory older than the newest lights gets a place in the sky first, so its light can leave from there.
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
 // A label the person is taking off a memory they just saved: asked once, then saved again without it.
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
 // Came-back changes the person undid from the conversation, by receipt.
 let undone=$state<string[]>([]);
 // The orientation's example of something coming back: drawn with Talk's own lines, labelled, never saved.
 let example=$state(false);
 let undoError=$state<{receipt:string;text:string}|null>(null);
 async function undoCame(receipt:string){
  undoError=null;
  try{await owner.undo(receipt);undone=[...undone,receipt];}
  catch(e){undoError={receipt,text:e instanceof Error?e.message:String(e)};}
 }
 /** When a memory happened: exact local date + clock time alongside relative age. */
 const stampIso=(iso:string)=>{const ms=Date.parse(iso);return Number.isFinite(ms)?new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(ms)):'';};
 const agoOf=(m:OwnerMemory)=>{const at=moment(m);if(at===null)return 'date unknown';const iso=new Date(at).toISOString();return `${stampIso(iso)} (${ago(iso)})`;};

 // Lines the field adds (another AI's saves) are never written here: they carry other agents' words,
 // and a suppress in the store must take them away, so they live only while the app is open. For the
 // same reason the words of memories (what came back, what was saved) aren't kept either: only their
 // ids, read again from the store, which honors a suppress. With "Keep my chats" off, nothing is kept.
 function stored(l:Line[]):Line[]{
  return l.filter(x=>x.role!=='event'&&x.role!=='notice'&&!x.offRecord).map(({reveal:_,...x})=>x.turn?{...x,turn:{...x.turn,
   saved:x.turn.saved?{...x.turn.saved,memory:''}:null,
   came_back:x.turn.came_back.map(c=>({...c,content:''}))}}:x);
 }
 function keep(){
  const now=Date.now();
  library.chats=library.chats.map(c=>c.id!==library.current?c:{...c,lines:stored(lines),updatedAt:chats.said(lines)?now:c.updatedAt,title:c.named?c.title:chats.titleOf(lines)});
  if(prefs.keepChats)chats.save(library);
 }
 /** A new conversation: the one open now stays in your chats; everything Vestige remembered stays. */
 function startChat(){
  if(busy)return;
  keep();
  if(chats.said(lines)||!current){const c=chats.blank<Line>();library={current:c.id,chats:[c,...library.chats]};}
  lines=[];born=0;noticedAt=Date.now();resetView();showChats=false;
  if(prefs.keepChats)chats.save(library);
  // Safari pans a focused textarea before the keyboard has its final size.
  // Keep the new conversation still; the person opens the keyboard themselves.
  input?.blur();
 }
 /** Open an earlier conversation and carry on where it left off. */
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
 /** A rename starts with the old name selected, so typing replaces it. */
 function picked(el:HTMLInputElement){el.focus();el.select();}
 function pinChat(id:string){library.chats=library.chats.map(c=>c.id===id?{...c,pinned:!c.pinned}:c);chats.saveManagement(library,prefs.keepChats);}
 /** Deletes the conversation from this device. What Vestige remembered from it stays in Vestige. */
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
 /** Brings back the chat just deleted, exactly as it was. */
 function restoreChat(){
  if(!undoChat)return;
  const {chat,wasCurrent,persisted}=undoChat;undoChat=null;clearTimeout(undoTimer);
  library={current:wasCurrent?chat.id:library.current,chats:[chat,...library.chats.filter(c=>c.id!==chat.id)]};
  if(wasCurrent){lines=chat.lines;born=lines.length;resetView();}
  chats.saveManagement(library,prefs.keepChats,persisted??undefined);
 }
 async function copyChat(c:chats.Chat<Line>){
  try{await navigator.clipboard.writeText(chats.transcript(c,persona.user??'You',persona.companion));copied=c.id;setTimeout(()=>{if(copied===c.id)copied=null;},2000);}catch{/* the words can still be selected by hand */}
 }
 function resetView(){peek=null;draft='';detailsOpen=false;choosing=false;openCame=null;openSaved=null;openLens=null;openUsed=null;litRows=[];unlink();}
 /** What came back and what was saved in earlier conversations, read again from the store. */
 async function rehydrate(){
  const cards=lines.flatMap(l=>l.turn?.came_back??[]).filter(c=>!c.content);
  for(const c of cards){
   const m=await owner.memory(c.memory_id).catch(()=>null);
   c.content=m?.content??'This memory is no longer shown.';
  }
  const savedRefs=lines.map(l=>l.turn?.saved).filter((s):s is NonNullable<Turn['saved']>=>Boolean(s&&s.id&&!s.memory));
  for(const s of savedRefs){
   const m=await owner.memory(s.id).catch(()=>null);
   if(m){cache([m]);s.memory=m.content;}
  }
  if(cards.length||savedRefs.length)lines=[...lines];
 }

 /** person:Maya -> Maya, allergy:peanut -> peanut allergy, preference:sleep=stuffed bunny -> sleep: stuffed bunny,
  *  health:pregnant -> health: pregnant. A name is itself; anything else says what kind of fact it is. */
 const NAMES=['person','place','food','service','file','symbol'];
 function pretty(tag:string):string{
  const i=tag.indexOf(':');if(i<0)return tag.replaceAll('-',' ');
  const kind=tag.slice(0,i),value=tag.slice(i+1).replaceAll('-',' ');
  if(NAMES.includes(kind))return value;
  if(kind==='allergy')return `${value} allergy`;
  if(kind==='preference'){const j=value.indexOf('=');return j<0?value:`${value.slice(0,j)}: ${value.slice(j+1)}`;}
  return `${kind}: ${value}`;
 }
 /** Errors saved before the key could be pasted in the app said to set an env var; say what works now. */
 const note=(e:string)=>e.includes('ANTHROPIC_API_KEY')?'Paste your Anthropic key above to start talking.':e;
 const today=()=>{const d=new Date();return `${d.toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'})} at ${d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}`;};
 const scrollDown=async()=>{await tick();thread?.scrollTo({top:thread.scrollHeight,behavior:'smooth'});};

 function warm(){
  if(heatRaf)return;
  const step=()=>{
   const floor=focused?0.06:0;
   heat=Math.max(floor,heat*0.962);
   heatRaf=heat>floor+0.004?requestAnimationFrame(step):0;
  };
  heatRaf=requestAnimationFrame(step);
 }
 /** Light an orb and join it to this element with a thread across the seam. */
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
 /** A reply's words arrive phrase by phrase: a short pause after each comma or full stop. */
 /** Some models still wrap words in markdown emphasis; show the words, not the marks. */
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

 async function send(){
  // Unlock WebAudio synchronously inside the Send tap / Enter gesture for Apple iOS Safari!
  primeRsbAudio();
  const message=draft.trim();
  if(!message||busy)return;
  if(matchMedia('(max-width:767px)').matches)input?.blur();
  detailsOpen=false;
  const history:ChatLine[]=lines.filter(l=>(l.role==='user'||l.role==='assistant')&&!l.error).map(l=>({role:l.role as 'user'|'assistant',text:l.text}));
  const quiet=offRecord;
  if(Date.now()-noticedAt>=NOTICE_EVERY){lines=[...lines,{role:'notice',text:AI_NOTICE}];noticedAt=Date.now();}
  lines=[...lines,{role:'user',text:message,...(quiet?{offRecord:true}:{})}];draft='';replyDraft='';busy=true;keep();
  // This turn writes to its own line, wherever that line sits when the answer comes back.
  const mine=lines[lines.length-1];
  pendingUser=mine;reflexCard=null;bornThisTurn=undefined;playedThisTurn.clear();
  await scrollDown();
  const at=lines.indexOf(mine);
  mind.begin();
  // Your words leave the bubble as light, cross the seam and go into the heart, which takes them in.
  const e0=mind.engine;
  const bubble=thread?.querySelector(`[data-line="${at}"] .text`)?.getBoundingClientRect();
  if(e0&&bubble&&panelLeft()>0&&!still){
   void fly({from:{x:bubble.left,y:bubble.top+bubble.height/2,r:5},to:()=>{const h=e0.heart();return {x:h.x,y:h.y,r:4};},tone:'violet',duration:700,
    via:(f,t)=>[{x:f.x-120,y:f.y},{x:t.x+e0.heart().r+160,y:t.y}],onDock:()=>{e0.takeIn();e0.setThinking(busy);}});
  }else e0?.setThinking(true);
  let savedId:string|undefined;
  try{
   const turn=await owner.turn(message,history,today(),false,!quiet,{companion:persona.companion,user:persona.user,...style()});
   savedId=turn.saved?.id;
   mind.engine?.setThinking(false);
   mine.turn=turn;
   await tick();
   playReflex(turn);
   // #5 Event-Locked Time Capsule Stars: deterministically evaluate sealed sapphire stars on every real turn.
   void evaluateTimeCapsules({
    message,
    recalledEntities:turn.came_back.map(c=>c.shared_entity).filter(Boolean),
    recalledContents:turn.came_back.map(c=>c.content).filter(Boolean),
   }).then(hits=>{
    for(const cap of hits){
     emit('capsuleUnlocked',{id:cap.id,title:cap.title,message:cap.message,unlockedBy:cap.unlockedBy||'Deterministic causal trigger'});
    }
   }).catch(()=>{});
   // Proof dots name every memory the reply used; fetch the ones the field has not loaded yet.
   void Promise.all([...new Set([...turn.used,...turn.came_back.map(c=>c.memory_id)])].filter(id=>!memories.has(id)).map(id=>owner.memory(id).then(m=>cache([m])).catch(()=>{})));
   // The reply is ready. Let the real memory animation run alongside it.
   const delay=still?0:0.08;
   const voiceKey=crypto.randomUUID();
   const replyLine:Line={role:'assistant',text:turn.reply,turn,voiceKey,...(replyDraft||turn.memoryEngine==='browser-rust-quote-v1'||turn.memoryEngine==='browser-h2sk-v1'?{}:{reveal:delay}),...(quiet?{offRecord:true}:{})};
   lines=[...lines,replyLine];
   if(__WEB__&&(liveVoice||isVoiceSpeechEnabled())&&!turn.held){
    speakLine(lines.length-1,replyLine,liveVoice);
   }
   setTimeout(()=>mind.engine?.flare(turn.used),(delay+0.3)*1000);
   status=await owner.status().catch(()=>status);
  }catch(err){
   mind.engine?.setThinking(false);
   mine.error=err instanceof Error?err.message:String(err);
   mine.errorCode=(err as Coded).code;
   if(mine.errorCode==='hosted_quota'||mine.errorCode==='hosted_unavailable')draft=message;
   // Free's messages are used: the words wait in the composer for when Pro is on.
   if((err as Coded).code==='free_limit_messages'){draft=message;emit('pro',true);}
   // The age wasn't confirmed: the words wait while the question is answered.
   if((err as Coded).code==='age_unconfirmed'){draft=message;app=app?{...app,adult:false}:app;}
   status=await owner.status().catch(()=>status);
  }finally{mind.end(savedId??pendingUser?.turn?.saved?.id);busy=false;replyDraft='';pendingUser=undefined;reflexCard=null;keep();void refreshPlan();await scrollDown();}
 }

 async function resumeOnDevice(line:Line){
  if(busy)return;busy=true;
  try{
   await(await import('./lib/web/model')).selectModel(true);
   status=await owner.status();emit('aiChanged',status);draft=line.text;
   await tick();input?.focus();
  }catch(e){line.error=e instanceof Error?e.message:String(e);line.errorCode=undefined;lines=[...lines];}
  finally{busy=false;keep();}
 }

 function pulseUniverseHeat(boost=0.06){
  heat=Math.min(0.85,heat+boost);warm();
  mind.engine?.setIdle(false);
  const r=composer?.getBoundingClientRect();
  const top=input?.ownerDocument.defaultView?.visualViewport?.offsetTop??0;
  if(r)mind.engine?.keystroke(r.top+r.height/2-top);
 }
 function resizeComposer(){
  if(!input)return;
  input.style.height='auto';
  const maxH=document.documentElement.classList.contains('keyboard-open')?140:240;
  const nextH=Math.min(maxH,Math.max(54,input.scrollHeight));
  input.style.height=`${nextH}px`;
 }
 $effect(()=>{void draft;void tick().then(resizeComposer);});
 function onInput(){
  if(speakingLine!==null){stopStaraVoice();speakingLine=null;voiceWarmPct=null;}
  resizeComposer();
  pulseUniverseHeat(0.06);
 }
 function onKey(ev:KeyboardEvent){
  if(ev.key==='Enter'&&!ev.shiftKey&&!ev.isComposing){ev.preventDefault();void send();}
 }
 function ask(m:OwnerMemory){draft=askAbout(m);peek=null;void tick().then(()=>input?.focus());}

 onMount(()=>{
  const modelProgress=(event:Event)=>{localProgress=(event as CustomEvent).detail;};
  window.addEventListener('stara-local-progress',modelProgress);
  const modelReply=(event:Event)=>{if(busy){replyDraft=(event as CustomEvent<string>).detail;void scrollDown();}};
  window.addEventListener('stara-local-reply',modelReply);
  const memoryReady=(event:Event)=>{const data=(event as CustomEvent<{message:string;turn:Turn}>).detail;if(!busy||!pendingUser||data.message!==pendingUser.text)return;pendingUser.turn=data.turn;reflexCard=data.turn;lines=[...lines];playReflex(data.turn);void scrollDown();};
  window.addEventListener('stara-reflex-result',memoryReady);
  void owner.status().then(s=>status=s).catch(()=>{});
  void refreshPlan();
  void owner.prefs().then(p=>app=p).catch(()=>{});
  void rehydrate();
  // While Vestige or the AI isn't ready, keep looking, so the header and the chooser never go stale.
  const recheck=setInterval(()=>{if(!status?.connected||!status.ai)void owner.status().then(s=>status=s).catch(()=>{});},4000);
  const queued=takeCompose();
  if(queued){draft=queued;void tick().then(()=>input?.focus());}
  const add=(ev:ChatEvent)=>{lines=[...lines,{role:'event',text:ev.text,event:ev}];keep();void scrollDown();};
  takeEvents().forEach(add);
  // hardcode-scan: protocol (event bus listener bindings)
  const offs=[
   on('aiChanged',s=>{status=s;}),
   // A new conversation: the thread starts over; everything Vestige remembered stays.
   on('newChat',()=>startChat()),
   // Your chats, from the menu.
   on('chats',()=>{detailsOpen=false;showChats=true;}),
   on('chatsCleared',()=>{const c=chats.blank<Line>();library={current:c.id,chats:[c]};lines=[];born=0;noticedAt=Date.now();resetView();}),
   // The first thing the person asked Stara to remember, from onboarding: said as their first message.
   on('firstWords',text=>{draft=text;void tick().then(()=>void send());}),
   on('offRecord',v=>{offRecord=v;}),
   on('choose',()=>{detailsOpen=false;choosing=true;showChats=false;}),
   on('peek',p=>{if(p?.pinned||!peek?.pinned)peek=p;}),
   on('hover',id=>hoverId=id),
   // Asked from What came back, Talk is still behind the room switch: focus once it is in front.
   on('compose',text=>{draft=text;setTimeout(()=>input?.focus(),180);}),
   on('event',add),
   // The whole example comes into view at once, so the orientation measures where it really sits.
   on('undone',receipt=>{if(!undone.includes(receipt))undone=[...undone,receipt];}),
   on('example',v=>{example=v;if(v)void tick().then(()=>thread?.querySelector('.example')?.scrollIntoView({block:'end'}));}),
   on('plan',p=>{plan=p;if(p.tier==='pro'&&lines.some(l=>l.turn?.held&&!l.cameHome)){lines=lines.map(l=>l.turn?.held?{...l,cameHome:true}:l);keep();}}),
   // An import changes what's counted and how many memories there are: show it right away.
   on('imported',()=>{void refreshPlan();void owner.status().then(s=>status=s).catch(()=>{});}),
  ];
  void scrollDown();
  return()=>{window.removeEventListener('stara-local-progress',modelProgress);window.removeEventListener('stara-local-reply',modelReply);window.removeEventListener('stara-reflex-result',memoryReady);offs.forEach(off=>off());unlink();cancelAnimationFrame(heatRaf);clearInterval(recheck);};
 });
</script>

<main class="talk" onpointerdown={(ev)=>{if(detailsOpen&&!(ev.target as Element|null)?.closest('.chat-details'))detailsOpen=false;}}>
 <header>
 <details class="chat-details" bind:open={detailsOpen}>
 <summary><span>{persona.companion}</span><span class="summary-label">Chat details</span><span aria-hidden="true">⌄</span></summary>
 <div class="details-body">
  <p class="who"><span class="name">{persona.companion}</span><span class="role">your companion</span>
   {#if plan?.tier==='pro'}<span class="badge">✦ Salience Pro</span>{/if}</p>
  {#if status?.connected && status.health}
   <p class="line"><span class="dot live"></span><span><b>{status.health.totalMemories.toLocaleString()}</b> memories in your Vestige</span></p>
   {#if status.ai && answering}
    <p class="line"><span class="dot live"></span><span>Answering with {answering}</span><button class="textlink" onclick={chooseAI}>change</button></p>
   {/if}
   {#if status.ai && where}
    <p class="line" class:safe={onMac}><span class="dot" class:live={onMac} class:away={!onMac}></span><span>{privacy}</span></p>
   {/if}
   {#if plan && free}
    <p class="line free"><span class="dot gold"></span><span>Free: <b>{left(plan.messagesUsed,plan.messagesLimit)}</b> messages left, <b>{plan.memories}</b> memories (unlimited), <b>{left(plan.moments,plan.momentsLimit)}</b> RSB moments left{#if plan.messagesLimit>50&&plan.moments===0}<span class="waiting"> · more messages until your first moment</span>{/if}{#if plan.held+plan.heldImports}<span class="waiting"> · ✦ {plan.held+plan.heldImports} waiting</span>{/if}</span><button class="textlink gold" onclick={()=>{detailsOpen=false;emit('pro',true);}}>Go Pro</button></p>
   {/if}
  {:else if status}
   <p class="line"><span class="dot"></span><span>Your Vestige isn't answering yet</span></p>
   {#if status.ai && answering}<p class="line"><span class="dot live"></span><span>Answering with {answering}</span><button class="textlink" onclick={chooseAI}>change</button></p>{/if}
  {/if}
 <p class="line chatline"><span class="dot" class:live={chats.said(lines)}></span><span>{showChats?'Your chats':current&&chats.said(lines)?current.title:'A new conversation'}</span>
  <button class="textlink" aria-expanded={showChats} onclick={()=>{detailsOpen=false;showChats=!showChats;}}>{showChats?'back to the chat':`all chats${library.chats.filter(c=>chats.said(c.lines)).length?` (${library.chats.filter(c=>chats.said(c.lines)).length})`:''}`}</button>
  <button class="textlink" onclick={startChat}>new chat</button></p>
 <p class="line">{lines.filter(l=>l.role==='user').length} messages in this chat</p>

 </div>
 </details>
 </header>

 {#if (status && !status.ai) || choosing}
  <aside class="choose" aria-label="Choose your AI">
   <p class="chooselead"><b>Choose the AI you talk to.</b> Any AI works: Vestige remembers for it the same way. {#if status?.ai || choosing}<button class="textlink" onclick={()=>choosing=false}>close</button>{/if}</p>
   <AiChooser onReady={ready} done={!!status?.ai}/>
  </aside>
 {/if}

 {#if showChats}
  <!-- Your chats: every conversation kept on this device, newest first, as words on threads of light. -->
  <section class="chats" aria-label="Your chats">
   <p class="chats-bar"><b>Your chats</b><button class="textlink" onclick={()=>showChats=false}>back to the chat</button></p>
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
         <span class="cmeta">{stampIso(new Date(c.updatedAt).toISOString())} · {ago(new Date(c.updatedAt).toISOString())} · {saidCount(c)} {saidCount(c)===1?'message':'messages'}{c.id===library.current?' · open now':''}</span></button>
        {#if confirmDelete===c.id}
         <p class="cacts warn">Delete this chat from this device? What {persona.companion} remembered stays in Vestige.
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


 {#snippet staraSigil(mode:'rest'|'gold'|'pulse')}
  <button type="button" class="avatar" class:gold={mode==='gold'} class:pulse={mode==='pulse'} aria-label={`Pulse ${persona.companion}’s heart`}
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
  <article class="assistant">{@render staraSigil('rest')}<p>{OPENER}</p></article>
  {#if lines.length===0&&entityIndex.size===0&&__WEB__&&!busy}
   <div class="fresh-sparks demo-invite" aria-label="Try a living demo universe">
    <button type="button" class="spark-line guarded" disabled={demoLoading} onclick={()=>void startDemoLife()}>
     <span class="spark-glyph" aria-hidden="true">✦</span>
     <span class="spark-topic">{demoLoading?'waking a living universe…':'step into a living demo life'}</span>
     <span class="spark-meta">· watch RSB ignite in 5 seconds →</span>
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
    {#if confirmExitDemo}
     <p class="umeta"><span>Are you sure? This clears your active chats &amp; demo memories (back up in Settings first if needed).</span>
      <button type="button" class="textlink gold" disabled={demoLoading} onclick={()=>void exitDemoLife()}>yes, reset demo</button>
      <button type="button" class="textlink" onclick={()=>confirmExitDemo=false}>cancel</button></p>
    {:else}
     <p class="umeta"><span>demo universe active</span><button type="button" class="textlink" disabled={demoLoading} onclick={()=>confirmExitDemo=true}>exit demo &amp; start fresh</button></p>
    {/if}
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
       {@const savedMem=memories.get(t.saved.id)}
       <div class="saved-lens">
        <p class="saved-quote">“{t.saved.memory}”</p>
        <p class="saved-meta">
         <span>{t.saved.id}{#if savedMem} · {agoOf(savedMem)}{/if}</span>
         <button type="button" class="textlink gold" onclick={(ev)=>holdInHeart(i,ev.currentTarget,t.saved?.id)}>{heldLines.includes(i)?'✦ held in heart':'✦ hold in heart'}</button>
         <button type="button" class="textlink" onclick={()=>{if(t.saved){const full=memories.get(t.saved.id)??{id:t.saved.id,content:t.saved.memory,nodeType:'note',tags:t.saved.tags,createdAt:new Date().toISOString(),retentionStrength:1};emit('proofOfCare',full);}}}>✦ proof-of-care</button>
         <button type="button" class="textlink" onclick={()=>emit('goto',{tab:'came',memoryId:t.saved?.id})}>show in universe →</button>
        </p>
       </div>
      {/if}
     {:else if t?.held}
      <!-- Free paused after 5 RSB moments: it waits, whole, for Pro. -->
      <div class="chips"><button class="chip held" onclick={()=>emit('pro',true)} title={t.held.memory}>{line.cameHome?'✦ came home with Pro':'✦ waiting for Pro · 5 free RSB moments used'}</button></div>
     {:else if t?.save_skipped==='health_off'||t?.save_skipped==='health_consent'}
      <div class="chips"><span class="chip">not saved · health details are off{app?.health===null?' until you choose':''}</span></div>
     {:else if t?.save_skipped}
      <div class="chips"><button class="chip" onclick={()=>emit('pro',true)}>not saved · upgrade for unlimited RSB moments</button></div>
     {:else if t?.save_error}
      <div class="chips"><span class="chip warn">not saved · {t.save_error}</span></div>
     {:else if t?.asked}
      <!-- Stara asked what a word means rather than guess: the answer is saved as the person's own word. -->
      <div class="chips"><span class="chip">{'Word' in t.asked?`asked what “${t.asked.Word}” means`:`asked if you meant ${t.asked.Name[1]}`}</span></div>
     {:else if line.offRecord}
      <div class="chips"><span class="chip">off the record</span></div>
     {:else if t}
      <div class="chips"><span class="chip">just chatting · not saved</span></div>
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
    <article class="assistant reply" class:old={i<born}>
     {@render staraSigil(line.turn?.came_back.length?'gold':'rest')}
     <div class="said">
      <p class:found={!!found&&line.text.toLowerCase().includes(found)}>{#each words(line.text) as w}{#if w.w.trim()}{@const ent=matchEntityToken(w.w)}{#if ent}<button type="button" class="living-word" class:w={line.reveal!=null&&!still} class:guarded={ent.guarded} style:--d={`${(line.reveal??0)+w.d}s`} onpointerenter={(ev)=>{mind.engine?.flare(ent.ids);linkTo(ent.latest.id,ev.currentTarget,ent.guarded?'gold':'violet');}} onpointerleave={unlink} onclick={()=>openLens=openLens?.line===i&&openLens.key===ent.key?null:{line:i,key:ent.key}}>{w.w}</button>{:else if line.reveal!=null&&!still}<span class="w" style:--d={`${(line.reveal??0)+w.d}s`}>{w.w}</span>{:else}{w.w}{/if}{:else}{w.w}{/if}{/each}</p>
      {#if openLens?.line===i}
       {@const lens=entityIndex.get(openLens.key)}
       {#if lens}
        <div class="inline-lens" class:goldline={lens.guarded}>
         <p class="cl-who">{lens.label} · {lens.ids.length} {lens.ids.length===1?'memory':'memories'} · {agoOf(lens.latest)}{lens.guardLabel?` · ${lens.guardLabel}`:''}</p>
         <p class="cl-old">“{lens.latest.content}”</p>
         <p class="umeta">
          <button type="button" class="textlink" onclick={()=>{ask(lens.latest);openLens=null;}}>ask deeper ↵</button>
          <button type="button" class="textlink gold" onclick={()=>emit('goto',{tab:'came',memoryId:lens.latest.id})}>open in universe →</button>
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
       <!-- Backfill raised older memories for this turn: one small light, not a card per memory. -->
       {@const cb=line.turn.came_back}
       <button class="cameback" class:fresh={i>=born&&line.reveal!=null} aria-expanded={openCame===i} data-receipt={cb[0].receipt_id}
        style:--d={`${Math.max(0,(line.reveal??0)+0.4)}s`}
        onpointerenter={(ev)=>linkTo(cb[0].memory_id,ev.currentTarget,'gold')} onpointerleave={unlink}
        onclick={()=>openCame=openCame===i?null:i}>
        <span class="spark" aria-hidden="true">✦</span>{#if ['browser-rust-quote-v1','browser-h2sk-v1'].includes(line.turn.memoryEngine??'')&&cb.length===1&&cb[0].shared_entity}{pretty(cb[0].shared_entity).toUpperCase()} CAME BACK{:else}{cb.length} {cb.length===1?'memory':'memories'} came back{/if}
       </button>
       {#if ['browser-rust-quote-v1','browser-h2sk-v1'].includes(line.turn.memoryEngine??'')&&cb.length===1&&cb[0].receipt_id}
        <button class="textlink quick-undo" aria-label={`Undo recall for ${pretty(cb[0].shared_entity)||'this memory'}`} disabled={undone.includes(cb[0].receipt_id)} onclick={()=>void undoCame(cb[0].receipt_id!)}>{undone.includes(cb[0].receipt_id)?'Undone ✓':'Undo'}</button>
        <code class="quick-receipt">{cb[0].receipt_id}</code>
        {#if undoError&&undoError.receipt===cb[0].receipt_id&&openCame!==i}<p class="cl-why" role="alert">{undoError.text}</p>{/if}
       {/if}
       {#if openCame===i}
        <ol class="stars goldline">
         {#each cb as c (c.memory_id)}
          {@const cameMem=memories.get(c.memory_id)}
          <li class="lit gold" data-came={c.memory_id} data-receipt={c.receipt_id} onpointerenter={(ev)=>linkTo(c.memory_id,ev.currentTarget,'gold')} onpointerleave={unlink}>
           <span class="udot" style:--c="#ffd58a" aria-hidden="true"></span>
           <p class="cl-who">{c.shared_entity?pretty(c.shared_entity):`${persona.companion} noticed`}{#if cameMem} · {agoOf(cameMem)}{/if} · <span>{score(c.old_score)}</span> → <b>{score(c.new_score)}</b> {__WEB__?'importance':'days'}</p>
           <p class="cl-old">{c.content?voice(c.content,persona.user,isImported(memories.get(c.memory_id))):c.memory_id}</p>
           {#if c.why}
            <p class="cl-why">{c.why}</p>
            {#if c.path&&c.path.length===1&&c.path[0].startsWith('applies:')}<p class="cl-why">Stara filed it for this kind of moment when it was saved.</p>
            {:else if c.path&&c.path.length>1}<p class="cl-why">Joined by {c.path.map(p=>p.includes(':')&&!p.includes(' ')?pretty(p):`“${p}”`).join(' → ')}, never connected before.</p>
            {:else if c.path&&c.path.length===1&&c.path[0].startsWith('person:')}<p class="cl-why">It’s about {pretty(c.path[0])}, who you named.</p>
            {:else if c.path&&c.path.length===1}<p class="cl-why">Both carry {pretty(c.path[0])}.</p>{/if}
            <p class="cl-why">Something worth checking, not proof that one caused the other.</p>
           {:else}
            <p class="cl-why">It came back because both memories name {pretty(c.shared_entity)}. A shared name, not proof that one caused the other.</p>
           {/if}
           <p class="proof-id">{c.receipt_id??'no receipt'}</p>
           <p class="umeta">
            <button class="textlink gold" onclick={()=>emit('goto',{tab:'came',receiptId:c.receipt_id??undefined})}>Open in Your universe →</button>
            <button class="textlink" onclick={()=>{draft=`What should I keep in mind about ${pretty(c.shared_entity)}?`;void tick().then(()=>input?.focus());}}>Ask about it</button>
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
           <p class="utext" class:gone={!m&&missing.includes(id)}>{m?.content??(missing.includes(id)?'This memory isn’t in your Vestige anymore.':'Reading this memory…')}</p>
           {#if m}<p class="umeta"><span>{m.nodeType} · {agoOf(m)}</span>
            <button class="textlink" onclick={()=>ask(m)}>ask about it</button>
            <button class="textlink" onclick={()=>emit('goto',{tab:'came',memoryId:id})}>show in your universe</button></p>{/if}
          </li>
         {/each}
        </ol>
       {/if}
      {/if}
      <div class="reply-acts">
       <button type="button" class="act-word" class:gold={heldLines.includes(i)} onclick={(ev)=>holdInHeart(i,ev.currentTarget,line.turn?.used[0])}>{heldLines.includes(i)?'✦ held in heart':'✦ hold close'}</button>
       <button type="button" class="act-word" class:speaking={speakingLine===i} onclick={()=>speakLine(i,line)}>
        {#if speakingLine===i}<span class="voice-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>{voiceWarmPct!==null?`voice ${voiceWarmPct}%`:'speaking'}{:else}◈ listen{/if}
       </button>
       <button type="button" class="act-word" onclick={()=>pullThread(line)}>↳ pull thread</button>
       {#if line.turn?.came_back.length&&captureSupported()}
        {@const cb0=line.turn.came_back[0]}
        <button type="button" class="act-word gold" onclick={()=>emit('recordMoment',{memoryId:cb0.memory_id,triggerId:line.turn?.saved?.id??'',entity:cb0.shared_entity,before:cb0.old_score,after:cb0.new_score,receiptId:cb0.receipt_id,source:'talk',h2sk:cb0.h2sk})}>↓ capture moment</button>
       {/if}
      </div>
     </div>
    </article>
   {/if}
  {/each}
  {#if example}
   <!-- What Backfill does, shown once in the orientation: the same lines a real moment gets, labelled, never saved. -->
   <div class="example" role="note" aria-label="An example of a memory coming back. Nothing is saved.">
    <p class="exlabel">✦ Example · nothing is saved</p>
    <article class="user saved personal cause">
     <p class="text">Maya just found out she’s allergic to peanuts.</p>
     <div class="chips"><span class="chip lead">remembered</span><span class="chip">Maya</span><span class="chip personal">peanut allergy</span></div>
    </article>
    <article class="assistant reply">
     {@render staraSigil('gold')}
     <div class="said">
      <p>I remember that dinner with Maya, when she felt off afterwards. It could be worth checking what was in that meal.</p>
      <span class="cameback fresh" style:--d="0.5s"><span class="spark" aria-hidden="true">✦</span>1 memory came back</span>
      <ol class="stars goldline">
       <li class="lit gold">
        <span class="udot" style:--c="#ffd58a" aria-hidden="true"></span>
        <p class="cl-who">Maya · <span>{__WEB__?'0.11':'2.40'}</span> → <b>{__WEB__?'3.92':'3.60'}</b> {__WEB__?'importance':'days'}</p>
        <p class="cl-old">Dinner with Maya last month. She felt off afterwards.</p>
        <p class="cl-why">It came back because both memories name Maya. A shared name, not proof that one caused the other.</p>
        <p class="cl-why">A real one carries its receipt, with an Undo.</p>
       </li>
      </ol>
     </div>
    </article>
   </div>
  {/if}
  {#if busy&&reflexCard?.came_back.length}<aside class="reflex-card" aria-label="Memory arrived" aria-live="polite">
   {#each reflexCard.came_back as c}<strong>✦ {pretty(c.shared_entity).toUpperCase()||'A MEMORY'} CAME BACK</strong>{#if c.receipt_id}<button class="textlink" disabled={undone.includes(c.receipt_id)} onclick={()=>void undoCame(c.receipt_id!)}>{undone.includes(c.receipt_id)?'Undone ✓':'Undo'}</button> <code>{c.receipt_id}</code>{/if}{/each}
  </aside>{/if}
  {#if busy}<article class="assistant" class:thinking={!replyDraft}>{@render staraSigil('pulse')}<p aria-live="polite" aria-atomic="false">{replyDraft||(localProgress?.phase==='download'?`Downloading ${localProgress.modelLabel??'your model'} · ${Math.min(100,Math.round(localProgress.loaded/Math.max(1,localProgress.total)*100))}%`:localProgress?.phase==='loading'?`Opening ${localProgress.modelLabel??'your model'}…`:localProgress?.phase==='generating'?localProgress.detail||'Writing your reply…':'Remembering…')}{#if __WEB__&&localProgress} <button class="textlink" onclick={()=>void cancelLocal()}>cancel</button>{/if}</p></article>{/if}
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
     <button class="textlink" onclick={()=>{const m=peek?.memory;peek=null;if(m)emit('goto',{tab:'came',memoryId:m.id});}}>{__WEB__?'open in universe →':'what would it bring back?'}</button>
     <button class="textlink x" aria-label="Close" onclick={()=>peek=null}>×</button>
    {/if}
   </span>
  </div>
 {/if}

 {#if ageAsked}
  <div class="offrecord ask" role="group" aria-label="Your age">
   {#if under18}
    <span aria-hidden="true">◌</span> Vestige Companion is made for adults, so {persona.companion} can’t chat with you here. If you need someone to talk to now, call or text 988 in the US, or <button class="textlink" onclick={()=>void owner.helpOpen('world').catch(()=>{})}>find a helpline near you</button>.
   {:else}
    <span aria-hidden="true">✦</span> Vestige Companion is for adults 18 and older. Companion chatbots may not be suitable for some minors.
    <button class="textlink" onclick={()=>void choose({adult:true})}>I’m 18 or older</button>
    <button class="textlink" onclick={()=>under18=true}>I’m under 18</button>
   {/if}
  </div>
 {:else if healthAsked}
  <div class="offrecord ask" role="group" aria-label="Health details">
   <span aria-hidden="true">✦</span> Can {persona.companion} remember health details, like allergies, medicines, conditions or a pregnancy, for you and the people you care about? They stay in your Vestige on this device, and they’re how {persona.companion} can warn you later.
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
 {#if composerRadar.length>0&&!busy&&!whisper.length}
  <p class="radar-line" role="status" aria-live="polite">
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
 {#if __WEB__&&liveVoice}
  <p class="radar-line live-voice-bar" role="status" aria-live="polite">
   <span class="spark" aria-hidden="true">◈</span>
   <span class="radar-lead">Live voice · {getSelectedVoicePersona().name}</span>
   <span>{listening?'listening…':speakingLine!==null?(voiceWarmPct!==null?`warming voice ${voiceWarmPct}%`:'speaking…'):busy?'remembering…':'ready'}</span>
   <button type="button" class="textlink" onclick={()=>emit('settings',true)}>change voice</button>
   <button type="button" class="textlink" onclick={stopLiveVoice}>end voice</button>
  </p>
 {/if}
 {#if voiceError}<p class="chathint" role="alert">{voiceError}</p>{/if}
 <form class="composer" class:quiet={offRecord} class:rsb-glow={whisper.length>0||listening} style:--heat={heat} bind:this={composer} onsubmit={(e)=>{e.preventDefault();void send();}}>
  <textarea data-stara-compose bind:this={input} bind:value={draft} onkeydown={onKey} oninput={onInput} rows="2" placeholder={listening?'Listening… speak naturally':`Talk to ${persona.companion}…`} aria-label="Message"
   onfocus={()=>{focused=true;detailsOpen=false;mind.engine?.setTyping(true);}}
   onblur={()=>{focused=false;mind.engine?.setTyping(false);}}></textarea>
  <div class="compose-acts">
   {#if __WEB__}
    <button type="button" class="mic-btn" class:live={liveVoice} class:listening aria-pressed={liveVoice}
     aria-label={liveVoice?'Stop Live Voice Mode':'Start Live Voice Mode'}
     title={micSupported?'Live Voice Mode (speak & hear Stara respond)':'Auto-speak replies in Stara’s neural voice'}
     disabled={outOfMessages||ageAsked}
     onclick={toggleLiveVoice}>
     <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"/></svg>
    </button>
   {/if}
   <button type="submit" disabled={busy||!draft.trim()||outOfMessages||ageAsked}>Send <span aria-hidden="true">↵</span></button>
  </div>
 </form>
 <button class="leave-compose" aria-label="Return to conversation" onclick={()=>input.blur()}>Back to chat</button>
  {#if showSupport}<p class="helpline">Need to talk to someone now? Call or text 988 in the US · <button class="textlink" onclick={()=>void owner.helpOpen('world').catch(()=>{})}>helplines everywhere</button></p>{/if}
</main>

<style>
 .quick-undo{margin-left:12px;color:#ffdda8}.quick-receipt{display:block;color:#bda581;font-size:9px;letter-spacing:.03em;overflow-wrap:anywhere;margin:2px 0 5px}
 .radar-line{flex:none;display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 12px;margin:0 0 8px;padding:0 2px;font-size:12px;color:#b8aed6;animation:fadeup .2s ease-out}
 .radar-line .spark{color:#ffd58a;text-shadow:0 0 10px #ffb04a}
 .radar-lead{font:600 9.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;color:#8f84b8}
 .radar-word{all:unset;cursor:pointer;color:#e6dcff;text-decoration:underline;text-decoration-color:#b48cff66;text-underline-offset:3px;transition:color .2s,text-shadow .2s}
 .radar-word:hover,.radar-word:focus-visible{color:#fff;text-shadow:0 0 12px #b48cffcc}
 .radar-word.guarded{color:#ffe2a8;text-decoration-color:#ffd58a88}
 .radar-word.guarded:hover,.radar-word.guarded:focus-visible{color:#fff5dc;text-shadow:0 0 14px #ffc95acc}
 .radar-word small{font:500 9.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em;color:#9d92bf}
 /* Talk has no boxes. Words float on the field's glass; light is the only structure: a glowing
    line beside what you said, a thread of stars for the memories behind a reply, a line of light
    to write on. Actions are words. */
 .talk{position:fixed;top:0;right:0;bottom:0;width:var(--panel-w,600px);z-index:1;display:flex;flex-direction:column;padding:72px 30px 22px;box-sizing:border-box;color:#e8e6f4;font:15px/1.6 ui-sans-serif,system-ui,-apple-system,sans-serif;background:linear-gradient(180deg,#08061299,#05040bf2 18%,#05040bf7);border-left:1px solid #241f3c;box-shadow:-60px 0 120px #04040acc}
 :global(html.gpu) .talk{background:linear-gradient(180deg,#05040b0a,#05040b2e);border-left:none;box-shadow:none}
 .chip,.proof-id,.plabel,.when,.umeta,.cl-who,.role,.badge{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase}

 /* Who you're talking to, then plain sentences, each lit by its own small light. */
 header{margin:0 0 6px;padding-bottom:14px;position:relative}
 .chat-details summary{display:flex;align-items:center;gap:10px;cursor:pointer;list-style:none;font-size:16px;font-weight:600;color:#e8defa;padding:4px 0}
 .chat-details summary::-webkit-details-marker{display:none}
 .summary-label{margin-left:auto;font-size:12px;color:#a296bf;font-weight:400}
 .chat-details{position:relative}
 .details-body{position:absolute;top:100%;left:-12px;right:-12px;z-index:22;padding:16px 14px;max-height:min(60vh,400px);overflow:auto;overscroll-behavior:contain;background:#100b20f5;backdrop-filter:blur(18px);border:1px solid #b48cff33;border-radius:12px;box-shadow:0 15px 50px #0008}
 .leave-compose{display:none}
 .model-progress{font-size:12px;color:#c4b1e6;margin:6px 0}
 header::after{content:'';position:absolute;left:0;right:0;bottom:0;height:1px;background:linear-gradient(90deg,#b48cff55,#b48cff14 60%,transparent)}
 .who{display:flex;align-items:baseline;gap:12px;margin:0 0 8px}
 .name{font-size:22px;font-weight:600;letter-spacing:-.01em;color:#f4efff;text-shadow:0 0 24px #b48cff66}
 .role{font-size:10px;color:#8f89ad}
 .badge{margin-left:auto;font-size:10.5px;color:#ffd98a;text-shadow:0 0 12px #ffc95a99}
 .line{display:flex;align-items:baseline;gap:10px;margin:2px 0;font-size:13px;color:#c9c3e2;min-width:0}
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

 /* Every action is a word that lights under the cursor. */
 .textlink{all:unset;cursor:pointer;flex:none;font:500 12.5px ui-sans-serif,system-ui;color:#cdb8ff;letter-spacing:.01em;text-decoration:underline;text-decoration-color:#cdb8ff44;text-underline-offset:3px;transition:color .2s,text-shadow .2s,text-decoration-color .2s}
 .textlink:hover,.textlink:focus-visible{color:#fff;text-decoration-color:#fff;text-shadow:0 0 12px #b48cffcc}
 .textlink.gold{color:#ffd98a;text-decoration-color:#ffd98a55}
 .textlink.gold:hover,.textlink.gold:focus-visible{color:#fff3d6;text-shadow:0 0 12px #ffc95acc}
 .textlink:disabled{opacity:.4;cursor:default;text-shadow:none}
 .line .textlink{margin-left:2px}

 /* Choosing the AI: the chooser (AiChooser.svelte) on the glass, under one plain sentence. */
 .choose{display:grid;gap:12px;margin:6px 0 14px;max-height:52vh;overflow-y:auto;padding-right:6px;scrollbar-width:thin}
 .chooselead{margin:0;font-size:13.5px;color:#d9d4ef}
 .chooselead b{color:#fff}

 /* Your chats: words on threads of light, grouped by when. */
 .chatline{margin-top:6px}
 .chatline>span:not(.dot){color:#d9d0f5;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .chats{flex:1;min-height:0;overflow-y:auto;display:grid;align-content:start;gap:6px;padding:14px 4px 24px;scrollbar-width:thin}
 .chats-bar{display:flex;align-items:baseline;justify-content:space-between;margin:0 0 4px;font-size:13.5px;color:#e8defa}
 .chatsearch{box-sizing:border-box;width:100%;padding:8px 0;margin-bottom:6px;border:0;border-bottom:1px solid #3b2f63;background:transparent;color:#f4f0ff;font:14px ui-sans-serif,system-ui}
 .chatsearch:focus{outline:none;border-bottom-color:#b48cff}
 .chatsearch::placeholder{color:#6f6a8a}
 .chatgroup{margin:14px 0 2px;font:600 10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;text-transform:uppercase;color:#8f84b8}
 .chathint{margin:6px 0;font-size:13px;color:#8f89ad}
 .chathint.undo{color:#d9d0f5}
 /* The message a search found: lit for a moment when the chat opens on it. */
 .found{animation:found 3.8s ease-out}
 @keyframes found{0%,40%{text-shadow:0 0 16px #ffd58aaa;color:#fff3d6}}
 .chatlist{list-style:none;margin:0;padding:0 0 0 16px;position:relative;display:grid;gap:10px}
 .chatlist::before{content:'';position:absolute;left:3px;top:6px;bottom:6px;width:1px;background:linear-gradient(#b48cff00,#b48cff77 12%,#b48cff44 88%,#b48cff00)}
 .chatlist li{position:relative;display:grid;gap:2px;min-width:0}
 .chatlist li::before{content:'';position:absolute;left:-16px;top:8px;width:7px;height:7px;border-radius:50%;background:#6e5aa8;transition:background .3s,box-shadow .3s}
 .chatlist li.on::before,.chatlist li:hover::before{background:#e6dbff;box-shadow:0 0 10px #b48cff}
 .chatopen{all:unset;cursor:pointer;display:grid;gap:1px;min-width:0}
 .ctitle{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:14.5px;color:#ece7fb;line-height:1.4;transition:color .2s,text-shadow .2s}
 .chatopen:hover .ctitle,.chatopen:focus-visible .ctitle{color:#fff;text-shadow:0 0 12px #b48cff88}
 .chatlist li.on .ctitle{color:#fff}
 .pin{color:#ffd98a}
 .cmeta{font-size:11.5px;color:#77729a}
 .cacts{display:flex;flex-wrap:wrap;gap:4px 14px;margin:0;font-size:12px}
 .cacts .textlink{font-size:11.5px;color:#9d90c8}
 .cacts.warn{color:#ffd9d2;font-size:12.5px}
 .textlink.warn{color:#ffb3a6;text-decoration-color:#ff9b8a66}
 .renameform{display:flex;gap:12px;align-items:baseline}
 .renameform input{flex:1;min-width:0;padding:5px 0;border:0;border-bottom:1px solid #6e5aa8;background:transparent;color:#fff;font:14px ui-sans-serif,system-ui}
 .renameform input:focus{outline:none;border-bottom-color:#d9c6ff}
 .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}

 /* The conversation */
 .thread{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:20px;padding:14px 4px 24px;scrollbar-width:thin}
 article{display:flex;gap:12px;max-width:88%}
 article p{margin:0;white-space:pre-wrap}
 .assistant{align-self:flex-start;align-items:flex-start}
 .assistant p{padding:2px 0;font-size:16px;line-height:1.6;color:#efecfa}
 .avatar{all:unset;cursor:pointer;flex:none;width:28px;height:28px;margin-top:1px;display:grid;place-items:center;position:relative;filter:drop-shadow(0 0 10px #b48cffaa);transition:transform .25s ease,filter .25s ease}
 .avatar:hover,.avatar:focus-visible{transform:scale(1.18);filter:drop-shadow(0 0 16px #e6c6ff)}
 .avatar svg{width:100%;height:100%;overflow:visible}
 .avatar .orb-a,.avatar .orb-b{transform-origin:14px 14px;fill:none;stroke-width:1.15;stroke-linecap:round}
 .avatar .orb-a{stroke:#d7b8ffcc;stroke-dasharray:18 6;animation:sigilSpinA 8s linear infinite}
 .avatar .orb-b{stroke:#ff8ec6aa;stroke-dasharray:14 8;animation:sigilSpinB 11s linear infinite}
 .avatar .sigil-star{fill:#efe2ff;opacity:.75;transform-origin:14px 14px;animation:sigilStar 3.2s ease-in-out infinite}
 .avatar .sigil-heart{fill:#ff7eb8;filter:drop-shadow(0 0 4px #ff7eb8cc);transform-origin:14px 14px;animation:sigilBeat 1.2s ease-in-out infinite}
 .avatar.gold{filter:drop-shadow(0 0 14px #ffc95acc)}
 .avatar.gold .orb-a{stroke:#ffe29ee6}
 .avatar.gold .orb-b{stroke:#ffb347cc}
 .avatar.gold .sigil-star{fill:#fff5d6;opacity:.92}
 .avatar.gold .sigil-heart{fill:#ffd56b;filter:drop-shadow(0 0 6px #ffc95a)}
 .pulse{animation:pulse 1.05s ease-in-out infinite}
 .avatar.pulse .orb-a{animation-duration:1.6s;stroke:#fff0ff}
 .avatar.pulse .orb-b{animation-duration:2.1s;stroke:#ffd58a}
 @keyframes sigilSpinA{to{transform:rotate(360deg)}}
 @keyframes sigilSpinB{to{transform:rotate(-360deg)}}
 @keyframes sigilStar{0%,100%{transform:scale(.88);opacity:.55}50%{transform:scale(1.06);opacity:.95}}
 @keyframes sigilBeat{0%,100%{transform:scale(1)}14%{transform:scale(1.22)}28%{transform:scale(1.04)}42%{transform:scale(1.14)}}
 @keyframes pulse{8%{transform:scale(1.16);filter:drop-shadow(0 0 22px #ffd58a)}22%{transform:scale(1.04)}30%{transform:scale(1.12)}}
 .thinking p{color:#9d98b8}
 .reflex-card{margin:8px 0 14px 40px;padding:2px 0 2px 14px;border-left:1.5px solid #ffd58acc;color:#ffe4ad;font:13px/1.5 ui-sans-serif,system-ui;text-shadow:0 1px 10px #000}
 .reflex-card strong{font-size:10.5px;letter-spacing:.15em;text-shadow:0 0 12px #ffb04a88}.reflex-card code{font-size:10px;color:#d7ba83;overflow-wrap:anywhere}
 .fresh-sparks{display:grid;gap:8px;margin:2px 0 6px 40px;padding-left:14px;border-left:1px solid #b48cff55;animation:fadeup .35s ease-out both}
 .spark-line{all:unset;cursor:pointer;display:flex;align-items:baseline;flex-wrap:wrap;gap:6px;color:#dcd2f8;font-size:13.5px;transition:color .2s,text-shadow .2s}
 .spark-line:hover,.spark-line:focus-visible{color:#fff;text-shadow:0 0 14px #b48cffaa}
 .spark-line.guarded:hover,.spark-line.guarded:focus-visible{text-shadow:0 0 14px #ffc95aaa}
 .spark-glyph{color:#c9b0ff;font-size:11px;text-shadow:0 0 8px #b48cff}
 .spark-line.guarded .spark-glyph{color:#ffd58a;text-shadow:0 0 10px #ffb04a}
 .spark-topic{font-weight:560;color:#f5efff;text-decoration:underline;text-decoration-color:#b48cff55;text-underline-offset:3px}
 .spark-line.guarded .spark-topic{color:#ffe8ba;text-decoration-color:#ffd58a66}
 .spark-meta{font:500 10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.1em;text-transform:uppercase;color:#8f84b8}
 .living-word{all:unset;cursor:pointer;display:inline;color:#f7f1ff;text-decoration:underline;text-decoration-style:dotted;text-decoration-color:#c9b0ffaa;text-underline-offset:4px;text-shadow:0 0 10px #b48cff44;transition:color .2s,text-shadow .2s,text-decoration-color .2s}
 .living-word:hover,.living-word:focus-visible{color:#fff;text-decoration-style:solid;text-decoration-color:#e6d4ff;text-shadow:0 0 16px #b48cffcc}
 .living-word.guarded{color:#fff0d1;text-decoration-color:#ffd58aaa;text-shadow:0 0 10px #ffb04a44}
 .living-word.guarded:hover,.living-word.guarded:focus-visible{color:#fff9eb;text-decoration-color:#ffe2a8;text-shadow:0 0 16px #ffc95acc}
 .inline-lens{display:grid;gap:3px;margin:4px 0 2px;padding-left:14px;border-left:1px solid #b48cff88;animation:fadeup .2s ease-out}
 .inline-lens.goldline{border-left-color:#ffd58aaa}
 .reply-acts{display:flex;align-items:center;flex-wrap:wrap;gap:6px 16px;margin-top:2px;opacity:.58;transition:opacity .22s}
 .assistant:hover .reply-acts,.assistant:focus-within .reply-acts{opacity:1}
 .act-word{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:5px;font:500 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.11em;text-transform:uppercase;color:#988ec0;transition:color .2s,text-shadow .2s}
 .act-word:hover,.act-word:focus-visible{color:#f2ebff;text-shadow:0 0 12px #b48cffaa}
 .act-word.gold,.act-word.speaking{color:#ffd98a;text-shadow:0 0 12px #ffc95a99}
 .voice-bars{display:inline-flex;align-items:flex-end;gap:2px;height:10px}
 .voice-bars i{display:block;width:1.5px;height:4px;background:#ffd98a;box-shadow:0 0 6px #ffc95a;animation:vbar .55s ease-in-out infinite alternate}
 .voice-bars i:nth-child(2){animation-delay:.12s}.voice-bars i:nth-child(3){animation-delay:.24s}.voice-bars i:nth-child(4){animation-delay:.36s}
 @keyframes vbar{from{height:3px}to{height:10px}}
 .chip.action,.tagword{all:unset;cursor:pointer;font:inherit;letter-spacing:inherit;text-transform:inherit;color:inherit;text-decoration:underline;text-decoration-color:transparent;text-underline-offset:3px;transition:color .18s,text-shadow .18s,text-decoration-color .18s}
 .chip.action:hover,.chip.action:focus-visible,.tagword:hover,.tagword:focus-visible{color:#fff;text-decoration-color:#ffffff88;text-shadow:0 0 10px #b48cffaa}
 .saved-lens{display:grid;gap:3px;margin:6px 18px 2px 0;padding-right:12px;border-right:1px solid #b48cff77;text-align:right;animation:fadeup .2s ease-out}
 .saved-quote{margin:0;font-size:13px;font-style:italic;color:#ece4ff}
 .saved-meta{margin:0;display:flex;justify-content:flex-end;align-items:baseline;flex-wrap:wrap;gap:6px 12px;font:500 10px ui-monospace,SFMono-Regular,Menlo,monospace;color:#7f78a4}
 .w{animation:word .7s ease-out both;animation-delay:var(--d)}
 @keyframes word{0%{opacity:0;filter:blur(3px);text-shadow:0 0 18px #c9b0ff}45%{opacity:1;filter:none;color:#f6efff;text-shadow:0 0 14px #b48cffbb}100%{color:#efecfa;text-shadow:0 0 0 #b48cff00}}
 .said{display:grid;gap:8px}
 .reply{animation:fadeup .5s ease-out both}
 @keyframes fadeup{from{opacity:0;transform:translateY(6px)}}

 /* What you said: your words, with a line of light beside them. Violet once Vestige keeps it,
    brighter when it's personal, gold when it brought something back. */
 .user{align-self:flex-end;flex-direction:column;align-items:flex-end}
 .user .text{position:relative;padding:2px 18px 2px 0;font-size:15.5px;color:#ddd3fb;text-align:left}
 .user .text::after{content:'';position:absolute;right:0;top:1px;bottom:1px;width:2px;border-radius:2px;background:linear-gradient(#b8a8f000,#b8a8f0dd 20%,#b8a8f0dd 80%,#b8a8f000);box-shadow:0 0 8px #8a5cff77;transition:box-shadow .4s,background .4s}
 .user.saved .text::after{background:linear-gradient(#b48cff00,#c9a8ff,#b48cff00);box-shadow:0 0 10px #a77bff88;animation:saved 1.6s ease-out}
 .user.personal .text::after{background:linear-gradient(#e6dbff00,#f2e6ff,#e6dbff00);box-shadow:0 0 14px #b48cffaa}
 .user.cause .text::after{background:linear-gradient(#ffd58a00,#ffe2a8,#ffd58a00);box-shadow:0 0 14px #ffd58aaa;animation:cause 2.4s ease-out}
 .user.linked .text::after,.user:hover.saved .text::after{box-shadow:0 0 18px #d9c6ff}
 .user.cause.linked .text::after,.user:hover.cause .text::after{box-shadow:0 0 20px #ffd58a}
 @keyframes saved{0%{box-shadow:0 0 22px #e6dbff}}
 @keyframes cause{0%,30%{box-shadow:0 0 26px #fff3d6}}
 /* What Vestige kept, said in small words under the line: remembered · asthma · diego */
 .chips{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;margin:2px 18px 0 0}
 .chip{all:unset;font:10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;color:#8f84b8}
 .chip+.chip::before{content:'·';margin:0 7px;color:#4a4268}
 .chip.lead{color:#5ce0a0}
 .chip.personal{color:#e6dbff;text-shadow:0 0 10px #b48cff99}
 .chip.warn{color:#ff9b8a;text-transform:none;letter-spacing:0}
 .chip.held{cursor:pointer;color:#ffe7b0;text-shadow:0 0 10px #ffc95a88}
 /* A label can come off: a small × that shows when the label is pointed at or focused. */
 .untag{all:unset;cursor:pointer;margin-left:5px;color:#8f84b8;opacity:0;transition:opacity .15s,color .15s}
 .chip.tagged:hover .untag,.untag:focus-visible{opacity:1}
 .untag:hover,.untag:focus-visible{color:#fff}
 .note.ask{color:#e6dcff}
 .note.ask .textlink{margin-left:8px}
 button.chip:hover{color:#fff}
 .note{margin:4px 16px 0 0;color:#ffb3a6;font-size:12.5px;text-align:right}

 /* A line the field adds: another AI remembered something (teal), or something came back (gold). */
 .event{align-self:stretch;display:flex;align-items:baseline;gap:10px;margin:0;font-size:13px;color:#e8cf9a}
 .event.other{color:#9fe6d6}
 .event .spark{flex:none;color:#ffd58a;text-shadow:0 0 10px #ffb04a}.event.other .spark{color:#6ff3d6;text-shadow:0 0 10px #6ff3d6}
 .event span:nth-child(2){flex:1;display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}

 /* What came back for a reply: champagne-gold shimmer that opens into a radiant gold filament. */
 .cameback{all:unset;cursor:pointer;justify-self:start;display:inline-flex;align-items:center;gap:8px;margin-top:4px;color:#ffe2a8;font:600 13px ui-sans-serif,system-ui;letter-spacing:.01em;text-shadow:0 0 16px #ffc95a77;transition:text-shadow .2s,color .2s,transform .2s}
 .cameback .spark{color:#ffd58a;text-shadow:0 0 12px #ffb04a,0 0 4px #fff6dc}
 .cameback:hover,.cameback:focus-visible,.cameback[aria-expanded="true"]{color:#fff5dc;text-shadow:0 0 22px #ffc95add}
 .cameback.fresh{background:linear-gradient(95deg,#ffd58a 0%,#fff8e4 46%,#ffb84d 72%,#ffe2a8 100%) 0 0/220% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:glowonce 1.6s ease-out both,goldSweep 3.4s ease-in-out infinite;animation-delay:var(--d,0s)}
 @keyframes glowonce{0%{opacity:0;filter:drop-shadow(0 0 0 #ffd58a00)}35%{opacity:1;filter:drop-shadow(0 0 18px #ffd58acc)}100%{opacity:1;filter:drop-shadow(0 0 8px #ffc95a55)}}
 @keyframes goldSweep{0%{background-position:120% 0}100%{background-position:-120% 0}}

 /* The memories behind a reply: its stars, then the words "N memories behind this reply". */
 .proof{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
 .pdot{all:unset;cursor:pointer;width:8px;height:8px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff 0,var(--c) 45%,#1a0f30 100%);box-shadow:0 0 8px var(--c);animation:lit .6s ease-out both;animation-delay:var(--k,0s)}
 .pdot.gold{--c:#ffd58a}
 .pdot:hover,.pdot:focus-visible{transform:scale(1.4)}
 @keyframes lit{0%{opacity:0;transform:scale(.4)}50%{opacity:1;transform:scale(1.6);box-shadow:0 0 18px var(--c)}}
 .plabel{all:unset;cursor:pointer;font-size:9.5px;color:#8f89ad;margin-left:6px;transition:color .2s,text-shadow .2s}
 .plabel:hover,.plabel:focus-visible,.plabel[aria-expanded="true"]{color:#efe8ff;text-shadow:0 0 10px #b48cffaa}

 /* A constellation: each memory a star on one thread of light, its words beside it. A row
    stays dim until its memory's light arrives from the sky, then it shines. */
 .stars{list-style:none;margin:6px 0 2px;padding:0 0 0 24px;position:relative;display:grid;gap:14px;animation:fadeup .25s ease-out both}
 .stars::before{content:'';position:absolute;left:4px;top:8px;bottom:8px;width:1px;background:linear-gradient(#b48cff00,#b48cffaa 12%,#b48cff66 88%,#b48cff00)}
 .stars.goldline::before{width:1.5px;background:linear-gradient(#ffd58a00,#ffe7b0ee 14%,#ffb84d88 86%,#ffd58a00);box-shadow:0 0 14px #ffc95a88}
 .stars li{position:relative;display:grid;gap:3px;opacity:.5;transition:opacity .6s}
 .stars li.lit{opacity:1}
 .udot{position:absolute;left:-24px;top:6px;width:9px;height:9px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff 0,var(--c) 45%,#1a0f30 100%);box-shadow:0 0 6px var(--c);transition:box-shadow .5s,transform .5s}
 .stars li.lit .udot{box-shadow:0 0 14px var(--c),0 0 3px #fff;transform:scale(1.1)}
 .utext{font-size:14px;line-height:1.5;color:#ece7fb;display:-webkit-box;-webkit-line-clamp:3;line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
 .utext.gone{color:#8f89ad;font-style:italic}
 .umeta{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 14px;font-size:9.5px;color:#77729a;margin:0}
 .umeta .textlink{font-size:12px;text-transform:none;letter-spacing:.01em}
 .cl-who{font-size:10.5px;color:#ffd58a;margin:0}
 .cl-who b{color:#fff3d6;background:rgba(255,213,138,.12);border:1px solid rgba(255,213,138,.28);border-radius:999px;padding:1px 7px;text-shadow:0 0 10px #ffc95a88}
 .cl-old{font-size:14px;line-height:1.45;color:#fff;margin:0}
 .cl-why{font-size:12px;color:#a9a5c2;margin:0}
 .proof-id{font-size:10px;color:#6f6a8a;margin:0;letter-spacing:.06em;text-transform:none}

 /* The memory under the cursor in the field, said in words above the composer. */
 .peek{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:2px 12px;margin:0 0 12px;padding:0 2px;animation:fadeup .16s ease-out}
 .peek .ptext{font-size:13.5px;color:#e4dff5;display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
 .peek.pinned .ptext{color:#fff;text-shadow:0 0 14px #b48cff55}
 .peek .when{font-size:9.5px;color:#77729a}
 .peek .acts{grid-column:2/4;display:flex;gap:16px;flex-wrap:wrap}
 .peek .x{margin-left:auto;text-decoration:none;font-size:16px}
 .peek>.pdot{animation:none;cursor:default}

 /* Who you are talking to: a quiet line at the top of every conversation and every three hours. */
 .ainotice{align-self:stretch;margin:0;font-size:12px;color:#a9a5c2;text-align:center;letter-spacing:.01em}
 /* Where to reach a person now: plain lines under a support-first reply, never a box. */
 .help{display:grid;gap:3px;margin-top:6px;padding-left:12px;border-left:1px solid #9fe6d6aa;color:#e6f7f2;font-size:13.5px}
 .help p{margin:0;font-size:13.5px;line-height:1.5;color:#e6f7f2}
 .help b{color:#fff}
 .help .hlead{color:#c9f2e8}
 .help .where{font:10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;color:#8fbfb3}
 .help .urgent{color:#ffd9d2}
 .helpline{margin:2px 0 0;font-size:11.5px;color:#8f89ad}
 .helpline .textlink{font-size:11.5px}

 /* Notices are sentences, not boxes. */
 .offrecord{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin:0 0 10px;color:#c9c2e6;font-size:12.5px}
 .offrecord>span{color:#b48cff}
 .offrecord .textlink{margin-left:auto}
 .offrecord.limit{color:#ffe7b0}
 .offrecord.ask{color:#e6dcff;line-height:1.5}
 .offrecord.ask .textlink{margin-left:0}
 .offrecord.limit>span{color:#ffd98a;text-shadow:0 0 10px #ffc95a}

 /* Where you write: translucent starlight glass that warms with your cadence and breathes molten gold on RSB recall. */
 .composer{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:10px;padding:10px 14px;flex-shrink:0;min-width:0;border:1px solid #b48cff55;border-radius:16px;background:rgba(16,11,32,.86);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);box-shadow:0 10px 32px #0006,inset 0 1px 0 rgba(235,222,255,.08);isolation:isolate;transition:border-color .28s ease,box-shadow .28s ease,background .28s ease}
 .composer:focus-within{border-color:#d2b8ff;background:rgba(18,12,38,.92);box-shadow:0 0 0 2px #b48cff26,0 0 28px #9b6bff3d,inset 0 1px 0 rgba(242,232,255,.14)}
 .composer.rsb-glow,.composer.rsb-glow:focus-within{border-color:#ffe4a8;background:rgba(26,18,34,.92);box-shadow:0 0 0 2px rgba(255,213,138,.55),0 0 34px rgba(255,196,92,.72),0 0 70px rgba(232,168,76,.34),inset 0 1px 0 rgba(255,244,214,.28);animation:rsbBreathe 2.4s ease-in-out infinite}
 .composer.rsb-glow::before{opacity:.95;height:1.5px;animation:sheen 2.4s linear infinite}
 .composer.rsb-glow button{color:#ffe8b3;text-shadow:0 0 14px #ffc95acc}
 @keyframes rsbBreathe{0%,100%{box-shadow:0 0 0 2px rgba(255,213,138,.48),0 0 28px rgba(255,196,92,.62),0 0 60px rgba(232,168,76,.28),inset 0 1px 0 rgba(255,244,214,.22)}50%{box-shadow:0 0 0 2.5px rgba(255,226,162,.72),0 0 42px rgba(255,204,104,.86),0 0 84px rgba(232,174,80,.42),inset 0 1px 0 rgba(255,248,224,.36)}}
 .composer::after{content:'';position:absolute;left:0;right:0;bottom:0;height:1px;
  background:linear-gradient(90deg,transparent,color-mix(in srgb,#5a4f86,#e6dbff calc(var(--heat,0) * 100%)) 18%,color-mix(in srgb,#5a4f86,#e6dbff calc(var(--heat,0) * 100%)) 82%,transparent);
  box-shadow:0 0 calc(4px + var(--heat,0) * 18px) color-mix(in srgb,transparent,#b48cff calc(30% + var(--heat,0) * 60%))}
 .composer::before{content:'';position:absolute;left:0;right:0;bottom:0;height:1px;pointer-events:none;background:linear-gradient(110deg,#b48cff00 25%,#ffffff 48%,#ffd58a 52%,#b48cff00 75%) 0 0/250% 100%;opacity:0;transition:opacity .3s;z-index:1}
 .composer.warm::before{opacity:0}
 .composer.quiet::after{background:repeating-linear-gradient(90deg,#5a4f86 0 6px,transparent 6px 12px);box-shadow:none}
 @keyframes sheen{to{background-position:-250% 0}}
 textarea{all:unset;display:block;box-sizing:border-box;width:100%;min-width:0;padding:4px 2px;font-size:16px;line-height:1.5;color:#fff;-webkit-text-fill-color:#fff;caret-color:#edddff;min-height:54px;max-height:240px;field-sizing:content;overflow-y:auto;overscroll-behavior:contain;white-space:pre-wrap;overflow-wrap:anywhere}
 textarea::placeholder{color:#c5b9df;-webkit-text-fill-color:#c5b9df;opacity:1}
 .composer button{all:unset;cursor:pointer;min-height:44px;padding:0 4px;font:600 13.5px ui-sans-serif,system-ui;color:color-mix(in srgb,#d9c9fa,#ffffff calc(var(--heat,0) * 100%));text-shadow:0 0 calc(var(--heat,0) * 16px) #b48cff;transition:color .2s}
 .composer button:hover:not(:disabled){color:#fff;text-shadow:0 0 14px #b48cff}
 .composer button:disabled{opacity:.4;cursor:default}
 .compose-acts{display:flex;align-items:center;gap:8px}
 .composer .mic-btn{display:grid;place-items:center;width:36px;height:36px;min-height:36px;padding:0;border-radius:999px;color:#c9b8f2;border:1px solid transparent;transition:color .2s,border-color .2s,box-shadow .2s,background .2s}
 .composer .mic-btn svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
 .composer .mic-btn:hover:not(:disabled),.composer .mic-btn:focus-visible{color:#fff;border-color:#b48cff66;background:#b48cff18}
 .composer .mic-btn.live{color:#ffd98a;border-color:#ffd98a66;background:rgba(255,217,138,.12);box-shadow:0 0 14px rgba(255,205,112,.35)}
 .composer .mic-btn.listening{color:#fff;border-color:#82f9dc;background:rgba(111,243,214,.20);box-shadow:0 0 18px rgba(111,243,214,.55)}
 .live-voice-bar{color:#ffe6b5}

 /* The orientation's example: real lines, set apart by a quiet label and a thread down its side. */
 .example{display:grid;gap:18px;padding:4px 0 4px 16px;position:relative;animation:fadeup .4s ease-out both}
 .example::before{content:'';position:absolute;left:0;top:0;bottom:0;width:1px;background:linear-gradient(#ffd58a00,#ffd58a88 12%,#ffd58a55 88%,#ffd58a00)}
 .exlabel{margin:0;font:600 10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;text-transform:uppercase;color:#ffd58a;text-shadow:0 0 10px #ffb04a88}
 .example .cameback{cursor:default}
 .user.old .text::after,.reply.old,.reply.old .pdot{animation:none}
 @media(max-width:767px){
  .talk{top:var(--view-top,0px);bottom:auto;height:var(--view-h,100vh);height:var(--view-h,100dvh);width:100%;min-height:0;overflow:hidden;overflow-anchor:none;padding:30vh 18px max(10px,env(safe-area-inset-bottom));padding:30lvh 18px max(10px,env(safe-area-inset-bottom));border-left:none;background:linear-gradient(180deg,transparent calc(30vh - 18px),#05040b99 calc(30vh + 32px),#05040bd9);background:linear-gradient(180deg,transparent calc(30lvh - 18px),#05040b99 calc(30lvh + 32px),#05040bd9);box-shadow:none}
  :global(html.gpu) .talk{background:linear-gradient(180deg,transparent calc(30vh - 18px),#05040b99 calc(30vh + 32px),#05040bd9);background:linear-gradient(180deg,transparent calc(30lvh - 18px),#05040b99 calc(30lvh + 32px),#05040bd9)}
  header{margin:0 0 2px;padding-bottom:8px}
  .thread{padding:8px 4px 16px;gap:14px}
  .thread,.chats{overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
  .composer{flex-shrink:0}
  .choose{position:fixed;top:calc(var(--view-top,0px) + 64px);left:12px;right:12px;z-index:24;max-height:calc(var(--view-h,100dvh) - 88px);box-sizing:border-box;padding:18px;overflow:auto;background:#100b20f5;border:1px solid #b48cff33;border-radius:14px;box-shadow:0 20px 70px #000a}
  :global(html.keyboard-open) .talk{padding:min(30vh,calc(var(--view-h,100vh) - 160px)) 16px 8px;padding:min(30lvh,calc(var(--view-h,100dvh) - 160px)) 16px 8px}
  :global(html.keyboard-open) header{margin:0;padding-bottom:4px}
  :global(html.keyboard-open) header .who,:global(html.keyboard-open) header .line:not(.chatline){display:none}
  :global(html.keyboard-open) .thread{padding:6px 2px 10px;gap:12px}
  :global(html.keyboard-open) textarea{min-height:52px;max-height:140px}
  :global(html.keyboard-open) .helpline{display:none}
  textarea,input{font-size:16px}
 }
 @media (prefers-reduced-motion:reduce){.pulse,.avatar .orb-a,.avatar .orb-b,.avatar .sigil-star,.avatar .sigil-heart,.reply,.w,.pdot,.user .text::after,.composer.warm::before,.composer.rsb-glow,.composer.rsb-glow::before,.cameback.fresh,.stars{animation:none}}
</style>
