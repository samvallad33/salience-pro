import type {OwnerMemory} from '../desktop/runtime';
import {
 vestige_rank_memories,
 build_arena_snapshot,
 load_arena_snapshot,
 append_arena_turn,
 recall_arena
} from './instant-core/salience_web_core';
import {getWasmCore} from './wasm-init';
import {loadArenaBinary,saveArenaBinary} from './opfs-wal';

let arenaSyncedIds: string[] = [];
let opfsHydrationAttempted = false;

/** Minimum arena score & relative similarity ratio required before an arena hit can rescue/boost turns. */
const MIN_ARENA_SCORE_FLOOR = 1.35;
const MIN_ARENA_RATIO_FLOOR = 0.58;
/** Minimum turn lexical/BM25 score floor & Shtok NQC dispersion floor for v6 fallback precision. */
const MIN_TURN_SCORE_FLOOR = 0.20;
const MIN_TS_NQC_CV = 0.25;

async function tryHydrateArenaFromOpfs(): Promise<void> {
 if (opfsHydrationAttempted) return;
 opfsHydrationAttempted = true;
 try {
  const cached = await loadArenaBinary();
  if (cached && cached.byteLength > 0) {
   load_arena_snapshot(cached);
  }
 } catch {
  // Ignore stale/corrupt OPFS snapshot; live rebuild takes over cleanly.
 }
}

function syncArenaIfNeeded<T extends IndexedMemory>(live: readonly T[]): boolean {
 try {
  if (live.length === 0) return false;
  const matchesCurrent =
   arenaSyncedIds.length === live.length &&
   live.every((m, idx) => arenaSyncedIds[idx] === m.id);
  if (!matchesCurrent) {
   const payload = live.map(m => ({
    id: m.id,
    content: m.content,
    tags: m.tags ?? [],
    timestamp: Math.floor((originalTime(m) ?? ingestionTime(m) ?? Date.now()) / 1000),
    stability: typeof m.importance === 'number' && Number.isFinite(m.importance) ? m.importance : 1.0,
    superseded: Boolean(m.supersededBy)
   }));
   const bytes = build_arena_snapshot(JSON.stringify(payload));
   load_arena_snapshot(bytes);
   arenaSyncedIds = live.map(m => m.id);
   void saveArenaBinary(bytes);
  }
  return true;
 } catch {
  return false;
 }
}

export {append_arena_turn};

type IndexedMemory=OwnerMemory&{importance?:number;supersededBy?:string;importSource?:{createdAt?:string|null}};
// hardcode-scan: closed-class (English closed-class stopwords)
const STOP=new Set('a an and are as at be been before but by can could do does for from had has have how i in into is it its me my of on or our please should that the their them then there these they this to was we were what when where which who why will with would you your'.split(' '));
const stem=(word:string)=>word==='working'?'work':word.length>4&&word.endsWith('s')&&!word.endsWith('ss')?word.slice(0,-1):word;
const words=(text:string)=>text.normalize('NFKC').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
const terms=(text:string)=>new Set(words(text).map(stem).filter(word=>word.length>2&&!STOP.has(word)));
// hardcode-scan: protocol (Strata constraint and identity tag namespace prefixes)
const CONSTRAINT=/^(?:allergy|health|condition|medication|fear|avoid|boundary|dislike|preference):/;
// hardcode-scan: protocol (Strata fact-key tag namespace prefixes)
const FACT_KEY=/^(?:allergy|health|condition|medication|diet|preference|fear|avoid|boundary):/;
// hardcode-scan: protocol (Strata identity tag namespace prefixes)
const IDENTITY=/^(?:person|place|food|object|project):/;
// hardcode-scan: protocol (Strata causal-link tag namespace prefixes)
const LINK_TAG=/^(?:person|pet|place|object|project|allergy|fear|boundary|health|condition):/;
const STANDING_CLAUSE=/(?:^|[.!?\n]\s*)(?:please\s+)?(?:always|never|don['’]t|do\s+not)\s+(?!mind\b|know\b|worry\b|remember\s+(?:i|we|my)\b)[\p{L}0-9]+\s+[\p{L}0-9]+/iu;
const UUID_RE=/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

function isMultiSentenceStandingRule(m:IndexedMemory):boolean{
 const text=m.content.trim();
 if(!text||text.endsWith('?'))return false;
 return STANDING_CLAUSE.test(text);
}

const canonical=(text:string)=>words(text).join('-');

function ingestionTime(memory:IndexedMemory):number|null{
 if(typeof memory.createdAt==='string'&&Number.isFinite(Date.parse(memory.createdAt))){
  return Date.parse(memory.createdAt);
 }
 return null;
}

function originalTime(memory:IndexedMemory):number|null{
 // An import explicitly marked "original time unknown" keeps originalTime null so archive-vs-archive
 // ordering never fabricates chronology, while `ended()` still lets newer live `ends:` tags retire it.
 if(memory.importSource&&memory.importSource.createdAt==null&&!memory.validFrom)return null;
 for(const value of [memory.importSource?.createdAt,memory.validFrom,memory.createdAt]){
  if(typeof value==='string'&&Number.isFinite(Date.parse(value)))return Date.parse(value);
 }
 return null;
}

function formatVestigeDate(ms:number|null){
 if(ms===null||ms<=0)return '';
 const d=new Date(ms);
 if(!Number.isFinite(d.getTime()))return '';
 const pad=(n:number)=>String(n).padStart(2,'0');
 const days=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
 return `${d.getUTCFullYear()}/${pad(d.getUTCMonth()+1)}/${pad(d.getUTCDate())} (${days[d.getUTCDay()]}) ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function personHandles(memory:IndexedMemory):Set<string>{
 const handles=new Set(
  memory.tags
   .filter(t=>/^(?:person|facts-of):/.test(t))
   .map(t=>canonical(t.slice(t.indexOf(':')+1)))
   .filter(Boolean)
 );
 return handles;
}

function ended(fact:IndexedMemory,endings:IndexedMemory[]):boolean{
 const keys=fact.tags
  .filter(t=>FACT_KEY.test(t))
  .map(t=>canonical(t.slice(t.indexOf(':')+1).split('=')[0]))
  .filter(Boolean);
 if(!keys.length||!endings.length)return false;

 const at=originalTime(fact);
 const factIngest=ingestionTime(fact);
 const people=personHandles(fact);
 const effectiveFactPeople=people.size>0?people:new Set(['me']);

 return endings.some(end=>{
  if(end.id===fact.id)return false;
  const endTime=originalTime(end);
  const endIngest=ingestionTime(end);

  // Temporal precedence:
  // 1. Both original timestamps known -> ending must be strictly newer (`endTime > at`).
  // 2. Imported `fact` has unknown `originalTime` (`at === null`) -> allow a newer ending whose
  //    original or ingestion timestamp is on/after `fact`'s ingestion (or any live non-imported `ends:`),
  //    so dateless imported facts are never immortal against later user corrections!
  if(at!==null){
   if(endTime===null||endTime<=at)return false;
  }else{
   const endEffective=endTime??endIngest;
   if(endEffective===null)return false;
   if(end.importSource&&end.importSource.createdAt==null&&!end.validFrom)return false;
   if(factIngest!==null&&!end.importSource&&endEffective<factIngest)return false;
   if(factIngest!==null&&end.importSource&&endEffective<=factIngest)return false;
  }

  const declared=end.tags.filter(t=>t.startsWith('ends-of:')).map(t=>canonical(t.slice(8))).filter(Boolean);
  const endPeople=declared.length?declared:[...personHandles(end)];
  const effectiveEndPeople=endPeople.length?endPeople:['me'];
  const shared=effectiveEndPeople.some(who=>effectiveFactPeople.has(who));
  if(!shared)return false;

  return end.tags.filter(t=>t.startsWith('ends:')).some(t=>{
   const key=canonical(t.slice(5));
   return !!key&&keys.some(f=>f===key||f.startsWith(key+'-')||key.startsWith(f+'-'));
  });
 });
}

function hasTopicalTokenOverlap(m:IndexedMemory,qTerms:ReadonlySet<string>,queryUuids:readonly string[]):boolean{
 if(queryUuids.length){
  const lower=m.content.toLowerCase();
  if(queryUuids.some(u=>lower.includes(u)))return true;
 }
 if(qTerms.size===0)return false;
 const mc=terms(m.content);
 for(const qw of qTerms)if(mc.has(qw))return true;
 const mt=terms(m.tags.join(' '));
 for(const qw of qTerms)if(mt.has(qw))return true;
 return false;
}

function computeNormalizedQueryCommitment(scores:readonly number[]):number{
 const active=scores.filter(v=>Number.isFinite(v)&&v>0);
 if(active.length===0)return 0;
 if(active.length===1)return 1.0;
 const meanAll=active.reduce((a,b)=>a+b,0)/active.length;
 if(meanAll<=1e-9)return 0;
 const top=[...active].sort((a,b)=>b-a).slice(0,Math.min(5,active.length));
 const meanTop=top.reduce((a,b)=>a+b,0)/top.length;
 const variance=top.reduce((acc,v)=>{
  const rel=(v-meanTop)/meanAll;
  return acc+rel*rel;
 },0)/top.length;
 return Math.sqrt(variance);
}

/** Select actual records for the model; this never declares a recall or writes
 * a fact. Explicit, person-scoped endings retire older index entries only.
 * Zero unconditional first-person pronoun (`I/my/me`) boost and zero unrelated padding. */
export function rankMemories<T extends IndexedMemory>(memories:readonly T[],message:string):T[]{
 if(!message.trim())return [];
 const active=memories.filter(m=>!m.supersededBy&&!m.importInvalidated&&!m.tags.includes('companion-link'));
 const endings=active.filter(m=>m.tags.some(t=>t.startsWith('ends:')));
 const query=terms(message);
 const queryUuids=(message.match(UUID_RE)??[]).map(u=>u.toLowerCase());
 const phrase=' '+words(message).map(stem).join(' ')+' ';

 return active
  .filter(m=>!ended(m,endings))
  .map((m,index)=>{
   const content=terms(m.content),tagText=terms(m.tags.join(' '));
   const matched=m.tags.filter(t=>IDENTITY.test(t)&&phrase.includes(' '+words(t.slice(t.indexOf(':')+1)).map(stem).join(' ')+' '));
   const person=matched.some(t=>t.startsWith('person:'));
   const uuidHit=queryUuids.length>0&&queryUuids.some(u=>m.content.toLowerCase().includes(u))?16:0;
   const lexical=[...query].reduce((n,word)=>n+(content.has(word)?(word==='work'?1:3):0)+(tagText.has(word)?1:0),0);
   const constrained=m.tags.some(t=>CONSTRAINT.test(t));
   const preference=m.tags.some(t=>/^(?:preference|diet):/.test(t));
   // Boost constraints ONLY when the person/entity is explicitly matched in the query (never bare `I/my/me`!).
   const constraints=person?(constrained?22:preference?8:0):0;
   const evidence=(person?8:matched.length?12:0)+lexical+constraints+uuidHit;
   const score=evidence>0?evidence+index/Math.max(1,active.length)*0.01:0;
   return {m,score};
  })
  .filter(({score})=>score>0)
  .sort((a,b)=>b.score-a.score)
  .map(({m})=>m);
}

export type VestigeRankedItem={id:string;session_id:string;score:number;matched:string[]};
export type VestigePremiseCoverage={
 status?:'COVERED'|'PARTIAL_PREMISE'|'ABSTAIN'|string;
 open_circuit?:boolean;
 total_groups?:number;
 union_groups?:number;
 grounded_covered?:number;
};
export type VestigeRankDetailed<T extends IndexedMemory>={
 records:T[];
 standingRuleIds:string[];
 matchedById:Map<string,string[]>;
 engine:string;
};

/** Run the full Vestige v7.1.0 deterministic Rust retrieval engine inside WASM
 * with strict 5-Gate PremiseCoverage, NQC dispersion, 1.15x Rank-1 margin, and zero corpus dump. */
export async function rankMemoriesDetailedWithVestige<T extends IndexedMemory>(
 memories:readonly T[],
 message:string,
 today?:string
):Promise<VestigeRankDetailed<T>>{
 const active=memories.filter(m=>!m.supersededBy&&!m.importInvalidated&&!m.tags.includes('companion-link'));
 const endings=active.filter(m=>m.tags.some(t=>t.startsWith('ends:')));
 const live=active.filter(m=>!ended(m,endings));
 if(!live.length||!message.trim()){
  return {records:[],standingRuleIds:[],matchedById:new Map(),engine:'vestige-core-v7.1.0-wasm'};
 }

 const qTerms=terms(message);
 const queryUuids=(message.match(UUID_RE)??[]).map(u=>u.toLowerCase());
 const heuristic=rankMemories(live,message);
 try{
  await getWasmCore();
 }catch{
  return {records:heuristic.slice(0,8),standingRuleIds:[],matchedById:new Map(),engine:'vestige-ts-fallback'};
 }
 if(live.length>24)await tryHydrateArenaFromOpfs();
 const nowMs=today&&/^\d{4}-\d{2}-\d{2}/.test(today)?Date.parse(today):Date.now();
 let arenaRankedHits:{id:string;score:number;matched_terms?:string[]}[]=[];
 if(syncArenaIfNeeded(live)){
  try{
   arenaRankedHits=JSON.parse(recall_arena(message,Number.isFinite(nowMs)?nowMs:Date.now(),Math.min(Math.max(16,live.length),180)));
  }catch{}
 }
 const byLiveId=new Map(live.map(m=>[m.id,m]));
 const pool=(()=>{
  if(live.length<=24)return live;
  const chosen=new Map<string,T>();
  for(const h of arenaRankedHits){
   if(h.score>=MIN_ARENA_SCORE_FLOOR){
    const m=byLiveId.get(h.id);
    if(m)chosen.set(m.id,m);
   }
  }
  for(const r of heuristic.slice(0,80))chosen.set(r.id,r);
  for(const r of live){
   if(r.tags.some(t=>CONSTRAINT.test(t))&&hasTopicalTokenOverlap(r,qTerms,queryUuids)){
    chosen.set(r.id,r);
   }
  }
  return chosen.size>0?[...chosen.values()]:live.slice(0,24);
 })();

 // Sort chronologically so Vestige's Allen-interval, recency, and RSB arcs see true temporal order.
 const chronological=[...pool].sort((a,b)=>(originalTime(a)??ingestionTime(a)??0)-(originalTime(b)??ingestionTime(b)??0));
 const lastByEntity=new Map<string,string[]>();
 const SESSION_WINDOW_MS=30*60*1000;
 type VestigeTurnInput={id:string;role:string;content:string;links:{kind:string;to:string;degree:number}[];stability:number};
 const sessions:{id:string;date:string;timestamp:number;turns:VestigeTurnInput[]}[]=[];

 for(const m of chronological){
  const links:{kind:string;to:string;degree:number}[]=[];
  const seenTargets=new Set<string>();
  for(const rawTag of m.tags){
   if(!LINK_TAG.test(rawTag))continue;
   const key=rawTag.toLowerCase();
   const prev=lastByEntity.get(key)??[];
   for(const targetId of prev.slice(-2)){
    if(targetId!==m.id&&!seenTargets.has(targetId)){
     seenTargets.add(targetId);
     links.push({kind:'backfill',to:targetId,degree:prev.length});
    }
   }
   prev.push(m.id);
   lastByEntity.set(key,prev);
  }
  const ms=originalTime(m)??ingestionTime(m);
  const ts=ms!==null?Math.floor(ms/1000):0;
  const turnInput:VestigeTurnInput={
   id:m.id,
   role:'user',
   content:m.content,
   links:links.slice(0,8),
   stability:typeof m.importance==='number'&&Number.isFinite(m.importance)&&m.importance>0?m.importance:1.0
  };
  const lastSession=sessions.at(-1);
  if(lastSession&&ts>0&&lastSession.timestamp>0&&Math.abs(ts-lastSession.timestamp)*1000<=SESSION_WINDOW_MS){
   lastSession.turns.push(turnInput);
  }else{
   sessions.push({
    id:m.id,
    date:formatVestigeDate(ms),
    timestamp:ts,
    turns:[turnInput]
   });
  }
 }

 const queryDate=today&&/^\d{4}-\d{2}-\d{2}/.test(today)
  ?formatVestigeDate(Date.parse(today))
  :formatVestigeDate(Date.now());
 const request={
  sessions,
  queries:[{text:message,date:queryDate}],
  top_k:Math.min(Math.max(1,chronological.length),32)
 };

 try{
  const raw=vestige_rank_memories(JSON.stringify(request));
  const parsed=JSON.parse(raw) as {
   engine:string;
   results:{
    intent?:{is_event_sequence?:boolean;multi_hop?:boolean;task_under_rules?:boolean};
    premise_coverage?:VestigePremiseCoverage;
    surfacing?:{silent?:boolean};
    turns:VestigeRankedItem[];
    sessions:VestigeRankedItem[];
    standing_rules?:VestigeRankedItem[];
   }[];
  };
  const engineName=parsed.engine||'vestige-core-v7.1.0-wasm';
  const first=parsed.results?.[0];
  if(!first)return {records:[],standingRuleIds:[],matchedById:new Map(),engine:engineName};

  // Gate 1 (Vestige v7.1.0 native PremiseCoverage + Surfacing Silence contract):
  if(
   first.premise_coverage?.status==='ABSTAIN'||
   first.premise_coverage?.open_circuit===true||
   first.surfacing?.silent===true
  ){
   return {records:[],standingRuleIds:[],matchedById:new Map(),engine:engineName};
  }

  const byId=new Map(live.map(m=>[m.id,m]));
  const ordered:T[]=[];
  const seen=new Set<string>();
  const matchedById=new Map<string,string[]>();
  const standingRuleIds:string[]=[];

  // 1. Stratified Standing Rules: ONLY admit rules returned in `first.standing_rules` (with topical
  //    or matched-condition proof) OR constraint standing rules matching explicit topical query tokens!
  const standingSet=new Set<string>();
  for(const item of first.standing_rules??[]){
   const m=byId.get(item.id);
   if(m&&((item.matched?.length??0)>0||hasTopicalTokenOverlap(m,qTerms,queryUuids))){
    standingSet.add(m.id);
    if(item.matched?.length)matchedById.set(m.id,item.matched);
   }
  }
  for(const m of live){
   if(
    isMultiSentenceStandingRule(m)&&
    m.tags.some(t=>CONSTRAINT.test(t))&&
    hasTopicalTokenOverlap(m,qTerms,queryUuids)
   ){
    standingSet.add(m.id);
   }
  }
  for(const id of standingSet){
   const m=byId.get(id);
   if(m){
    standingRuleIds.push(id);
    if(!seen.has(id)){seen.add(id);ordered.push(m);}
   }
  }

  // 2. Filter turns strictly to positive-score items; enforce minimum arena similarity floor before rescue!
  const sessionRankMap=new Map<string,number>();
  (first.sessions??[]).forEach(s=>{if(s.score>0)sessionRankMap.set(s.id,s.score);});
  const rawTurns=(first.turns??[]).filter(t=>t.score>0&&byId.has(t.id));
  for(const item of rawTurns){
   if(item.matched?.length&&!matchedById.has(item.id))matchedById.set(item.id,item.matched);
  }
  const maxTurnMatches=rawTurns.reduce((mx,t)=>Math.max(mx,t.matched?.length??0),0);
  const topTurnScore=rawTurns.reduce((mx,t)=>Math.max(mx,t.score),0);
  const maxLiteralOverlap=rawTurns.slice(0,4).reduce((mx,t)=>{
   const m=byId.get(t.id);
   if(!m)return mx;
   const mc=terms(m.content);
   let hit=0;
   for(const qw of qTerms)if(mc.has(qw))hit++;
   return Math.max(mx,hit);
  },0);

  if(arenaRankedHits.length>0&&!first.intent?.is_event_sequence){
   const topArenaScore=arenaRankedHits[0]?.score??0;
   // Require strict minimum arena similarity floor before sparse-lexical arena hits can rescue or outrank turns!
   if(topArenaScore>=MIN_ARENA_SCORE_FLOOR){
    const maxArenaScore=Math.max(1,topArenaScore);
    const sparseLexical=maxTurnMatches<=1||topTurnScore<=0||maxLiteralOverlap<=1;
    for(const ah of arenaRankedHits){
     if(ah.score<MIN_ARENA_SCORE_FLOOR)continue;
     const ratio=ah.score/maxArenaScore;
     if(ratio<MIN_ARENA_RATIO_FLOOR)continue;
     const candMem=byId.get(ah.id);
     if(!candMem)continue;
     const hasArenaAnchor=(ah.matched_terms?.length??0)>0||hasTopicalTokenOverlap(candMem,qTerms,queryUuids);
     if(!hasArenaAnchor)continue;

     if(ah.matched_terms?.length&&!matchedById.has(ah.id)){
      matchedById.set(ah.id,ah.matched_terms);
     }
     const existing=rawTurns.find(t=>t.id===ah.id);
     const boost=sparseLexical
      ?ratio*Math.max(0.85,topTurnScore*1.05)
      :ratio*Math.max(0.4,topTurnScore*0.40);
     if(existing){
      if(sparseLexical&&(existing.matched?.length??0)<=1){
       existing.score=Math.max(existing.score,boost);
      }else{
       existing.score+=boost*0.30;
      }
     }else if(sparseLexical){
      rawTurns.push({id:ah.id,session_id:ah.id,score:boost,matched:ah.matched_terms??[]});
     }
    }
   }
  }

  if(!first.intent?.is_event_sequence){
   rawTurns.sort((a,b)=>{
    if(queryUuids.length){
     const ma=byId.get(a.id)?.content.toLowerCase()??'';
     const mb=byId.get(b.id)?.content.toLowerCase()??'';
     const ha=queryUuids.some(u=>ma.includes(u))?1:0;
     const hb=queryUuids.some(u=>mb.includes(u))?1:0;
     if(hb!==ha)return hb-ha;
    }
    const diff=b.score-a.score;
    if(Math.abs(diff)>1e-4)return diff;
    return (sessionRankMap.get(b.session_id)??0)-(sessionRankMap.get(a.session_id)??0);
   });
  }

  // v6/v7 TS Precision Guard: require minimum lexical/NQC floor, exact topical anchor on Rank-1,
  // and `1.15x` Rank-1 margin (`t0 * 20 >= t1 * 23`) unless unique rare token (`star_bit`) or standing rule!
  if(rawTurns.length>0){
   const head=rawTurns[0];
   const headMem=byId.get(head.id);
   const hasHeadAnchor=Boolean(
    headMem&&((head.matched?.length??0)>0||hasTopicalTokenOverlap(headMem,qTerms,queryUuids))
   );
   const turnScores=rawTurns.map(t=>t.score);
   if(turnScores.length<4&&live.length>turnScores.length){
    const pad=Math.min(3,live.length-turnScores.length);
    for(let i=0;i<pad;i++)turnScores.push(1e-3);
   }
   const nqc=computeNormalizedQueryCommitment(turnScores);
   const rival=rawTurns.slice(1).find(t=>t.session_id!==head.session_id||sessions.length===1);
   const t0=head.score;
   const t1=rival?.score??0;

   // Check whether `headMem` holds a unique query token (`star_bit`) absent from `rival`:
   let uniqueStarAnchor=queryUuids.length>0&&Boolean(headMem&&queryUuids.some(u=>headMem.content.toLowerCase().includes(u)));
   if(!uniqueStarAnchor&&headMem&&qTerms.size>0){
    const headSet=terms(headMem.content+' '+headMem.tags.join(' '));
    const rivalMem=rival?byId.get(rival.id):undefined;
    const rivalSet=rivalMem?terms(rivalMem.content+' '+rivalMem.tags.join(' ')):new Set<string>();
    for(const qw of qTerms){
     if(headSet.has(qw)&&!rivalSet.has(qw)){
      let df=0;
      for(const lm of live){
       if(terms(lm.content+' '+lm.tags.join(' ')).has(qw)){df++;if(df>2)break;}
      }
      if(df===1){uniqueStarAnchor=true;break;}
     }
    }
   }

   const marginOk=
    t0>=MIN_TURN_SCORE_FLOOR&&
    (t1===0||
     t0*20>=t1*23||
     uniqueStarAnchor||
     standingRuleIds.length>0||
     Boolean(first.intent?.is_event_sequence)||
     Boolean(first.intent?.multi_hop));
   const nqcOk=nqc>MIN_TS_NQC_CV||uniqueStarAnchor||standingRuleIds.length>0||Boolean(first.intent?.is_event_sequence);

   if(!hasHeadAnchor||!marginOk||!nqcOk){
    rawTurns.length=0;
   }
  }

  if(rawTurns.length===0&&standingRuleIds.length===0){
   return {records:[],standingRuleIds:[],matchedById:new Map(),engine:engineName};
  }

  const rawTurnIds=new Set(rawTurns.map(item=>item.id));
  const sessionByTurnId=new Map<string,{id:string;turns:VestigeTurnInput[]}>();
  for(const sess of sessions)for(const t of sess.turns)sessionByTurnId.set(t.id,sess);

  for(const item of rawTurns){
   const m=byId.get(item.id);
   if(m&&!seen.has(m.id)){
    seen.add(m.id);ordered.push(m);
    // Keep co-occurring turns inside the same 30m conversation burst grouped ONLY when the sibling
    // turn also carries its own match signal (`matchedById` or `rawTurnIds`).
    const sess=sessionByTurnId.get(m.id);
    if(sess&&sess.turns.length>1){
     for(const sib of sess.turns){
      if(sib.id!==m.id&&!seen.has(sib.id)&&(matchedById.has(sib.id)||rawTurnIds.has(sib.id))){
       const sm=byId.get(sib.id);
       if(sm){seen.add(sm.id);ordered.push(sm);}
      }
     }
    }
   }
  }

  const groundedSessionIds=new Set(rawTurns.map(t=>t.session_id));
  for(const item of first.sessions??[]){
   if(item.score<=0||!(item.matched?.length)||!groundedSessionIds.has(item.id))continue;
   const sess=sessions.find(s=>s.id===item.session_id||s.id===item.id);
   if(sess){
    for(const t of sess.turns){
     const m=byId.get(t.id);
     if(m&&hasTopicalTokenOverlap(m,qTerms,queryUuids)){
      if(item.matched?.length&&!matchedById.has(m.id))matchedById.set(m.id,item.matched);
      if(!seen.has(m.id)){seen.add(m.id);ordered.push(m);}
     }
    }
   }
  }
  // ZERO trailing `for (const m of heuristic) ordered.push(m)` corpus dump!
  return {records:ordered,standingRuleIds,matchedById,engine:engineName};
 }catch{
  return {records:heuristic.slice(0,8),standingRuleIds:[],matchedById:new Map(),engine:'vestige-ts-fallback'};
 }
}

export async function rankMemoriesWithVestige<T extends IndexedMemory>(
 memories:readonly T[],
 message:string,
 today?:string
):Promise<T[]>{
 return (await rankMemoriesDetailedWithVestige(memories,message,today)).records;
}
