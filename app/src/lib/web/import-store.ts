import {IMPORT_SOURCE_LIMIT,IMPORT_ITEM_LIMIT,type ImportCandidate,type ImportItem,type ImportJob} from './import-types';
import {writeVault,readVault} from './vault';
let opened:Promise<IDBDatabase>|undefined;
const database=()=>opened??=new Promise((resolve,reject)=>{
 const r=indexedDB.open('stara-import-archive-v1',1);
 r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore('jobs',{keyPath:'id'});d.createObjectStore('files');const items=d.createObjectStore('items',{keyPath:['jobId','key']});items.createIndex('order',['jobId','ordinal'],{unique:true});items.createIndex('chosen',['jobId','choice','ordinal']);};
 r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(new Error('Archive storage could not open in this browser.'));
});
function request<T>(r:IDBRequest<T>){return new Promise<T>((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function complete(t:IDBTransaction){return new Promise<void>((resolve,reject)=>{t.oncomplete=()=>resolve();t.onerror=t.onabort=()=>reject(new Error('Archive storage is full or unavailable. Saved progress has not been discarded.'));});}
export async function createImport(file:File,consent:boolean,onProgress?:(loaded:number,total:number)=>void,signal?:AbortSignal){
 if(!consent)throw new Error('Choose whether to keep this archive on this device first.');
 if(!file.size||file.size>IMPORT_SOURCE_LIMIT)throw new Error('Choose an archive up to 512 MB. Split larger exports into smaller files.');
 const job:ImportJob={id:crypto.randomUUID(),name:file.name.slice(0,240),bytes:file.size,readBytes:0,phase:'reading',items:0,selected:0,cursor:-1,saved:0,duplicates:0,removed:0,createdAt:new Date().toISOString(),tags:[],healthConsent:consent};
 const vault=await writeVault(file,job.id,onProgress,signal);job.vaultHash=vault.blake3;job.vaultPath=vault.path;
 const d=await database(),t=d.transaction('jobs','readwrite'),done=complete(t);t.objectStore('jobs').put(job);await done;return job;
}
export async function listImports(){const d=await database();return (await request<ImportJob[]>(d.transaction('jobs').objectStore('jobs').getAll())).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}
export async function getImport(id:string){const d=await database();return request<ImportJob|undefined>(d.transaction('jobs').objectStore('jobs').get(id));}
export async function originalFile(id:string){try{return await readVault(id);}catch{const d=await database();return request<Blob|undefined>(d.transaction('files').objectStore('files').get(id));}}
export async function updateImport(id:string,next:Partial<ImportJob>){const d=await database(),t=d.transaction('jobs','readwrite'),done=complete(t),store=t.objectStore('jobs');const r=store.get(id);r.onsuccess=()=>{if(r.result)store.put({...r.result,...next,id});};await done;}
export async function stageCandidates(jobId:string,values:{candidate:ImportCandidate;ordinal:number}[]){
 const prepared=await Promise.all(values.map(async({candidate,ordinal})=>{
  const raw=JSON.stringify([candidate.sourceKey,candidate.content,candidate.createdAt]);
  const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),n=>n.toString(16).padStart(2,'0')).join('');
  const {sourceKey:_,...item}=candidate;return {...item,jobId,key,ordinal,keep:false,choice:0} satisfies ImportItem;
 }));
 const d=await database(),t=d.transaction(['items','jobs'],'readwrite'),done=complete(t),items=t.objectStore('items'),jobs=t.objectStore('jobs');
 const r=jobs.get(jobId);r.onsuccess=()=>{const job=r.result as ImportJob;if(!job){t.abort();return;}for(const item of new Map(prepared.map(i=>[i.key,i])).values()){const old=items.get([jobId,item.key]);old.onsuccess=()=>{if(old.result)return;if(job.items>=IMPORT_ITEM_LIMIT){t.abort();return;}items.put(item);job.items++;job.removed+=item.removed;jobs.put(job);};}};
 await done;
}
export async function importPage(jobId:string,after=-1,count=25){const d=await database(),index=d.transaction('items').objectStore('items').index('order');return request<ImportItem[]>(index.getAll(IDBKeyRange.bound([jobId,after],[jobId,Number.MAX_SAFE_INTEGER],true,false),count));}
export async function chosenPage(jobId:string,after=-1,count=25){const d=await database(),index=d.transaction('items').objectStore('items').index('chosen');return request<ImportItem[]>(index.getAll(IDBKeyRange.bound([jobId,1,after],[jobId,1,Number.MAX_SAFE_INTEGER],true,false),count));}
export async function searchImport(jobId:string,query:string,after=-1){
 const d=await database(),index=d.transaction('items').objectStore('items').index('order'),q=query.trim().toLocaleLowerCase();
 return new Promise<{items:ImportItem[];cursor:number;more:boolean;scanned:number}>((resolve,reject)=>{const items:ImportItem[]=[];let scanned=0,cursor=after;const r=index.openCursor(IDBKeyRange.bound([jobId,after],[jobId,Number.MAX_SAFE_INTEGER],true,false));r.onerror=()=>reject(r.error);r.onsuccess=()=>{const row=r.result;if(!row){resolve({items,cursor,more:false,scanned});return;}const item=row.value as ImportItem;cursor=item.ordinal;scanned++;if(!q||[item.content,item.source,item.title,item.createdAt??'',...item.tags].join(' ').toLocaleLowerCase().includes(q))items.push(item);if(items.length>=25||scanned>=1000){resolve({items,cursor,more:true,scanned});return;}row.continue();};});
}
export async function chooseItem(jobId:string,key:string,keep:boolean){
 const d=await database(),t=d.transaction(['items','jobs'],'readwrite'),done=complete(t),items=t.objectStore('items'),jobs=t.objectStore('jobs');
 const item=items.get([jobId,key]);item.onsuccess=()=>{if(!item.result||item.result.keep===keep)return;const job=jobs.get(jobId);job.onsuccess=()=>{if(!job.result)return;items.put({...item.result,keep,choice:keep?1:0});jobs.put({...job.result,selected:Math.max(0,job.result.selected+(keep?1:-1))});};};await done;
}
export async function downloadOriginal(job:ImportJob){const file=await originalFile(job.id);if(!file)throw new Error('The original file is not available here.');const url=URL.createObjectURL(file),link=document.createElement('a');link.href=url;link.download=job.name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
export function prepareImportReader(){return new Promise<void>((resolve,reject)=>{const worker=new Worker(new URL('./import-worker.ts',import.meta.url),{type:'module'}),timer=setTimeout(()=>{worker.terminate();reject(new Error('The offline archive reader could not be prepared.'));},30000);worker.onerror=()=>{clearTimeout(timer);worker.terminate();reject(new Error('The offline archive reader could not start.'));};worker.onmessage=event=>{if(event.data.ready){clearTimeout(timer);worker.terminate();resolve();}};worker.postMessage({action:'ready'});});}
