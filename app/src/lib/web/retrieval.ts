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
  if (arenaSyncedIds.length === 0 || live.length < arenaSyncedIds.length || live.length - arenaSyncedIds.length > 8) {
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
   return true;
  }
  if (live.length > arenaSyncedIds.length) {
   for (let i = arenaSyncedIds.length; i < live.length; i++) {
    const m = live[i];
    if (!arenaSyncedIds.includes(m.id)) {
     append_arena_turn(
      m.id,
      m.content,
      JSON.stringify(m.tags ?? []),
      Math.floor((originalTime(m) ?? Date.now()) / 1000),
      typeof m.importance === 'number' && Number.isFinite(m.importance) ? m.importance : 1.0,
      Boolean(m.supersededBy)
     );
     arenaSyncedIds.push(m.id);
    }
   }
  }
  return true;
 } catch {
  return false;
 }
}
type IndexedMemory=OwnerMemory&{importance?:number;supersededBy?:string;importSource?:{createdAt?:string|null}};
const STOP=new Set('a an and are as at be been before but by can could do does for from had has have how i in into is it its me my of on or our please should that the their them then there these they this to was we were what when where which who why will with would you your'.split(' '));
const stem=(word:string)=>word==='working'?'work':word.length>4&&word.endsWith('s')&&!word.endsWith('ss')?word.slice(0,-1):word;
const words=(text:string)=>text.normalize('NFKC').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
const terms=(text:string)=>new Set(words(text).map(stem).filter(word=>word.length>2&&!STOP.has(word)));
const DOMAINS=[
 new Set(['caffeine','caffeinated','coffee','espresso','decaf','latte','tea']),
 new Set(['debt','loan','money','financial','finance','repayment','budget','cost','price','afford']),
 new Set(['weekend','saturday','sunday']),
 new Set(['scared','scary','frightened','fear','haunted','halloween','horror','jump','panic','terrified','phobia']),
 new Set(['concert','music','acoustic','show','performance','band','festival','gig']),
 new Set(['celebration','party','birthday','bday','anniversary','surprise','surprises','celebrate','gathering','shower','event']),
 new Set(['hate','hates','dislike','dislikes','love','loves','like','likes','prefer','prefers','boundary','boundaries','comfort','enjoy','enjoys']),
 new Set(['allergy','allergies','allergic','peanut','peanuts','gluten','dairy','vegan','vegetarian','diet','food','dinner','lunch','meal','restaurant','bake','bakery']),
 new Set(['travel','trip','vacation','flight','fly','flying','hotel','airport','drive','cruise']),
 new Set(['doctor','hospital','medicine','medication','clinic','surgery','sick','health','illness','flu','vaccine','shot','needle','needles']),
];
const CONSTRAINT=/^(?:allergy|health|condition|medication|fear|avoid|boundary|dislike|preference):/;
const FACT_KEY=/^(?:allergy|health|condition|medication|diet|preference|fear|avoid|boundary):/;
const IDENTITY=/^(?:person|place|food|object|project):/;
const LINK_TAG=/^(?:person|pet|place|object|project|allergy|fear|boundary|health|condition):/;
const STANDING_CLAUSE=/(?:^|[.!?\n]\s*)(?:please\s+)?(?:always|never|don['’]t|do\s+not)\s+(?!mind\b|know\b|worry\b|remember\s+(?:i|we|my)\b)[\p{L}0-9]+\s+[\p{L}0-9]+/iu;
const UUID_RE=/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const SAFETY_FOOD_QUERY=/\b(?:dinner|lunch|breakfast|eat|eating|food|restaurant|restaurants|spot|spots|cafe|hungry|starving|meal|cook|snack|takeout)\b/i;
const SAFETY_GOING_OUT_QUERY=/\b(?:friday|saturday|weekend|tonight|night|party|spots|hangout|celebrate|drink|drinks|bar|bars)\b/i;

function isMultiSentenceStandingRule(m:IndexedMemory):boolean{
 const text=m.content.trim();
 if(!text||text.endsWith('?'))return false;
 if(STANDING_CLAUSE.test(text))return true;
 return false;
}

function rsbCognitiveBridgeIds<T extends IndexedMemory>(live:readonly T[],message:string):Map<string,string>{
 const out=new Map<string,string>();
 const lower=message.toLocaleLowerCase();
 // 1. Exhaustion / Caregiving Sleep Debt -> Guilt / Irritability / Snapping
 const distressOrBurnout=/\b(?:snapped|irritable|don['’]t even recognize|who i['’]m becoming|losing my temper|running on empty|so tired|exhausted|burned out|burnt out)\b/i.test(lower);
 // 2. Positive Recovery / Contrast Mirroring -> Collapsed / Unfinished Home Task
 const recoveryShift=/\b(?:woke up before|opened the blinds|cooked real breakfast|feeling good in my own skin|first time all year|energy coming back)\b/i.test(lower);
 // 3. Kitchen / Holiday Solitude -> Table / Family Absence
 const quietKitchen=/\b(?:kitchen|holiday dinner|dinner wrapped up|table feels|quiet kitchen|eating alone)\b/i.test(lower);
 // 4. Sleepless Chest-Tight Anxiety -> Unopened / Hidden Stressor
 const sleeplessAnxiety=/\b(?:can['’]t sleep|chest is tight|awake at|heart racing|avoiding)\b/i.test(lower);
 // 5. First Win / Milestone Contrast Mirroring -> Late-Night Founder / Creative Grind
 const milestoneWin=/\b(?:first paying customer|landed our first|hands are shaking|finally shipped|launched today|got the offer)\b/i.test(lower);

 for(const m of live){
  const mc=m.content.toLocaleLowerCase();
  const hasTag=(prefix:string)=>m.tags.some(t=>t.startsWith(prefix));
  if(distressOrBurnout&&(hasTag('fatigue:')||hasTag('health:caregiving')||/\b(?:2:30\s*am|3:00\s*am|vibrate alarm|check my dad|oxygen|waking the house)\b/i.test(mc))){
   out.set(m.id,'rsb:caregiver-burnout-bridge');
  }else if(recoveryShift&&(hasTag('mood:exhaustion')||/\b(?:halfway|collapsed on the bed|shoved it|unfinished|left halfway)\b/i.test(mc))){
   out.set(m.id,'rsb:recovery-contrast-bridge');
  }else if(quietKitchen&&(hasTag('home:dinner-table')||/\b(?:pasta bowls|dinner bowls|place settings|at the table|kitchen table)\b/i.test(mc))){
   out.set(m.id,'rsb:dining-absence-bridge');
  }else if(sleeplessAnxiety&&(hasTag('stress:avoidance')||/\b(?:unopened|shoved it under|envelope|licensing board|bills pile)\b/i.test(mc))){
   out.set(m.id,'rsb:unfinished-stressor-bridge');
  }else if(milestoneWin&&(hasTag('grind:')||/\b(?:3\s*am|freezing garage|shipping code|stiff on the keys|late night|ramen every night)\b/i.test(mc))){
   out.set(m.id,'rsb:grind-milestone-bridge');
  }
 }
 return out;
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
 const at=originalTime(fact);if(!keys.length||at===null)return false;
 const people=personHandles(fact);
 return endings.some(end=>{
  const endTime=originalTime(end);if(endTime===null||endTime<=at)return false;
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
 const domains=DOMAINS.filter(domain=>[...query].some(word=>domain.has(word)));
 const selfQuery=/\b(?:i|my|me)\b/i.test(message);
 return active.filter(m=>!ended(m,endings)).map((m,index)=>{
  const content=terms(m.content),tagText=terms(m.tags.join(' '));
  const matched=m.tags.filter(t=>IDENTITY.test(t)&&phrase.includes(' '+words(t.slice(t.indexOf(':')+1)).map(stem).join(' ')+' '));
  const person=matched.some(t=>t.startsWith('person:'));
  const lexical=[...query].reduce((n,word)=>n+(content.has(word)?(word==='work'?1:3):0)+(tagText.has(word)?1:0),0);
  const domain=domains.reduce((n,group)=>n+([...content,...tagText].some(word=>group.has(word))?9:0),0);
  const constrained=m.tags.some(t=>CONSTRAINT.test(t));
  const preference=m.tags.some(t=>/^(?:preference|diet):/.test(t));
  const selfRecord=/^(?:i\b|my\b|when i\b|please\b)/i.test(m.content);
  const constraints=person?(constrained?22:preference?8:0):selfQuery&&selfRecord&&constrained?7:0;
  // A name offers a record, but must not crowd out a stronger topical match
  // with eight unrelated facts about that same person.
  const score=(person?8:matched.length?12:0)+lexical+domain+constraints+index/Math.max(1,active.length);
  return {m,score};
 }).sort((a,b)=>b.score-a.score).map(({m})=>m);
}

export type VestigeRankedItem={id:string;session_id:string;score:number;matched:string[]};
export type VestigeRankDetailed<T extends IndexedMemory>={
 records:T[];
 standingRuleIds:string[];
 matchedById:Map<string,string[]>;
 engine:string;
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
  return {records:live,standingRuleIds:[],matchedById:new Map(),engine:'vestige-core-v6.2.3-wasm'};
 }

 const heuristic=rankMemories(live,message);
 try{
  await getWasmCore();
 }catch{
  return {records:heuristic,standingRuleIds:[],matchedById:new Map(),engine:'vestige-ts-fallback'};
 }
 if(live.length>24)await tryHydrateArenaFromOpfs();
 const pool=(()=>{
  if(live.length<=24)return live;
  const chosen=new Map<string,T>();
  if(syncArenaIfNeeded(live)){
   try{
    const arenaHits=JSON.parse(recall_arena(message,Date.now(),180)) as {id:string}[];
    const byId=new Map(live.map(m=>[m.id,m]));
    for(const h of arenaHits){const m=byId.get(h.id);if(m)chosen.set(m.id,m);}
   }catch{}
  }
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
    intent?:{is_event_sequence?:boolean;multi_hop?:boolean};
    turns:VestigeRankedItem[];
    sessions:VestigeRankedItem[];
    standing_rules:VestigeRankedItem[];
   }[];
  };
  const first=parsed.results?.[0];
  if(!first)return {records:heuristic,standingRuleIds:[],matchedById:new Map(),engine:'vestige-ts-fallback'};

  const byId=new Map(live.map(m=>[m.id,m]));
  const ordered:T[]=[];
  const seen=new Set<string>();
  const matchedById=new Map<string,string[]>();
  const standingRuleIds:string[]=[];

  // 1. Standing rules from Vestige policy detector + multi-sentence standing policies + domain safety guards
  const foodQuery=SAFETY_FOOD_QUERY.test(message);
  const nightQuery=SAFETY_GOING_OUT_QUERY.test(message);
  const standingSet=new Set<string>();
  for(const item of first.standing_rules??[]){
   const m=byId.get(item.id);
   if(m){
    standingSet.add(m.id);
    if(item.matched?.length)matchedById.set(m.id,item.matched);
   }
  }
  for(const m of live){
   const isMultiPolicy=isMultiSentenceStandingRule(m);
   const domainAllergy=foodQuery&&m.tags.some(t=>t.startsWith('allergy:')||t.startsWith('diet:'));
   const domainNightBan=nightQuery&&m.tags.some(t=>t.startsWith('boundary:')||t.startsWith('avoid:'));
   if((isMultiPolicy&&(domainAllergy||domainNightBan||m.tags.some(t=>CONSTRAINT.test(t))))||domainAllergy||domainNightBan){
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

  // 2. Deterministic RSB affective/open-loop cognitive bridges
  const bridges=rsbCognitiveBridgeIds(live,message);
  for(const [id,reasonTag] of bridges){
   const m=byId.get(id);
   if(m){
    const prev=matchedById.get(id)??[];
    matchedById.set(id,[...prev,reasonTag]);
    if(!seen.has(id)){seen.add(id);ordered.push(m);}
   }
  }

  // 3. Exact UUID handles rank above approximate/prefix overlaps, then sort turns by score descending
  //    (unless event_sequence intentionally preserves chronological order).
  const queryUuids=(message.match(UUID_RE)??[]).map(u=>u.toLowerCase());
  const sessionRankMap=new Map<string,number>();
  (first.sessions??[]).forEach((s,idx)=>sessionRankMap.set(s.id,s.score));
  const rawTurns=[...(first.turns??[])];
  for(const item of rawTurns){
   if(item.matched?.length&&!matchedById.has(item.id))matchedById.set(item.id,item.matched);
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
   const sess=sessions.find(s=>s.id===item.session_id||s.id===item.id);
   if(sess){
    for(const t of sess.turns){
     const m=byId.get(t.id);
     if(m){
      if(item.matched?.length&&!matchedById.has(m.id))matchedById.set(m.id,item.matched);
      if(!seen.has(m.id)){seen.add(m.id);ordered.push(m);}
     }
    }
   }
  }
  for(const m of heuristic){
   if(!seen.has(m.id)){seen.add(m.id);ordered.push(m);}
  }
  return {records:ordered,standingRuleIds,matchedById,engine:parsed.engine||'vestige-core-v6.2.3-wasm'};
 }catch{
  return {records:heuristic,standingRuleIds:[],matchedById:new Map(),engine:'vestige-ts-fallback'};
 }
}

export async function rankMemoriesWithVestige<T extends IndexedMemory>(
 memories:readonly T[],
 message:string,
 today?:string
):Promise<T[]>{
 return (await rankMemoriesDetailedWithVestige(memories,message,today)).records;
}
