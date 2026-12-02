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
import {isNonMemoryChatter,isIdentityOrRecallQuery} from './memory-gate';
import {rankerStabilityFromFsrs7} from './fsrs7';

let arenaSyncedIds: string[] = [];
let opfsHydrationAttempted = false;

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
    timestamp: Math.floor((originalTime(m) ?? Date.now()) / 1000),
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
type IndexedMemory=OwnerMemory&{importance?:number;supersededBy?:string;importSource?:{createdAt?:string|null}};
// hardcode-scan: closed-class (English closed-class stopwords)
const STOP=new Set('a an and are as at be been before but by can could do does for from had has have how i in into is it its me my of on or our please should that the their them then there these they this to was we were what when where which who why will with would you your'.split(' '));
const stem=(word:string)=>word==='working'?'work':word.length>4&&word.endsWith('s')&&!word.endsWith('ss')?word.slice(0,-1):word;
const words=(text:string)=>text.normalize('NFKC').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
const terms=(text:string)=>new Set(words(text).map(stem).filter(word=>word.length>2&&!STOP.has(word)));
// hardcode-scan: protocol (Strata constraint and identity tag namespace prefixes)
const CONSTRAINT=/^(?:allergy|health|condition|medication|fear|avoid|boundary|dislike|preference):/;
// hardcode-scan: protocol (Strata fact-key tag namespace prefixes)
const FACT_KEY=/^(?:allergy|health|condition|medication|diet|preference|fear|avoid|boundary|override):/;
// hardcode-scan: protocol (Strata identity tag namespace prefixes)
const IDENTITY=/^(?:person|place|food|object|project):/;
// hardcode-scan: protocol (Strata causal-link tag namespace prefixes)
const LINK_TAG=/^(?:person|pet|place|object|project|allergy|fear|boundary|health|condition):/;
const STANDING_CLAUSE=/(?:^|[.!?\n;]\s*)(?:please\s+)?(?:always|never|don['’]t|do\s+not)\s+(?!mind\b|know\b|worry\b|remember\s+(?:i|we|my)\b)[\p{L}0-9]+\s+[\p{L}0-9]+/iu;
const UUID_RE=/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

function isMultiSentenceStandingRule(m:IndexedMemory):boolean{
 const text=m.content.trim();
 if(!text||text.endsWith('?'))return false;
 if(STANDING_CLAUSE.test(text))return true;
 return m.tags.some(t=>/^(?:allergy|avoid|boundary):/.test(t));
}
const canonical=(text:string)=>words(text).join('-');
function originalTime(memory:IndexedMemory){
 // An import explicitly marked "original time unknown" must stay unknown;
 // its arrival timestamp cannot establish which historical fact ended first.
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
function personHandles(memory:IndexedMemory){return new Set(memory.tags.filter(t=>/^(?:person|facts-of):/.test(t)).map(t=>canonical(t.slice(t.indexOf(':')+1))));}
function ended(fact:IndexedMemory,endings:IndexedMemory[]){
 const keys=fact.tags.filter(t=>FACT_KEY.test(t)).map(t=>canonical(t.slice(t.indexOf(':')+1).split('=')[0]));
 const at=originalTime(fact);if(!keys.length)return false;
 const people=personHandles(fact);
 return endings.some(end=>{
  const endTime=originalTime(end);
  if(endTime===null)return false;
  if(at!==null&&endTime<=at)return false;
  const declared=end.tags.filter(t=>t.startsWith('ends-of:')).map(t=>canonical(t.slice(8)));
  const shared=declared.length?declared.some(who=>people.has(who)):[...personHandles(end)].some(who=>people.has(who));
  if(!shared)return false;
  return end.tags.filter(t=>t.startsWith('ends:')).some(t=>{
   const key=canonical(t.slice(5));return !!key&&keys.some(f=>f===key||f.startsWith(key+'-')||key.startsWith(f+'-'));
  });
 });
}

/** Select actual records for the model; this never declares a recall or writes
 * a fact. Explicit, person-scoped endings retire older index entries only.
 * A new allergy by itself does not erase an older food preference. */
 export function rankMemories<T extends IndexedMemory>(memories:readonly T[],message:string):T[]{
 const active=memories.filter(m=>!m.supersededBy&&!m.importInvalidated&&!m.tags.includes('companion-link'));
 const endings=active.filter(m=>m.tags.some(t=>t.startsWith('ends:')));
 const query=terms(message),phrase=' '+words(message).map(stem).join(' ')+' ';
 return active.filter(m=>!ended(m,endings)).map((m,index)=>{
  const content=terms(m.content),tagText=terms(m.tags.join(' '));
  const matched=m.tags.filter(t=>IDENTITY.test(t)&&phrase.includes(' '+words(t.slice(t.indexOf(':')+1)).map(stem).join(' ')+' '));
  const person=matched.some(t=>t.startsWith('person:'));
  const lexical=[...query].reduce((n,word)=>n+(content.has(word)?(word==='work'?1:3):0)+(tagText.has(word)?1:0),0);
  const constrained=m.tags.some(t=>CONSTRAINT.test(t));
  const preference=m.tags.some(t=>/^(?:preference|diet):/.test(t));
  const constraints=person?(constrained?22:preference?8:0):0;
  // A name offers a record, but must not crowd out a stronger topical match
  // with eight unrelated facts about that same person.
  const score=(person?8:matched.length?12:0)+lexical+constraints;
  if(score<=0)return {m,score:0};
  return {m,score:score+index/Math.max(1,active.length)};
 }).filter(({score})=>score>0).sort((a,b)=>b.score-a.score).map(({m})=>m);
}

export type VestigeRankedItem={id:string;session_id:string;score:number;matched:string[]};
export type VestigeRankDetailed<T extends IndexedMemory>={
 records:T[];
 standingRuleIds:string[];
 matchedById:Map<string,string[]>;
 engine:string;
 silent?:boolean;
 premiseStatus?:string;
};

/** Run the full Vestige v6.2.3 12-stage Rust retrieval engine inside WASM
 * (BM25F, AT1-Q16, FSRS stability, RSB backfill, PPR, hypernyms, standing rules). */
export async function rankMemoriesDetailedWithVestige<T extends IndexedMemory>(
 memories:readonly T[],
 message:string,
 today?:string
):Promise<VestigeRankDetailed<T>>{
 const active=memories.filter(m=>!m.supersededBy&&!m.importInvalidated&&!m.tags.includes('companion-link'));
 const endings=active.filter(m=>m.tags.some(t=>t.startsWith('ends:')));
 const live=active.filter(m=>!ended(m,endings));
 if(!live.length||!message.trim()){
  return {records:live,standingRuleIds:[],matchedById:new Map(),engine:'vestige-core-v7.1.0-wasm'};
 }
 if(isNonMemoryChatter(message)&&!isIdentityOrRecallQuery(message)){
  return {
   records:[],
   standingRuleIds:[],
   matchedById:new Map(),
   engine:'vestige-core-v7.1.0-wasm',
   silent:true,
   premiseStatus:'ABSTAIN'
  };
 }

 const heuristic=rankMemories(live,message);
 try{
  await getWasmCore();
 }catch{
  return {records:heuristic,standingRuleIds:[],matchedById:new Map(),engine:'vestige-ts-fallback'};
 }
 if(live.length>24)await tryHydrateArenaFromOpfs();
 const parseTodayMs=(raw?:string):number=>{
  if(!raw?.trim())return Date.now();
  const stripped=raw.trim().replace(/\s+at\s+\d{1,2}:\d{2}\s*(?:AM|PM|am|pm)?$/,'');
  const p=Date.parse(stripped);
  return Number.isFinite(p)?p:Date.now();
 };
 const nowMs=parseTodayMs(today);
 let arenaRankedHits:{id:string;score:number;matched_terms?:string[]}[]=[];
 if(syncArenaIfNeeded(live)){
  try{
   arenaRankedHits=JSON.parse(recall_arena(message,Number.isFinite(nowMs)?nowMs:Date.now(),Math.min(Math.max(16,live.length),180)));
  }catch{}
 }
 const pool=(()=>{
  if(live.length<=24)return live;
  const chosen=new Map<string,T>();
  const byId=new Map(live.map(m=>[m.id,m]));
  for(const h of arenaRankedHits){const m=byId.get(h.id);if(m)chosen.set(m.id,m);}
  for(const r of heuristic.slice(0,80))chosen.set(r.id,r);
  for(const r of live)if(r.tags.some(t=>CONSTRAINT.test(t)))chosen.set(r.id,r);
  return [...chosen.values()];
 })();

 // Sort chronologically so Vestige's Allen-interval, recency, and RSB arcs see true temporal order.
 const chronological=[...pool].sort((a,b)=>(originalTime(a)??0)-(originalTime(b)??0));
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
  const ms=originalTime(m);
  const ts=ms!==null?Math.floor(ms/1000):0;
  const turnInput:VestigeTurnInput={
   id:m.id,
   role:'user',
   content:m.content,
   links:links.slice(0,8),
   stability:rankerStabilityFromFsrs7(m as IndexedMemory&{sLong?:number;importance?:number})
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

 const queryDate=formatVestigeDate(nowMs);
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
    intent?:{is_event_sequence?:boolean;multi_hop?:boolean;preference?:boolean};
    turns:VestigeRankedItem[];
    sessions:VestigeRankedItem[];
    standing_rules?:VestigeRankedItem[];
    premise_coverage?:{status:string;total_groups:number;max_episode_groups:number;union_groups:number};
    nqc_q16?:number;
    silent?:boolean;
   }[];
  };
  const first=parsed.results?.[0];
  if(!first)return {records:heuristic,standingRuleIds:[],matchedById:new Map(),engine:'vestige-ts-fallback',silent:heuristic.length===0,premiseStatus:heuristic.length===0?'ABSTAIN':'COVERED'};

  const byId=new Map(live.map(m=>[m.id,m]));
  const ordered:T[]=[];
  const seen=new Set<string>();
  const matchedById=new Map<string,string[]>();
  const standingRuleIds:string[]=[];
  const qTerms=terms(message);
  const arenaWithTerms=arenaRankedHits.filter(ah=>Boolean(ah.matched_terms&&ah.matched_terms.length>0));
  const arenaMatchedIds=new Set(arenaRankedHits.filter(ah=>Boolean(ah.matched_terms?.some(t=>t!=='fst:affect-rsb'))).map(ah=>ah.id));

  // 1. Standing rules from Vestige policy detector + condition/FST/preference-matched safety clauses
  const standingSet=new Set<string>();
  for(const item of first.standing_rules??[]){
   const m=byId.get(item.id);
   if(m){
    standingSet.add(m.id);
    if(item.matched?.length)matchedById.set(m.id,item.matched);
   }
  }
  // hardcode-scan: closed-class (English wh-interrogative copula openers for fact vs boundary disambiguation)
  const isFactWhQuery=/^what(?:'s|\s+is|\s+are|\s+was|\s+were)\b/i.test(message.trim());
  for(const m of live){
   if(isMultiSentenceStandingRule(m)&&m.tags.some(t=>CONSTRAINT.test(t))&&(m.tags.some(t=>/^(?:allergy|avoid|boundary):/.test(t))||!message.trim().endsWith('?'))){
    const mTerms=terms(m.content);
    for(const t of m.tags){
     if(/^(?:person|pet):/.test(t)){
      for(const nw of terms(t.slice(t.indexOf(':')+1)))mTerms.delete(nw);
     }
    }
    let overlap=!isFactWhQuery&&m.tags.some(t=>/^(?:allergy|diet|condition|medication):/.test(t))&&arenaMatchedIds.has(m.id);
    if(!overlap&&!isFactWhQuery){
     for(const qw of qTerms)if(mTerms.has(qw)){overlap=true;break;}
    }
    if(!overlap&&!isFactWhQuery){
     for(const tag of m.tags){
      if(!CONSTRAINT.test(tag))continue;
      for(const tw of terms(tag.slice(tag.indexOf(':')+1))){
       if(qTerms.has(tw)){overlap=true;break;}
      }
      if(overlap)break;
     }
    }
    if(!overlap&&!isFactWhQuery&&first.intent?.preference&&m.tags.some(t=>/^(?:allergy|diet|condition|medication):/.test(t))){
     overlap=true;
    }
    if(overlap)standingSet.add(m.id);
   }
  }
  for(const id of standingSet){
   const m=byId.get(id);
   if(m){
    standingRuleIds.push(id);
    if(!seen.has(id)){seen.add(id);ordered.push(m);}
   }
  }

  // 2. Exact UUID handles rank above approximate/prefix overlaps, then sort turns by score descending
  //    (unless event_sequence intentionally preserves chronological order).
  const queryUuids=(message.match(UUID_RE)??[]).map(u=>u.toLowerCase());
  const sessionRankMap=new Map<string,number>();
  (first.sessions??[]).forEach((s)=>sessionRankMap.set(s.id,s.score));
  const cov=first.premise_coverage;
  const rawTurnList=[...(first.turns??[])].filter(t=>t.score>0);
  const topRawScore=rawTurnList.reduce((mx,t)=>Math.max(mx,t.score),0);
  // hardcode-scan: protocol (Strata entity tag prefixes exempt from single-term small-corpus abstention)
  const ENTITY_MATCH_TAG=/^(?:person|pet|place|food|object|project):/;
  const hasEntityMatch=rawTurnList.some(t=>{
   const m=byId.get(t.id);
   if(!m||!(t.matched?.length))return false;
   return m.tags.some(tag=>{
    if(!ENTITY_MATCH_TAG.test(tag))return false;
    const labelWords=words(tag.slice(tag.indexOf(':')+1)).map(stem).filter(w=>w.length>=2);
    return labelWords.length>0&&labelWords.some(lw=>t.matched!.some(mt=>stem(mt.toLowerCase())===lw));
   });
  });
  const weakSingleAccident=Boolean(
   !hasEntityMatch&&cov&&cov.union_groups<=1&&topRawScore<3.5&&standingSet.size===0&&rawTurnList.every(t=>(t.matched?.length??0)<=1)
  );
  const rawTurns=((first.silent&&cov?.status==='ABSTAIN')||weakSingleAccident)
   ?[]
   :rawTurnList;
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
  const matchedPeopleInTurns=new Set<string>();
  for(const rt of rawTurns){
   const m=byId.get(rt.id);
   if(!m)continue;
   for(const t of m.tags)if(t.startsWith('person:'))matchedPeopleInTurns.add(t.toLowerCase());
  }
  const wasSilent=rawTurns.length===0&&standingSet.size===0;
  if(arenaWithTerms.length>0&&!first.intent?.is_event_sequence){
   const maxArenaScore=Math.max(1,arenaWithTerms[0]?.score??1);
   const sparseLexical=maxTurnMatches<=1||topTurnScore<=0||maxLiteralOverlap<=1;
   for(const ah of arenaWithTerms){
    const m=byId.get(ah.id);
    if(m&&matchedPeopleInTurns.size>0){
     const mPeople=m.tags.filter(t=>t.startsWith('person:')).map(t=>t.toLowerCase());
     if(mPeople.length>0&&!mPeople.some(p=>matchedPeopleInTurns.has(p)))continue;
    }
    const mTerms=ah.matched_terms??[];
    if(wasSilent){
     const hasAffectRsb=mTerms.includes('fst:affect-rsb');
     const strongConceptBridge=mTerms.length>=2&&ah.score>=8.5;
     if(!hasAffectRsb&&!strongConceptBridge)continue;
    }
    const isAffectRsb=mTerms.includes('fst:affect-rsb');
    const ratio=ah.score/maxArenaScore;
    if(ratio<0.35&&!isAffectRsb)continue;
    if(mTerms.length&&!matchedById.has(ah.id)){
     matchedById.set(ah.id,mTerms);
    }
    const existing=rawTurns.find(t=>t.id===ah.id);
    const boost=isAffectRsb
     ?Math.max(1.25,topTurnScore*1.15)
     :sparseLexical
     ?ratio*Math.max(1.25,topTurnScore*1.15)
     :ratio*Math.max(0.5,topTurnScore*0.45);
    if(existing){
     if(sparseLexical||(existing.matched?.length??0)<=1){
      existing.score=Math.max(existing.score,boost);
     }else{
      existing.score+=boost*0.35;
     }
    }else{
     rawTurns.push({id:ah.id,session_id:ah.id,score:boost,matched:ah.matched_terms??[]});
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

  const rawTurnIds=new Set(rawTurns.map(item=>item.id));
  const sessionByTurnId=new Map<string,{id:string;turns:VestigeTurnInput[]}>();
  for(const sess of sessions)for(const t of sess.turns)sessionByTurnId.set(t.id,sess);

  for(const item of rawTurns){
   const m=byId.get(item.id);
   if(m&&!seen.has(m.id)){
    seen.add(m.id);ordered.push(m);
    // Keep co-occurring turns inside the same 30m conversation burst (e.g. pronoun carry-forward)
    // grouped with their matched session head whenever the sibling turn also carries a match signal.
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
  for(const item of first.sessions??[]){
   if(item.score<=0)continue;
   const sess=sessions.find(s=>s.id===item.session_id||s.id===item.id);
   if(sess){
    for(const t of sess.turns){
     const m=byId.get(t.id);
     if(m&&(matchedById.has(m.id)||rawTurnIds.has(m.id))){
      if(item.matched?.length&&!matchedById.has(m.id))matchedById.set(m.id,item.matched);
      if(!seen.has(m.id)){seen.add(m.id);ordered.push(m);}
     }
    }
   }
  }
  const isSilent=ordered.length===0;
  return {
   records:ordered,
   standingRuleIds,
   matchedById,
   engine:parsed.engine||'vestige-core-v7.1.0-wasm',
   silent:isSilent,
   premiseStatus:ordered.length===0?'ABSTAIN':(first.premise_coverage?.status??'COVERED')
  };
 }catch{
  return {records:heuristic,standingRuleIds:[],matchedById:new Map(),engine:'vestige-ts-fallback',silent:heuristic.length===0,premiseStatus:heuristic.length===0?'ABSTAIN':'COVERED'};
 }
}

export async function rankMemoriesWithVestige<T extends IndexedMemory>(
 memories:readonly T[],
 message:string,
 today?:string
):Promise<T[]>{
 return (await rankMemoriesDetailedWithVestige(memories,message,today)).records;
}
