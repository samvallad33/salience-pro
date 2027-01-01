<script lang="ts">
 // Your universe, under the same sky as Talk. Three views, each with one job:
 //  Overview  one memory that came back, why, and what to do about it
 //  Explore   every memory, searchable, by person, place or the AI that saved it
 //  Activity  what Backfill changed, grouped by person and day, every receipt one click away
 // plus Connections (the person's other AIs). Read live from the person's own Vestige; the only
 // writes are the ones the person asks for: correcting a memory and undoing a Backfill change.
 import {onMount,tick} from 'svelte';
 import {owner,type OwnerStatus,type OwnerMemory,type BackfillPreview,type AgentLink} from './lib/desktop/runtime';
 import {changes,identities,score,type Change} from './lib/rsb';
 import {on,emit,cache,supersede,activeMemories,askAbout,mind,memories as known,ago,takeSection,universeMemo} from './lib/mind/bus';
 import {kindColor} from './lib/mind/palette';
 import {persona} from './lib/persona.svelte';
 import {motion} from './lib/motion.svelte';
 import {memoryVoice} from './lib/voice';
 import Universe from './Universe.svelte';
 import {topics,moment,machine} from './lib/universe';
 const scoreUnit=__WEB__?'importance':'days of stability';
 const shortScoreUnit=__WEB__?'importance':'days';

 let {focusReceipt,focusMemory}:{focusReceipt?:string;focusMemory?:string}=$props();

 type View='overview'|'explore'|'activity'|'connections';
 let view=$state<View>((['overview','explore','activity'].includes(universeMemo.view)?universeMemo.view:'overview') as View);
 let status=$state<OwnerStatus|null>(null);
 let rows=$state<Record<string,unknown>[]>([]);
 let came=$state<Change[]>([]);
 let receiptError=$state('');
 let recent=$state<OwnerMemory[]>([]);
 let memories=$state<Record<string,OwnerMemory>>({});
 $effect(()=>{if(focusReceipt){view='overview';const c=came.find(x=>x.receiptId===focusReceipt);if(c){entity=c.entity||entity;replay=c.triggerId;picked=c.memoryId;}}});
 // The raise that arrived while this page was open: it is born here instead of flying in.
 let born=$state<string|null>(null);
 // Shared selection of the one scene: who is in focus (entity, below), the open memory, the replayed update.
 let picked=$state<string|null>(universeMemo.picked);
 let replay=$state<string|null>(null);
 let bornTrigger=$state<string|null>(null);
 // What the person talks about most, counted across their whole store by the owner.
 let counts=$state<{tag:string;count:number}[]>([]);
 // Where Explore's and Activity's floating list ends (its CSS: left 36px, min(440px,38vw) wide, 14px
 // gutter), plus room for an island's name: islands nearer the left step aside while it is open.
 // In a narrow window the list spans the whole width.
 let winW=$state(typeof innerWidth==='number'?innerWidth:1200);
 const driftEdge=$derived(winW<=900?winW:36+Math.min(440,winW*0.38)+14+48);
 // Connections is a page under the sky band: the heart rises to the band so no words sit on it.
 $effect(()=>{if(view==='connections')mind.engine?.setRoom('overview');});

 const keyOf=(c:Change)=>c.receiptId??`${c.memoryId}:${c.triggerId}`;
 const name=(tag:string)=>tag.includes(':')?tag.slice(tag.indexOf(':')+1):tag;
 const clip=(s:string|undefined,n=140)=>!s?'':s.length>n?s.slice(0,n-1)+'…':s;
 /** When a memory happened: exact local date + clock time alongside relative age. */
 const stampMs=(ms:number)=>new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(ms));
 const agoOf=(m:OwnerMemory)=>{const at=moment(m);if(at===null)return 'date unknown';const iso=new Date(at).toISOString();return `${stampMs(at)} (${ago(iso)})`;};
 const who=(m:OwnerMemory)=>m.tags.includes('companion')?'Talk':m.source||'another AI';

 // ---------- reading the person's own store ----------
 async function remember(ids:string[]){
  const missing=[...new Set(ids)].filter(id=>!memories[id]);
  const found=await Promise.all(missing.map(id=>owner.memory(id).catch(()=>null)));
  const next={...memories};for(const m of found)if(m)next[m.id]=m;memories=next;
  cache(found.filter((m):m is OwnerMemory=>!!m));
 }
 async function load(){
  status=await owner.status().catch(e=>({connected:false,error:{code:'offline',message:String(e.message??e)}} as OwnerStatus));
  if(!status.connected)return false;
  // Store-wide counts, asked again on every refresh until the owner answers them.
  if(!counts.length)counts=topics(await owner.topics().catch(()=>null));
  const [r,list]=await Promise.allSettled([owner.receipts(),owner.recent()]);
  if(r.status==='fulfilled'){rows=r.value.receipts;came=changes(rows);receiptError='';}else receiptError=r.reason?.message??'Backfill receipts could not be read';
  if(list.status==='fulfilled'){recent=list.value.memories.filter(m=>!machine(m));const next={...memories};for(const m of recent)next[m.id]=m;memories=next;cache(recent);}
  await remember(came.flatMap(c=>[c.memoryId,c.triggerId]));
  return true;
 }

 // ---------- what came back ----------
 // Undo rows are the undo itself, not something that came back; a raise they undid stays listed as undone.
 const undoRows=$derived(new Set(rows.filter(r=>typeof r.undo_of==='string').map(r=>String(r.receipt_id))));
 // A link is Stara's own record of a pick: the trigger of that raise, holding why. Raises of links,
 // and Backfill's same-name raises on a Talk save that Talk undid at once, are bookkeeping, not moments.
 const isLink=(id:string)=>!!memories[id]?.tags.includes('companion-link');
 const autoUndone=(c:Change)=>c.direction==='undo'&&!!memories[c.triggerId]?.tags.includes('companion');
 const backfill=$derived(came.filter(c=>(!c.receiptId||!undoRows.has(c.receiptId))&&!isLink(c.memoryId)&&!autoUndone(c)));
 const live=$derived(backfill.filter(c=>c.direction==='raise'));
 const resurfaced=$derived(new Set(live.map(c=>c.memoryId)));
 const startOfToday=()=>{const d=new Date();d.setHours(0,0,0,0);return d.getTime();};
 const cameToday=$derived(new Set(live.filter(c=>(c.at??0)>=startOfToday()).map(c=>c.memoryId)).size);
 // Many raises from one person on one day are one story: show it once, keep every receipt inside.
 type Group={key:string;entity:string;day:string;items:Change[];memoriesCount:number;reason:string};
 const groups=$derived.by(()=>{
  const by=new Map<string,Group>();
  for(const c of backfill){
   const day=c.at===null?'Earlier':new Date(c.at).toLocaleString(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
   // One update is one trigger and every receipt it produced, never a shared name or day.
   const key=c.triggerId;
   const link=memories[c.triggerId];
   const reason=link?.tags.includes('companion-link')?link.content:c.reason;
   const g=by.get(key)??{key,entity:c.entity,day,items:[],memoriesCount:0,reason};
   g.items.push(c);by.set(key,g);
  }
  for(const g of by.values())g.memoriesCount=new Set(g.items.map(c=>c.memoryId)).size;
  return [...by.values()];
 });
 const headline=(g:Group)=>{
  if(isLink(g.key))return 'Stara brought a memory back for what you said';
  const n=name(g.entity);
  if(g.entity.startsWith('person:'))return g.memoriesCount>1?`${n}’s memories were reconsidered`:`A memory about ${n} came back`;
  return g.memoriesCount>1?`Memories about ${n} were reconsidered`:`A memory about ${n} came back`;
 };
 let openGroup=$state<string|null>(null);
 let openWhy=$state<string|null>(null);

 // ---------- the person's controls ----------
 let editing=$state<{id:string;text:string}|null>(null);
 let confirmUndo=$state<string|null>(null);
 let working=$state(false);
 let note=$state<{text:string;bad?:boolean}|null>(null);
 async function saveCorrection(){
  if(!editing)return;
  working=true;note=null;
  try{
   const was=editing.id;
   const done=await owner.correct(editing.id,editing.text);
   supersede(was,done.nodeId);
   mind.engine?.triggerSupersedesShatter(1.0);
   editing=null;
   if(picked===was)picked=done.nodeId;
   note={text:'Saved as a new version. The earlier wording stays in your history.'};
   await load();await remember([done.nodeId]);
  }catch(e){note={text:e instanceof Error?e.message:String(e),bad:true};}
  finally{working=false;}
 }
 async function undo(c:Change){
  if(!c.receiptId)return;
  working=true;note=null;
  try{
   await owner.undo(c.receiptId);
   emit('undone',c.receiptId);
   confirmUndo=null;
   note={text:`Undone. This memory is back to ${score(c.before)} ${scoreUnit}, and the undo has its own receipt.`};
   await load();
  }catch(e){note={text:e instanceof Error?e.message:String(e),bad:true};}
  finally{working=false;}
 }

 function talkMemory(m:OwnerMemory){emit('compose',askAbout(m));emit('goto',{tab:'talk'});}

 // ---------- Explore ----------
 let query=$state('');
 let entity=$state<string|null>(universeMemo.entity);
 $effect(()=>{universeMemo.view=view;universeMemo.entity=entity;universeMemo.picked=picked;});
 let source=$state<string|null>(null);
 let shown=$state(30);
 const all=$derived(activeMemories().sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
 const tally=(prefix:string)=>{
  const by=new Map<string,number>();
  for(const m of all)for(const t of m.tags)if(t.startsWith(prefix))by.set(t,(by.get(t)??0)+1);
  return [...by].sort((a,b)=>b[1]-a[1]);
 };
 const people=$derived(tally('person:'));
 const places=$derived(tally('place:'));
 const sources=$derived([...new Set(all.map(who))]);
 const found=$derived.by(()=>{
  const q=query.trim().toLowerCase();
  return all.filter(m=>(!entity||m.tags.includes(entity))&&(!source||who(m)===source)
   &&(!q||m.content.toLowerCase().includes(q)||m.tags.some(t=>name(t).toLowerCase().includes(q))||who(m).toLowerCase().includes(q)));
 });
 function pick(tag:string){entity=entity===tag?null:tag;shown=30;view='explore';const ids=all.filter(m=>m.tags.includes(tag)).map(m=>m.id);if(entity)mind.engine?.flare(ids);}
 function search(){if(query.trim()&&view!=='explore')view='explore';shown=30;}

 // ---------- Try Backfill: a dry run, nothing is written ----------
 let tryOpen=$state(false);
 let selected=$state<OwnerMemory|null>(null);
 let preview=$state<BackfillPreview|null>(null);
 let previewError=$state('');
 let previewing=$state(false);
 let result:HTMLElement|undefined=$state();
 const previewChanges=$derived(preview?changes(preview.changes as unknown as Record<string,unknown>[]):[]);
 async function tryBackfill(m:OwnerMemory){
  if(__WEB__){
   const ids=identities(m.tags);
   if(ids.length){view='overview';entity=ids.find(t=>t.startsWith('person:'))??ids[0];picked=m.id;replay=null;}
   else{view='explore';entity=null;query=m.content.slice(0,48);picked=m.id;}
   return;
  }
  view='activity';tryOpen=true;
  selected=m;preview=null;previewError='';previewing=true;
  await tick();result?.scrollIntoView({behavior:'smooth',block:'start'});
  try{preview=await owner.preview(m.id);await remember(preview.changes.map(c=>c.memory_id));}
  catch(e){previewError=e instanceof Error?e.message:String(e);}
  finally{previewing=false;}
 }

 // ---------- Connections ----------
 let agents=$state<AgentLink[]>([]);
 let agentsError=$state('');
 let asking=$state<string|null>(null);
 let connecting=$state(false);
 let copied=$state<string|null>(null);
 const connected=$derived(agents.filter(a=>a.connected).length);
 async function loadAgents(){
  try{agents=await owner.agents();agentsError='';}
  catch(e){agentsError=e instanceof Error?e.message:String(e);}
 }
 async function connect(a:AgentLink){
  connecting=true;
  try{await owner.connectAgent(a.id);asking=null;mind.engine?.wake();await loadAgents();}
  catch(e){agentsError=e instanceof Error?e.message:String(e);}
  finally{connecting=false;}
 }
 async function copy(a:AgentLink){
  try{await navigator.clipboard.writeText(a.how);copied=a.id;setTimeout(()=>{if(copied===a.id)copied=null;},2000);}
  catch{agentsError='Copying was blocked here: select the line and copy it by hand.';}
 }

 // Every memory is joined to its light: hover sends a shooting star from the sky down to it.
 let link:number|null=null;
 function glow(id:string|undefined,el:Element|null,tone:'violet'|'gold'='violet'){
  const e=mind.engine;
  if(!e||!id||!el)return;
  unglow();
  const r=el.getBoundingClientRect();
  e.focus(id);link=e.linkTo(id,[r.left+26,r.top+6],tone);
 }
 function unglow(){if(link!==null)mind.engine?.unthread(link);link=null;mind.engine?.focus(null);}

 /** Numbers count up as they arrive. */
 const still=$derived(motion.reduced);
 function countUp(node:HTMLElement,n:number){
  const run=(to:number)=>{
   if(still){node.textContent=to.toLocaleString();node.dataset.v=String(to);return;}
   const from=Number(node.dataset.v??0),t0=performance.now();
   const step=(now:number)=>{const k=Math.min(1,(now-t0)/900);node.textContent=Math.round(from+(to-from)*(1-(1-k)**3)).toLocaleString();if(k<1)requestAnimationFrame(step);else node.dataset.v=String(to);};
   requestAnimationFrame(step);
  };
  run(n);
  return {update:run};
 }

 // The menu (and other rooms) ask for a place on this page.
 function goTo(section:string){
  entity=null;replay=null;
  if(section==='who')view='explore';
  else if(section==='ais')emit('goto',{tab:'connections'});
  else if(section==='try'){view=__WEB__?'explore':'activity';tryOpen=!__WEB__;}
  else view='activity';
  void tick().then(()=>window.scrollTo({top:0,behavior:still?'auto':'smooth'}));
 }

 onMount(()=>{
  let alive=true,timer:ReturnType<typeof setTimeout>;
  const poll=async()=>{if(!alive)return;const ok=await load();if(alive)timer=setTimeout(poll,ok?15000:2000);};
  void poll().then(async()=>{
   if(!focusMemory)return;
   const m=memories[focusMemory]??await owner.memory(focusMemory).catch(()=>null);
   if(m)void tryBackfill(m);
  });
  if(!__WEB__)void loadAgents();
  const off=on('arrival',m=>{born=m.receiptId??`${m.memoryId}:${m.triggerId}`;bornTrigger=m.triggerId;entity=m.entity||entity;replay=m.triggerId;picked=m.memoryId;view='overview';void load();window.scrollTo({top:0,behavior:'smooth'});});
  const pending=takeSection();
  if(pending)goTo(pending);
  const offSection=on('section',goTo);
  return()=>{alive=false;clearTimeout(timer);off();offSection();unglow();};
 });
</script>

<svelte:head><title>Stara · Your universe</title></svelte:head>
<svelte:window bind:innerWidth={winW}/>

{#snippet why(c:Change)}
 {@const old=memories[c.memoryId]}
 {@const because=memories[c.triggerId]}
 <div class="why" role="region" aria-label="Why this came back">
  <div class="beforeafter">
   <div class="side">
    <p class="cap">An earlier moment{old?` · ${agoOf(old)}`:''}</p>
    {#if editing?.id===c.memoryId}
     <label class="sr" for="fix-{c.memoryId}">Corrected memory</label>
     <textarea id="fix-{c.memoryId}" bind:value={editing.text} rows="3"></textarea>
     <div class="pair">
      <button class="go yes" disabled={working||!editing.text.trim()} onclick={()=>void saveCorrection()}>{working?'Saving…':'Save correction'}</button>
      <button class="go" onclick={()=>editing=null}>Cancel</button>
     </div>
     <p class="hint">Saves a new version with the same people and places. The earlier wording stays in your history.</p>
    {:else}
     <p class="memtext">{old?memoryVoice(old,persona.user):c.memoryId}</p>
    {/if}
   </div>
   <div class="side">
    <p class="cap">What changed{because?` · ${who(because)} · ${agoOf(because)}`:''}</p>
    <p class="memtext">{because?memoryVoice(because,persona.user):c.triggerId}</p>
   </div>
  </div>
  <p class="scores"><span>{score(c.before)}</span><span class="arrow">→</span><b>{score(c.after)}</b><span class="unit">{scoreUnit}</span>
   {#if c.before&&c.after&&c.direction==='raise'}<span class="gain">+{Math.round((c.after-c.before)/c.before*100)}%</span>{/if}
   {#if c.direction==='undo'}<span class="gain off">undone</span>{/if}</p>
  {#if __WEB__}
   <p class="plain">{c.reason||'Stara selected this earlier moment because it matters to what you said.'} The receipt records a change to this memory’s importance. It does not measure days of retention.</p>
  {:else if isLink(c.triggerId)}
   <p class="plain">Stara picked this earlier moment for what you said, and the line above says why. Her link names this one memory exactly, so nothing else moved. It shows why the moment matters again, not that one caused the other.</p>
  {:else}
   <p class="plain">Both memories name <b>{name(c.entity)}</b>. That exact name is the only link Vestige used. It shows why the earlier moment matters again, not that one caused the other.</p>
  {/if}
  <p class="proof">receipt {c.receiptId??'none'}{c.at?` · ${new Date(c.at).toLocaleString()}`:''}</p>
  <div class="controls" role="group" aria-label="Your controls">
   {#if old&&editing?.id!==c.memoryId}<button class="go" onclick={()=>{editing={id:old.id,text:old.content};confirmUndo=null;}}>Correct this memory</button>{/if}
   {#if c.direction==='raise'&&c.receiptId}
    {#if confirmUndo===c.receiptId}
     <span class="confirm">Lower it back to {score(c.before)} {shortScoreUnit}? Vestige keeps a receipt of the undo.
      <button class="go warnbtn" disabled={working} onclick={()=>void undo(c)}>{working?'Undoing…':'Undo it'}</button>
      <button class="go" onclick={()=>confirmUndo=null}>Keep it</button></span>
    {:else}
     <button class="go" onclick={()=>{confirmUndo=c.receiptId;editing=null;}}>Undo this change</button>
    {/if}
   {/if}
  </div>
 </div>
{/snippet}

{#snippet hud()}
 {#if view==='overview'}
  <div class="atlas-bar" role="navigation" aria-label="Celestial Atlas views">
   <span class="atlas-eyebrow">✦ CELESTIAL ATLAS</span>
   {#if status?.health}<span class="atlas-count"><b use:countUp={status.health.totalMemories}>0</b> stars</span>{/if}
   <span class="atlas-sep" aria-hidden="true">·</span>
   <div class="ways" role="tablist" aria-label="Your universe">
    {#each [['overview','Constellations'],['explore','Explore'],['activity','Activity']] as [id,label] (id)}
     <button role="tab" aria-selected={view===id} class:on={view===id} onclick={()=>{view=id as View;editing=null;confirmUndo=null;}}>{label}</button>
    {/each}
   </div>
  </div>
 {:else}
  <div class="hud">
   <p class="eyebrow">✦ CELESTIAL ATLAS</p>
   <h1>Hi{(persona.user??status?.name)?` ${persona.user??status?.name}`:''}</h1>
   {#if status?.health}
    <p class="tally">
     <button onclick={()=>{view='explore';source=null;query='';}}><b use:countUp={status.health.totalMemories}>0</b> {status.health.totalMemories===1?'memory':'memories'}</button>
     <button onclick={()=>view='activity'}><b use:countUp={cameToday}>0</b> came back today</button>
    </p>
   {/if}
   <div class="ways" role="tablist" aria-label="Your universe">
    {#each [['overview','Constellations'],['explore','Explore'],['activity','Activity']] as [id,label] (id)}
     <button role="tab" aria-selected={view===id} class:on={view===id} onclick={()=>{view=id as View;editing=null;confirmUndo=null;}}>{label}</button>
    {/each}
   </div>
   <label class="sr" for="memory-search">Search your memories</label>
   <input id="memory-search" class="seek" type="search" placeholder="Search people, places, or memories" bind:value={query} oninput={search}/>
   {#if note}<p class="hint" class:bad={note.bad} role="status">{note.text}<button class="x" aria-label="Dismiss" onclick={()=>note=null}>×</button></p>{/if}
  </div>
 {/if}
{/snippet}

{#snippet sceneControls(m:OwnerMemory,c:Change|null)}
 <div class="inspect">
  {#if editing?.id===m.id}
   <label class="sr" for="fixs-{m.id}">Corrected memory</label>
   <textarea id="fixs-{m.id}" bind:value={editing.text} rows="3"></textarea>
   <div class="words">
    <button class="tx yes" disabled={working||!editing.text.trim()} onclick={()=>void saveCorrection()}>{working?'Saving…':'Save correction'}</button>
    <button class="tx" onclick={()=>editing=null}>Cancel</button>
   </div>
   <p class="hint">Saved as a new version with the same people and places. The earlier wording stays in your history.</p>
  {:else}
   <div class="words">
    <button class="tx" onclick={()=>{editing={id:m.id,text:m.content};confirmUndo=null;}}>Correct this memory</button>
    {#if c&&c.direction==='raise'&&c.receiptId}
     {#if confirmUndo===c.receiptId}
      <span class="ask">Lower it back to {score(c.before)} {shortScoreUnit}? The undo keeps its own receipt.</span>
      <button class="tx warn" disabled={working} onclick={()=>void undo(c)}>{working?'Undoing…':'Undo it'}</button>
      <button class="tx" onclick={()=>confirmUndo=null}>Keep it</button>
     {:else}
      <button class="tx" onclick={()=>{confirmUndo=c.receiptId;editing=null;}}>Undo this change</button>
     {/if}
    {/if}
   </div>
   {#if c}<p class="hint">receipt {c.receiptId??'none'}{c.at?` · ${stampMs(c.at)}`:''} · {score(c.before)} → {score(c.after)} {scoreUnit}</p>{/if}
  {/if}
  {#if note}<p class="hint" class:bad={note.bad} role="status">{note.text}</p>{/if}
 </div>
{/snippet}

{#snippet memoryCard(m:OwnerMemory)}
 {@const ids=identities(m.tags)}
 <li class="mem" onpointerenter={(ev)=>glow(m.id,ev.currentTarget)} onpointerleave={unglow}>
  <span class="kind" style:--c={kindColor(m.nodeType)} aria-hidden="true"></span>
  <div class="memmain">
   {#if editing?.id===m.id}
    <label class="sr" for="fix-{m.id}">Corrected memory</label>
    <textarea id="fix-{m.id}" bind:value={editing.text} rows="3"></textarea>
    <div class="pair">
     <button class="go yes" disabled={working||!editing.text.trim()} onclick={()=>void saveCorrection()}>{working?'Saving…':'Save correction'}</button>
     <button class="go" onclick={()=>editing=null}>Cancel</button>
    </div>
    <p class="hint">Saves a new version with the same people and places. The earlier wording stays in your history.</p>
   {:else}
    <p class="memtext">{memoryVoice(m,persona.user)}</p>
   {/if}
   <p class="meta">{[who(m),agoOf(m),ids.length?ids.map(name).join(', '):''].filter(Boolean).join(' · ')}{#if resurfaced.has(m.id)}<span class="badge">✦ came back</span>{/if}</p>
   <div class="memacts">
    {#if ids.length}<button class="link" onclick={()=>{entity=ids.find(t=>t.startsWith('person:'))??ids[0];picked=m.id;replay=null;}}>See it in your universe</button>{/if}
    <button class="link" onclick={()=>talkMemory(m)}>Talk about it</button>
    {#if editing?.id!==m.id}<button class="link" onclick={()=>{editing={id:m.id,text:m.content};confirmUndo=null;}}>Correct this memory</button>{/if}
    {#if !__WEB__}<button class="link" onclick={()=>void tryBackfill(m)}>What would it bring back?</button>{/if}
   </div>
  </div>
 </li>
{/snippet}

<main class="page" class:inside={!!status?.connected&&view!=='connections'}>
 {#if status && !status.connected}
 <header class="hello">
  <p class="eyebrow">✦ YOUR UNIVERSE</p>
  <h1>Hi{(persona.user??status?.name)?` ${persona.user??status?.name}`:''}</h1>
  <p class="lede">A place for what matters, and what becomes important.</p>
  {#if status}
   <p class="meter"><span class="dot"></span>Looking for your Vestige on port {status.port}…</p>
  {/if}
 </header>
 {/if}

 {#if status && !status.connected}
  <section class="setup">
   <h2>Connect your memory</h2>
   <p>Vestige is not answering yet. {status.install==='binary_missing'||status.install==='cli_missing'?'It is not installed on this device. Install it with this, then reopen the app:':'Start it with this, and this page connects by itself:'}</p>
   <pre>{status.install==='binary_missing'||status.install==='cli_missing'?'npx @vestige/init':`vestige dashboard --no-open --port ${status.port}`}</pre>
   <p class="small">Store: {status.store}{status.error?` · ${status.error.message}`:''}</p>
  </section>
 {:else if status&&view!=='connections'}
  <Universe all={all} changes={backfill} lookup={(id)=>memories[id]??known.get(id)} born={bornTrigger} rail={view==='overview'} {counts} clearLeft={view==='explore'||view==='activity'?driftEdge:0}
   bind:focus={entity} bind:picked bind:replay controls={sceneControls}/>
  {#if !entity}
   {@render hud()}
   {#if view==='explore'}
    <aside class="drift" aria-labelledby="who">
     <h2 id="who" class="sr">Your memories</h2>
    {#if sources.length>1}
     <div class="chips sources" role="group" aria-label="Saved by">
      <span class="cap">Saved by</span>
      {#each sources as s (s)}<button class="ent src" class:on={source===s} aria-pressed={source===s} onclick={()=>source=source===s?null:s}>{s}</button>{/each}
     </div>
    {/if}
     <p class="count">{query.trim()?`${found.length} ${found.length===1?'memory matches':'memories match'} “${query.trim()}”`:found.length===1?'1 memory':`${found.length} memories, newest first`}</p>
     <ol class="mems">{#each found.slice(0,shown) as m (m.id)}{@render memoryCard(m)}{/each}</ol>
     {#if found.length>shown}<button class="more" onclick={()=>shown+=30}>Show more</button>{/if}
     {#if !found.length}<p class="quiet">Nothing matches yet. Try a person’s name, a place, or the name of an AI.</p>{/if}
    </aside>
   {:else if view==='activity'}
    <aside class="drift" aria-labelledby="came">
    <div class="acthead">
     <div>
      <h2 id="came">What came back</h2>
      <p class="quiet">{resurfaced.size} {resurfaced.size===1?'memory':'memories'} resurfaced · {backfill.length} {backfill.length===1?'change':'changes'} in total</p>
     </div>
     {#if !__WEB__}<button class="go" aria-expanded={tryOpen} onclick={()=>tryOpen=!tryOpen}>{tryOpen?'Close Try Backfill':'Try Backfill'}</button>{/if}
    </div>
    {#if receiptError}<p class="small warn">{receiptError}</p>{/if}

    {#if tryOpen&&!__WEB__}
     <div class="try" id="try">
      <h3>Try Backfill on any memory</h3>
      <p class="quiet">Pick one of your newest memories to see what it would bring back. This is a preview: nothing is written.</p>
      <div class="chips">
       {#each recent.slice(0,12) as m (m.id)}<button class="ent pickmem" class:on={selected?.id===m.id} onclick={()=>void tryBackfill(m)}>{clip(m.content,48)}</button>{/each}
      </div>
      {#if selected}
       <div class="result" bind:this={result} aria-live="polite">
        <p class="cap">If you had just said</p>
        <p class="memtext">“{clip(selected.content,240)}”</p>
        {#if previewing}<p class="quiet">Asking your Vestige…</p>
        {:else if previewError}<p class="small warn">{previewError}</p>
        {:else if preview}
         {#if previewChanges.length}
          <ul class="would">
           {#each previewChanges as c (c.memoryId)}
            <li><p class="cap">Would {c.direction==='lower'?'lower':'raise'} · {name(c.entity)}</p><p class="memtext">{clip(memories[c.memoryId]?.content,200)||c.memoryId}</p><p class="scores small"><span>{score(c.before)}</span><span class="arrow">→</span><b>{score(c.after)}</b><span class="unit">{shortScoreUnit}</span></p></li>
           {/each}
          </ul>
         {:else}
          <p class="quiet">Nothing older would move. {identities(selected.tags).length
           ?`Backfill checked ${preview.scanned} older ${preview.scanned===1?'memory':'memories'} about ${identities(selected.tags).map(name).join(', ')} and none needed a change.`
           :'This memory names no person, place or thing, so there is nothing exact for Backfill to follow back.'}</p>
         {/if}
         <p class="proof">dry run · {preview.scanned} checked · {preview.would_change} would change</p>
        {/if}
       </div>
      {/if}
     </div>
    {/if}

    {#if !backfill.length&&!receiptError}
     <p class="quiet">Nothing has come back yet. It happens the moment you save something that names a person, place or thing an older memory also names.</p>
    {/if}
    <ol class="groups">
     {#each groups as g (g.key)}
      {@const first=g.items[0]}
      {@const open=openGroup===g.key||g.items.length===1}
      <li class="group" class:born={g.items.some(c=>keyOf(c)===born)}>
       <div class="gorb" class:undone={g.items.every(c=>c.direction==='undo')} aria-hidden="true"></div>
       <div class="gmain">
        <button class="link" onclick={()=>{entity=g.entity||entity;picked=null;replay=first.triggerId;}}>Replay in your universe</button>
        <p class="label">{g.day}{g.items.length>1?` · ${g.items.length} updates`:''}{#if g.items.length>1}<span class="badge">grouped</span>{/if}</p>
        <h3>{headline(g)}</h3>
        <p class="quiet small">{g.reason}</p>
        {#if g.items.length>1}
         <p class="cap">For example</p>
         <p class="memtext">{clip(memories[first.memoryId]?.content,200)||first.memoryId}</p>
         <button class="go" aria-expanded={openGroup===g.key} onclick={()=>openGroup=openGroup===g.key?null:g.key}>{openGroup===g.key?'Hide related changes':`View related changes (${g.items.length})`}</button>
        {/if}
        {#if open}
         <ol class="changes">
          {#each g.items as c (keyOf(c))}
           <li class="change" class:undone={c.direction==='undo'}>
            <p class="memtext">{clip(memories[c.memoryId]?.content,200)||c.memoryId}</p>
            <p class="meta">because: {clip(memories[c.triggerId]?.content,120)||c.triggerId}</p>
            <p class="scores small"><span>{score(c.before)}</span><span class="arrow">→</span><b>{score(c.after)}</b><span class="unit">{shortScoreUnit}</span>{#if c.direction==='undo'}<span class="gain off">undone</span>{/if}</p>
            <button class="link" aria-expanded={openWhy===keyOf(c)} onclick={()=>openWhy=openWhy===keyOf(c)?null:keyOf(c)}>{openWhy===keyOf(c)?'Hide the details':'Why did this resurface?'}</button>
            {#if openWhy===keyOf(c)}{@render why(c)}{/if}
           </li>
          {/each}
         </ol>
        {/if}
       </div>
      </li>
     {/each}
    </ol>
    </aside>
   {/if}
  {/if}
 {:else if status}
  {@render hud()}
   <section class="connections" aria-labelledby="ais">
    <h2 id="ais">Your AIs</h2>
    <p class="quiet">Every AI you connect saves into this same Vestige, so what one learns, the others already know next time, and it lights up here. Any app that speaks MCP can join: the ones on this device are listed, and the last one works anywhere.</p>
    <button class="go" onclick={()=>{emit('goto',{tab:'talk'});emit('choose',true);}}>Choose the AI you talk to in Talk →</button>
    {#if agentsError}<p class="small warn">{agentsError}</p>{/if}
    <div class="ais">
     {#each agents.filter(a=>a.installed||a.connected) as a (a.id)}
      <div class="ai" class:linked={a.connected}>
       <p class="ai-name"><span class="dot" class:live={a.connected}></span>{a.name}</p>
       {#if a.connected}
        <p class="tags">saving to your Vestige</p>
       {:else if a.how!=='write'}
        <p class="tags">{a.note||'add it with one line in Terminal'}</p>
        <pre class="cmd">{a.how}</pre>
        <button class="go" onclick={()=>void copy(a)}>{copied===a.id?'Copied':a.how.includes('\n')?'Copy it':'Copy the line'}</button>
       {:else if asking===a.id}
        <p class="tags">adds this to {a.config}, after a backup of that file</p>
        <pre class="cmd">{JSON.stringify({mcpServers:{vestige:a.entry}},null,2)}</pre>
        <div class="pair">
         <button class="go yes" disabled={connecting} onclick={()=>void connect(a)}>{connecting?'Connecting…':'Add it'}</button>
         <button class="go" onclick={()=>asking=null}>Not now</button>
        </div>
       {:else}
        <p class="tags">not connected yet</p>
        <button class="go" onclick={()=>asking=a.id}>Connect {a.name}</button>
       {/if}
      </div>
     {:else}
      {#if !agentsError}<p class="quiet">No other AI apps found on this device yet. Claude Desktop, Cursor and Claude Code show up here once they are installed.</p>{/if}
     {/each}
    </div>
   </section>
 {/if}
</main>

<style>
 /* Your universe has no boxes: words float on the sky, lines of light hold them together, and
    every action is a word that lights under the cursor. */
 .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
 .eyebrow,.label,.meter,.proof,.unit,.cap,.count,.badge,.gain{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase}
 .eyebrow{font-size:11px;color:#b9a3ff;margin:0}
 h1{font-size:clamp(40px,6vw,72px);line-height:1.02;letter-spacing:-.045em;margin:10px 0 6px;font-weight:650;color:#f4f0ff}
 h2{font-size:24px;letter-spacing:-.02em;margin:0 0 10px;font-weight:600;color:#f1ecff}
 h3{font-size:19px;margin:0 0 6px;font-weight:600;color:#f1ecff}
 .lede{font-size:18px;color:#b8b2d2;margin:0 0 22px}
 .meter{font-size:11px;color:#9d98b8;display:flex;align-items:center;gap:8px}
 .dot{width:7px;height:7px;border-radius:50%;background:#6b6785}
 .dot.live{background:#5ce0a0;box-shadow:0 0 12px #5ce0a0}
 section{margin-top:8px}
 .quiet{color:#a9a5c2;max-width:720px;line-height:1.55}
 .small{font-size:13px}
 .warn{color:#ff9b8a}
 .hint{font-size:12px;color:#9d98b8;margin:8px 0 0}
 .hint.bad{color:#ffb3a6}
 .hint .x{all:unset;cursor:pointer;margin-left:10px;opacity:.7}

 /* The page: under the sky band on Connections; inside Your universe, no page at all. */
 .page{position:relative;z-index:1;max-width:1080px;margin:0 auto;padding:calc(min(300px,36vh) + 6px) 6vw 14vh}
 .page.inside{max-width:none;margin:0;padding:0;min-height:100vh}

 /* Compact non-blocking Celestial Atlas top-left bar (never overlaps constellations). */
 .atlas-bar{position:fixed;left:24px;top:18px;z-index:8;display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:6px 14px;border-radius:999px;background:rgba(7,10,24,.68);border:1px solid rgba(155,195,255,.22);backdrop-filter:blur(14px)}
 .atlas-eyebrow{font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#8fd4ff}
 .atlas-count{font:500 12px ui-sans-serif,system-ui;color:#dce8ff}
 .atlas-count b{color:#fff;font-weight:650}
 .atlas-sep{color:rgba(255,255,255,.28)}
 .atlas-bar .ways{margin:0;gap:4px 14px}
 @media (max-width:900px){.atlas-bar{top:58px;left:12px;padding:5px 12px}}
 /* The greeting, floating top left on Explore/Activity/Connections. */
 .hud{position:fixed;left:36px;top:64px;z-index:5;display:grid;gap:10px;max-width:min(460px,40vw)}
 .hud::before,.drift::before{content:'';position:absolute;inset:-40px -80px -40px -60px;z-index:-1;pointer-events:none;background:radial-gradient(closest-side,#05040bc4,#05040b00)}
 .hud h1{margin:0;font:650 34px/1.05 ui-sans-serif,system-ui;letter-spacing:-.03em;color:#fff;text-shadow:0 0 30px #8a5cff66}
 .tally{margin:0;display:flex;flex-wrap:wrap;gap:4px 18px}
 .tally button{all:unset;cursor:pointer;font-size:13.5px;color:#bdb5dc;transition:color .2s,text-shadow .2s}
 .tally button b{color:#fff;font-weight:650}
 .tally button:hover,.tally button:focus-visible{color:#fff;text-shadow:0 0 12px #b48cff99}
 .ways{display:flex;flex-wrap:wrap;gap:4px 18px;margin-top:4px}
 .ways button{all:unset;cursor:pointer;font:600 13px ui-sans-serif,system-ui;color:#a9a3c8;padding:2px 0;border-bottom:1px solid transparent;transition:color .2s,border-color .2s}
 .ways button:hover,.ways button:focus-visible{color:#fff}
 .ways button.on{color:#fff;border-color:#b48cff;text-shadow:0 0 12px #b48cff88}
 .seek{box-sizing:border-box;width:min(380px,38vw);min-width:min(310px,calc(100vw - 48px));padding:7px 0;border:0;border-bottom:1px solid #3b2f63;background:transparent;color:#f4f0ff;font:14px ui-sans-serif,system-ui}
 .seek::placeholder{color:#77729a}
 .seek:focus{outline:none;border-color:#b48cff}

 /* Actions are words. */
 .tx,.go,.link,.more{all:unset;cursor:pointer;font:600 13px ui-sans-serif,system-ui;color:#cdb8ff;padding:3px 0;text-decoration:underline;text-decoration-color:#cdb8ff44;text-underline-offset:3px;transition:color .2s,text-shadow .2s,text-decoration-color .2s}
 .tx:hover,.tx:focus-visible,.go:hover,.go:focus-visible,.link:hover,.link:focus-visible,.more:hover,.more:focus-visible{color:#fff;text-decoration-color:#fff;text-shadow:0 0 12px #b48cffcc}
 .tx:disabled,.go:disabled{opacity:.5;cursor:default;text-shadow:none}
 .tx.yes,.go.yes{color:#a8f0d0;text-decoration-color:#6ff3d677}
 .tx.warn,.go.warnbtn{color:#ffb3a6;text-decoration-color:#ff9b8a77}
 .more{display:inline-block;margin-top:18px}
 .pair,.controls,.words,.memacts{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 18px}
 .pair{margin-top:10px}
 .controls{margin-top:16px}
 .memacts{margin-top:8px}
 .confirm{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 14px;color:#ffd9d2;font-size:13.5px}
 .ask{font-size:13px;color:#ffd9d2}
 textarea{box-sizing:border-box;width:100%;padding:8px 0;border:0;border-bottom:1px solid #6e5aa8;background:transparent;color:#f4f0ff;font:15px/1.5 ui-sans-serif,system-ui;resize:vertical}
 textarea:focus{outline:none;border-bottom-color:#d9c6ff}
 .inspect{display:grid;gap:6px}

 /* Explore and Activity: lists that float down the left of the sky, scrolling on their own. */
 .drift{position:fixed;left:36px;top:250px;bottom:70px;z-index:5;width:min(440px,38vw);overflow-y:auto;padding-right:14px;scrollbar-width:thin}
 .drift .acthead h2{font-size:20px;margin:0}
 .count{font-size:11px;color:#9a8fc4;margin:0 0 6px}
 .cap{font-size:10.5px;color:#9a8fc4;margin:14px 0 4px}
 .chips{display:flex;flex-wrap:wrap;align-items:center;gap:6px 18px}
 .chips.sources{margin-top:14px}
 .chips.sources .cap{margin:0 4px 0 0}
 .ent{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:8px;padding:3px 0;border-bottom:1px solid transparent;color:#e4dff5;font-size:13.5px;transition:color .2s,border-color .2s,text-shadow .2s}
 .ent:hover,.ent:focus-visible,.ent.on{color:#fff;border-bottom-color:#b48cff;text-shadow:0 0 12px #b48cffaa}
 .ent.pickmem{max-width:320px}

 /* A memory: its light, its words, the line under it. */
 .mems,.groups,.changes,.would{list-style:none;padding:0;margin:0;display:grid;gap:4px}
 .mem{display:grid;grid-template-columns:12px 1fr;gap:12px;padding:12px 0;border-bottom:1px solid #ffffff0d}
 .mem:hover .memtext{text-shadow:0 0 14px #b48cff66}
 .kind{width:9px;height:9px;margin-top:7px;border-radius:50%;background:var(--c);box-shadow:0 0 10px var(--c)}
 .memmain,.gmain{min-width:0}
 .memtext{color:#ece8fa;font-size:15px;line-height:1.5;margin:0}
 .meta{font:12px ui-sans-serif,system-ui;color:#8e8aa8;margin:6px 0 0;display:flex;flex-wrap:wrap;align-items:center;gap:8px}
 .badge,.gain{font-size:10px;color:#ffd58a;text-shadow:0 0 10px #ffb04a;margin-left:6px}
 .gain{align-self:center;margin-left:0}
 .gain.off{color:#8e8aa8;text-shadow:none}
 .label{font-size:11px;color:#ffd58a;margin:0 0 6px;display:flex;align-items:center;flex-wrap:wrap}

 /* Activity: each update is one gold light with its story beside it. */
 .acthead{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px;margin-bottom:18px}
 .acthead .quiet{margin:0}
 .try{padding:2px 0 2px 18px;border-left:1px solid #b48cff55;margin-bottom:24px}
 .try h3{margin-bottom:4px}
 .result{margin-top:18px;scroll-margin-top:90px}
 .would{gap:12px;margin-top:10px}
 .would li{padding:4px 0 4px 14px;border-left:1px solid #b48cff44}
 .group{display:grid;grid-template-columns:18px 1fr;gap:12px;padding:12px 0}
 .gorb{width:12px;height:12px;margin-top:6px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff 0,#ffd58a 30%,#2a1a08 74%);box-shadow:0 0 18px #ffd58a88}
 .group.born .gorb{box-shadow:0 0 34px #ffd58acc}
 .gorb.undone{filter:grayscale(.85);box-shadow:none}
 .gmain .go{margin-top:10px}
 .changes{gap:12px;margin-top:14px}
 .change{padding:6px 0 6px 14px;border-left:1px solid #ffd58a44}
 .change.undone{opacity:.72}
 .scores{display:flex;align-items:baseline;flex-wrap:wrap;gap:12px;font:22px ui-monospace,Menlo,monospace;margin:16px 0 0}
 .scores.small{font-size:16px;margin-top:10px}
 .scores b{color:#ffe2a8;text-shadow:0 0 18px #ffb04a}
 .arrow{color:#6f6a8a}
 .unit{font-size:10px;color:#77729a}

 /* Why did this resurface: the two moments on lines of light, then the plain reason and the controls. */
 .why{margin:16px 0 0;padding:4px 0 4px 18px;border-left:1px solid #ffd58a66;animation:words .25s ease-out both}
 @keyframes words{from{opacity:0;transform:translateY(8px)}}
 .beforeafter{display:grid;grid-template-columns:1fr;gap:14px}
 .side{min-width:0;padding:0 0 0 14px;border-left:1px solid #ffffff1a}
 .side .cap{margin-top:0}
 .plain{color:#c9c2e6;font-size:14px;line-height:1.55;margin:16px 0 0;max-width:720px}
 .plain b{color:#fff}
 .proof{font-size:11px;color:#6f6a8a;letter-spacing:.06em;margin:10px 0 0}

 /* Connections */
 .connections .go{margin:4px 0 18px}
 .ais{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:4px 34px}
 .ai{display:grid;align-content:start;gap:6px;padding:14px 0;border-bottom:1px solid #ffffff0f}
 .ai.linked .ai-name{color:#d8fff6;text-shadow:0 0 18px #6ff3d655}
 .ai-name{display:flex;align-items:center;gap:9px;margin:0;color:#ece8fa;font-weight:600}
 .ai .dot.live{background:#6ff3d6;box-shadow:0 0 12px #6ff3d6}
 .ai .tags{font:10.5px ui-monospace,Menlo,monospace;letter-spacing:.06em;color:#8e8aa8;margin:0;overflow-wrap:anywhere}
 pre{margin:0;padding:6px 0 6px 14px;border-left:1px solid #6e5aa8;color:#cdb8ff;font:15px ui-monospace,Menlo,monospace;overflow:auto}
 .cmd{margin:4px 0 0;padding:8px 0 8px 12px;font-size:11.5px;white-space:pre-wrap;overflow-wrap:anywhere;user-select:all}
 .setup{max-width:760px}

 @media (prefers-reduced-motion:reduce){.why{animation:none}}
 @media (max-width:900px){.hud{left:18px;top:70px;max-width:calc(100vw - 36px)}.drift{left:18px;top:276px;bottom:18px;width:calc(100vw - 36px);box-sizing:border-box;padding-right:6px}}
 @media (max-width:760px){.page{padding:10vh 16px 10vh}}
</style>
