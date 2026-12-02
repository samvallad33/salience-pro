<script lang="ts">
 import {onMount} from 'svelte';
 import {owner,type ImportSaved} from './lib/desktop/runtime';
 import {emit,mind,cache,asField,invalidateImport} from './lib/mind/bus';
 import {createImport,listImports,getImport,updateImport,searchImport,chooseItem,chosenPage,downloadOriginal,prepareImportReader} from './lib/web/import-store';
 import {prepareVault,verifyVault} from './lib/web/vault';
 import type {ImportJob,ImportItem,ImportCheckpoint} from './lib/web/import-types';
 let {onDone,onAiImport}:{onDone?:(saved:ImportSaved|null)=>void;onAiImport?:()=>void}=$props();
 let jobs=$state<ImportJob[]>([]),job=$state<ImportJob|null>(null),rows=$state<ImportItem[]>([]);
 let consent=$state(false),query=$state(''),tagText=$state(''),error=$state(''),busy=$state(false),reading=$state(false),committing=$state(false);
 let cursor=$state(-1),nextCursor=$state(-1),more=$state(false),scanned=$state(0),back=$state<number[]>([]);
 let worker:Worker|undefined,paused=false,lastUpdate=0;
 let copying=$state<{loaded:number;total:number}|null>(null),offlineReady=$state(false),verifying=$state(false),verified=$state<string|null>(null);
 let copyController:AbortController|undefined;
 const today=()=>new Date().toISOString().slice(0,10);
 const message=(e:unknown)=>e instanceof Error?e.message:String(e);
 const percentage=$derived(job?Math.min(100,Math.round(job.readBytes/Math.max(1,job.bytes)*100)):0);
 async function refresh(){jobs=await listImports();if(job)job=await getImport(job.id)??null;}
 async function page(after=-1){if(!job)return;const result=await searchImport(job.id,query,after);rows=result.items;cursor=after;nextCursor=result.cursor;more=result.more;scanned=result.scanned;}
 async function open(value:ImportJob){job=value;tagText=value.tags.join(', ');query='';back=[];error='';await page();}
 async function pick(event:Event){
  const input=event.currentTarget as HTMLInputElement;
  const file=input.files?.[0];if(!file||!consent)return;busy=true;error='';
  try{if(!(await owner.prefs()).adult)throw new Error('Confirm you are 18 or older in Talk before storing an archive.');copyController=new AbortController();copying={loaded:0,total:file.size};job=await createImport(file,consent,(loaded,total)=>copying={loaded,total},copyController.signal);copying=null;await readJob();}catch(e){error=message(e);}finally{busy=false;copying=null;copyController=undefined;input.value='';}
 }
 async function readJob(){
  if(!job||reading||committing)return;error='';reading=true;paused=false;
  await updateImport(job.id,{phase:'reading',readBytes:0,error:undefined});
  worker=new Worker(new URL('./lib/web/import-worker.ts',import.meta.url),{type:'module'});
  worker.onmessage=async event=>{
   if(!event.data.done&&!event.data.error&&Date.now()-lastUpdate<300)return;lastUpdate=Date.now();
   await refresh();
   if(event.data.done||event.data.error){reading=false;worker?.terminate();worker=undefined;if(event.data.error)error=event.data.error;await page();}
  };
  worker.onerror=async()=>{reading=false;worker?.terminate();worker=undefined;error='The archive reader stopped. Your saved progress and original file are still here.';if(job)await updateImport(job.id,{phase:'paused',error});await refresh();};
  worker.postMessage({jobId:job.id});
 }
 async function pause(){paused=true;if(worker){worker.terminate();worker=undefined;reading=false;if(job)await updateImport(job.id,{phase:'paused'});}await refresh();}
 async function select(item:ImportItem,keep:boolean){if(!job||committing)return;try{await chooseItem(job.id,item.key,keep);await refresh();rows=rows.map(r=>r.key===item.key?{...r,keep}:r);}catch(e){error=message(e);}}
 async function selectPage(keep:boolean){for(const item of rows)await select(item,keep);}
 async function commit(resume=false){
  if(!job||reading||committing||!job.selected)return;
  const current=job;error='';committing=true;paused=false;mind.begin();let addedThisSession=0;
  try{
   const tags=tagText.split(',').map(t=>t.trim()).filter(Boolean);
   if(tags.length>24||tags.some(t=>t.length>80||!(/^[a-z][a-z0-9_-]*:\S/.test(t))))throw new Error('Use up to 24 labels such as person:Mia, place:London or topic:family, separated by commas.');
   const prefs=await owner.prefs();if(!prefs.adult)throw new Error('Confirm you are 18 or older in Talk before importing.');
   // The up-front archive choice explicitly includes medical information and
   // says it also enables the same health-memory setting used by both engines.
   if(!current.healthConsent)throw new Error('Choose whether to allow personal and health details before importing.');
   if(prefs.health!==true)await owner.setPrefs({health:true});
   const runId=resume&&current.runId?current.runId:`${current.id}:${crypto.randomUUID()}`;
   let position=resume?current.cursor:-1,saved=resume?current.saved:0,duplicates=resume?current.duplicates:0;
   await updateImport(current.id,{phase:'committing',runId,cursor:position,saved,duplicates,tags,error:undefined});
   if(__WEB__){const {invoke}=await import('./lib/web/owner');const checkpoint=await invoke<ImportCheckpoint>('import_status',{request:{jobId:runId}});position=checkpoint.cursor;saved=checkpoint.saved;duplicates=checkpoint.duplicates;}
   while(!paused){
    const items=await chosenPage(current.id,position,25);if(!items.length)break;
    if(__WEB__){
     const {invoke}=await import('./lib/web/owner');
     const result=await invoke<ImportCheckpoint>('import_commit',{request:{jobId:runId,cursor:position,nextCursor:items.at(-1)!.ordinal,items,tags,healthConsent:current.healthConsent}});
     addedThisSession+=Math.max(0,result.saved-saved);position=result.cursor;saved=result.saved;duplicates=result.duplicates;mind.own(result.ids);
     await updateImport(current.id,{cursor:position,saved,duplicates});
     if(result.limit){await updateImport(current.id,{phase:'blocked',error:result.limit});await refresh();return;}
    }else{
     const result=await owner.importSave(items.map(item=>({key:`archive:${item.key}`,memory:item.content,kind:['fact','event','preference','note'].includes(item.kind)?item.kind:'note',tags:[...new Set([...item.tags,...tags])],date:item.createdAt?.slice(0,10)??null,source:`${item.source}: ${item.title}`.slice(0,200)})),today());
     saved+=result.saved;addedThisSession+=result.saved;duplicates+=result.kept;mind.own(result.ids);
     const failure=items.find(item=>result.failed.some(f=>f.key===`archive:${item.key}`));
     position=failure?failure.ordinal-1:items.at(-1)!.ordinal;
     await updateImport(current.id,{cursor:position,saved,duplicates});
     if(result.failed.length){await updateImport(current.id,{phase:'blocked',error:result.failed[0].reason});await refresh();return;}
     if(result.held){await updateImport(current.id,{phase:'blocked',error:`${result.held} reviewed excerpts are held for Pro by the desktop engine. The original archive and remaining selections stay here.`});await refresh();return;}
    }
    await refresh();
   }
   await updateImport(current.id,{phase:paused?'paused':'complete',cursor:position,saved,duplicates});await refresh();
  }catch(e){error=message(e);await updateImport(current.id,{phase:'blocked',error}).catch(()=>{});await refresh();}
  finally{committing=false;mind.end();if(addedThisSession)emit('imported',addedThisSession);}
 }
 async function prepareOffline(){error='';try{await Promise.all([prepareVault(),prepareImportReader()]);offlineReady=true;}catch(e){error=message(e);}}
 async function verify(){if(!job?.vaultHash)return;verifying=true;verified=null;try{verified=await verifyVault(job.id,job.vaultHash)?'The original file matches its BLAKE3 fingerprint.':'The stored original does not match its fingerprint. Keep your original export.';}catch(e){error=message(e);}finally{verifying=false;}}
 async function rollback(){
  if(!job||!__WEB__||committing||reading)return;error='';busy=true;
  try{const {invoke}=await import('./lib/web/owner'),undo=!job.rolledBack;await invoke(undo?'import_rollback':'import_restore',{request:{jobId:job.id}});invalidateImport(job.id,undo);await updateImport(job.id,{rolledBack:undo});const field=await owner.field();cache(field.memories);mind.engine?.setMemories(field.memories.map(asField));emit('plan',await owner.plan());await refresh();}catch(e){error=message(e);}finally{busy=false;}
 }
 async function original(){if(!job)return;try{await downloadOriginal(job);}catch(e){error=message(e);}}
 async function downloadReview(){
  if(!job)return;const chosen:{key:string;ordinal:number}[]=[];let after=-1;
  for(;;){const items=await chosenPage(job.id,after,100);if(!items.length)break;chosen.push(...items.map(({key,ordinal})=>({key,ordinal})));after=items.at(-1)!.ordinal;}
  const blob=new Blob([JSON.stringify({format:'stara-import-review',version:1,archive:{name:job.name,bytes:job.bytes},tags:job.tags,selected:chosen},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`${job.name}.stara-review.json`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 }
 onMount(()=>{void refresh().catch(e=>error=message(e));void prepareOffline();return()=>{paused=true;copyController?.abort();if(worker){worker.terminate();worker=undefined;if(job)void updateImport(job.id,{phase:'paused'});}};});
</script>

<section class="archive" aria-label="Import your history">
 <p class="eyebrow">✦ BRING YOUR HISTORY HOME</p><h2>Your history stays yours.</h2>
 <p>Keep the unchanged original in a local vault, then review a separate index of original excerpts. Supported: ChatGPT/Claude JSON or ZIP, Stara copies, Strata logs (.json/.jsonl), Obsidian Markdown and Apple Notes HTML/text exports. No LLM rewrites or uploads during import.</p>
 <p class="hint">{offlineReady?'The local reader is ready. Imports can run offline while these app assets remain available.':'Preparing the local reader for offline use…'} Original files preserve all messages, branches and bytes. Chat index pages show human messages on the selected branch; note pages show literal source text/markup. Later, choosing hosted chat sends relevant active-memory excerpts to that provider.</p>
 {#if !job}
  <label class="consent"><input type="checkbox" bind:checked={consent}/> Keep a local copy of this archive, including any personal or health details it contains. When I add reviewed memories, allow health memories in Settings too.</label>
  <label class="file">Choose an archive <input type="file" accept=".zip,.json,.jsonl,.ndjson,.strata,.md,.markdown,.mdown,.txt,.html,.htm,application/json,application/zip,text/plain,text/markdown,text/html" disabled={!consent||busy} onchange={pick}/></label>
  {#if copying}<progress value={copying.loaded} max={copying.total} aria-label="Copying unchanged original"></progress><p>Copying and hashing the original locally · {Math.round(copying.loaded/Math.max(1,copying.total)*100)}%</p><button onclick={()=>copyController?.abort()}>Cancel local copy</button>{/if}
  <p class="hint">Up to 512 MB per source file, 16 MB per conversation and 250,000 original excerpts. The archive is stored separately from active memory. Browser storage can be cleared or run out; keep your downloaded source file.</p>
  {#if jobs.length}<h3>Your local archives</h3><ul class="jobs">{#each jobs as item(item.id)}<li><button onclick={()=>void open(item)}>{item.name}</button><span>{item.items.toLocaleString()} excerpts · {item.phase}{item.createdAt?` · ${new Date(item.createdAt).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})}`:''}</span></li>{/each}</ul>{/if}
  {#if onAiImport}<button onclick={onAiImport}>Use separate AI-assisted memory extraction instead</button><p class="hint">That optional desktop flow proposes rewritten memories. It is separate from this verbatim vault import.</p>{/if}
 {:else}
  <h3>{job.name}</h3><p>{job.items.toLocaleString()} original excerpts · {job.selected.toLocaleString()} selected · {job.saved.toLocaleString()} added in the latest run · {job.duplicates.toLocaleString()} already present</p>
  <p class="hint">Dates come from the source. Unknown dates stay unknown. Chat imports contain human messages only, not assistant claims about you. No automatic person tags are invented; add the identities you know below.</p>
  <div class="actions"><button onclick={()=>void original()}>Download original archive</button><button onclick={()=>void downloadReview()}>Download review selections</button><button disabled={reading||committing} onclick={()=>{job=null;rows=[];verified=null;}}>Your archives</button></div>
  {#if job.vaultHash}<p class="hash">BLAKE3 · {job.vaultHash}</p><button disabled={verifying} onclick={()=>void verify()}>{verifying?'Checking original bytes…':'Verify unchanged original'}</button>{/if}
  {#if verified}<p role="status">{verified}</p>{/if}
  <p class="hint">No characters are redacted or rewritten in this flow. Originals and excerpts may contain credentials: review carefully before selecting active memories.</p>
  {#if __WEB__&&job.saved}<div class="actions"><button disabled={busy||reading||committing} onclick={()=>void rollback()}>{job.rolledBack?'Restore imported batch to active memory':'Roll back this imported batch'}</button></div><p class="hint">Rollback appends an invalidation record. The vault, indexed source excerpts and earlier memory records remain intact. Restoring must fit the current active-memory limits.</p>{:else if !__WEB__}<p class="hint">The desktop kernel does not yet offer reversible rollback of an entire imported batch. The original vault is separate and stays available.</p>{/if}
  {#if reading}<progress value={job.readBytes} max={job.bytes} aria-label="Reading archive"></progress><p>Reading locally · {percentage}%</p><button onclick={()=>void pause()}>Pause reading</button>
  {:else if ['reading','paused','error'].includes(job.phase)&&!job.runId}<button disabled={committing} onclick={()=>void readJob()}>Resume reading the original file</button><p class="hint">A restart re-reads the stored source and skips excerpts already staged. No AI calls are repeated.</p>{/if}
  {#if job.error}<p class="error" role="status">{job.error}</p>{/if}
  {#if job.items&&!reading}
   <form class="search" onsubmit={e=>{e.preventDefault();back=[];void page();}}><input aria-label="Search source archive" bind:value={query} placeholder="Search words, dates or sources"/><button>Search archive</button></form>
   <p class="hint">This page scans at most 1,000 excerpts and shows up to 25 matches. Continue to search the next part of a large archive.</p>
   <div class="actions"><button disabled={committing} onclick={()=>void selectPage(true)}>Select this page</button><button disabled={committing} onclick={()=>void selectPage(false)}>Clear this page</button></div>
   <ul class="items">{#each rows as item(item.key)}<li><label><input type="checkbox" checked={item.keep} disabled={committing} onchange={event=>void select(item,event.currentTarget.checked)}/><span>{item.content}</span></label><p>{item.createdAt?new Date(item.createdAt).toLocaleString():'Date unknown'} · {item.source} · {item.title}</p><p class="tags">{item.tags.join(' · ')}</p></li>{/each}</ul>
   {#if !rows.length}<p>No matching excerpts in this part of the archive.</p>{/if}
   <div class="actions"><button disabled={!back.length} onclick={()=>{const previous=back.at(-1)!;back=back.slice(0,-1);void page(previous);}}>Previous</button><span>{scanned} examined on this page</span><button disabled={!more} onclick={()=>{back=[...back,cursor];void page(nextCursor);}}>Continue through archive</button></div>
   <label>Labels for selected memories <input bind:value={tagText} disabled={committing} placeholder="person:Mia, topic:family"/></label>
   {#if __WEB__}<p class="hint">Memory ingestion and local Strata storage are 100% free and uncapped on your device. This browser version indexes up to 10,000 imported excerpts; remaining archive records stay searchable here.</p>{/if}
   <div class="actions">{#if committing}<button onclick={()=>void pause()}>Pause after this batch</button><span>Saving a batch of up to 25…</span>{:else}<button disabled={!job.selected||job.rolledBack} onclick={()=>void commit(job!.phase==='paused'&&!!job!.runId)}>Add selected excerpts to active memory</button>{/if}</div>
  {/if}
  {#if job.phase==='complete'}<p role="status">This selection is indexed. Your source archive remains here for search and download.</p>{/if}
 {/if}
 {#if error}<p class="error" role="alert">{error}</p>{/if}
 <button disabled={committing} onclick={()=>onDone?.(job?{saved:job.saved,kept:job.duplicates,failed:[],ids:[],oldest:null,newest:null}:null)}>Done</button>
</section>

<style>
 .archive{display:grid;gap:14px;color:#e9e3f7;font:15px/1.6 system-ui,sans-serif}.eyebrow{font:11px monospace;letter-spacing:.15em;color:#c8aaff}h2{font-size:30px;line-height:1.15;margin:0;color:#fff}h3,p{margin:0}.hint,.hash{font-size:12.5px;color:#b5a9ce}.hash{overflow-wrap:anywhere;font-family:monospace}button{all:unset;cursor:pointer;color:#e1c8ff;text-decoration:underline;text-underline-offset:4px;padding:6px 2px;font-size:14px}button:disabled{opacity:.4;cursor:default}.actions,.search{display:flex;flex-wrap:wrap;gap:10px 20px;align-items:center}.actions span{font-size:12px;color:#b5a9ce}input:not([type=checkbox]){box-sizing:border-box;min-width:0;width:100%;border:1px solid #a77bff66;border-radius:10px;background:#100b20;color:#fff;padding:10px;font-size:16px}.search input{flex:1;min-width:160px}label{display:grid;gap:6px}.consent{display:flex;gap:10px;font-size:13px}.consent input,.items input{flex:none;margin-top:5px}.file{padding:14px;border:1px dashed #ad8ade66;border-radius:12px}.jobs,.items{padding:0;list-style:none;margin:0;display:grid;gap:16px}.jobs li{display:grid;gap:2px}.jobs span,.items p{font-size:12px;color:#b5a9ce}.items li{padding:12px;border:1px solid #a77bff33;background:#100b20c9;border-radius:10px}.items label{display:flex;gap:10px;align-items:flex-start;white-space:pre-wrap;overflow-wrap:anywhere}.items .tags{color:#d4b9fa}.error{color:#ffc0ad}progress{width:100%;accent-color:#b48cff}
</style>
