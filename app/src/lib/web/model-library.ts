import {BUILTIN_MODELS,activeModelId,type LocalModel} from './local-model';
const DIRECTORY='stara-local-models';
export const MAX_GGUF_BYTES=2_000_000_000;
let db:Promise<IDBDatabase>|undefined;
function database(){return db??=new Promise((resolve,reject)=>{
 const request=indexedDB.open('stara-model-library-v1',1);
 request.onupgradeneeded=()=>request.result.createObjectStore('models',{keyPath:'id'});
 request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(new Error('The model library could not open.'));
});}
async function metadata<T>(work:(store:IDBObjectStore)=>IDBRequest<T>,write=false){
 const database=await databaseOpen();return await new Promise<T>((resolve,reject)=>{
  const transaction=database.transaction('models',write?'readwrite':'readonly'),request=work(transaction.objectStore('models'));
  let result:T;request.onsuccess=()=>result=request.result;transaction.oncomplete=()=>resolve(result);
  transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error??new Error('Model library save failed.'));
 });
}
const databaseOpen=()=>database();
async function directory(){if(!navigator.storage?.getDirectory)throw new Error('This browser cannot keep local model files. Try another browser or a built-in model.');return (await navigator.storage.getDirectory()).getDirectoryHandle(DIRECTORY,{create:true});}
export async function validateGguf(file:Blob&{name?:string}){
 if(file.name&&!file.name.toLowerCase().endsWith('.gguf'))throw new Error('Choose a GGUF model file.');
 if(file.size<24||file.size>MAX_GGUF_BYTES)throw new Error('Choose a GGUF file smaller than 2 GB. Larger models are not supported by this browser runtime.');
 const header=new DataView(await file.slice(0,24).arrayBuffer());
 if(header.getUint32(0,true)!==0x46554747||![2,3].includes(header.getUint32(4,true)))throw new Error('This is not a supported GGUF v2/v3 model.');
 if(header.getBigUint64(8,true)===0n)throw new Error('That GGUF has no model tensors.');
 if(header.getBigUint64(16,true)>1_000_000n)throw new Error('That GGUF header is not valid.');
}
export async function listLocalModels(){const custom=await metadata<LocalModel[]>(store=>store.getAll()).catch(()=>[]);return [...BUILTIN_MODELS,...custom];}
export async function resolveLocalModel(id=activeModelId()):Promise<LocalModel>{
 const builtin=BUILTIN_MODELS.find(m=>m.id===id);if(builtin)return builtin;
 if(!/^custom-[0-9a-f-]{36}$/.test(id))throw new Error('That model is not in your library.');
 const custom=await metadata<LocalModel|undefined>(store=>store.get(id));
 if(!custom?.custom||!Number.isFinite(custom.bytes))throw new Error('That local model is missing. Choose it again or select a built-in model.');return custom;
}
export async function customModelFile(model:LocalModel){
 if(!model.custom||!/^custom-[0-9a-f-]{36}$/.test(model.id))throw new Error('Invalid local model.');
 const file=await(await(await directory()).getFileHandle(model.id+'.gguf')).getFile();
 if(file.size!==model.bytes)throw new Error('That model file is incomplete. Add it again.');return file;
}
export async function addLocalModel(file:File,onProgress?:(loaded:number,total:number)=>void,signal?:AbortSignal){
 await validateGguf(file);
 const estimate=await navigator.storage?.estimate?.().catch(()=>null);
 if(estimate?.quota&&estimate.quota-(estimate.usage??0)<file.size+64*1024*1024)throw new Error('There is not enough free browser storage for this model.');
 const id='custom-'+crypto.randomUUID(),folder=await directory();
 const handle=await folder.getFileHandle(id+'.gguf',{create:true});
 const target=await handle.createWritable(),reader=file.stream().getReader();let loaded=0;
 try{
  for(;;){if(signal?.aborted)throw new Error('Model copy cancelled.');const {done,value}=await reader.read();if(done)break;await target.write(value);loaded+=value.byteLength;onProgress?.(loaded,file.size);}
  await target.close();
  const model:LocalModel={id,label:file.name.replace(/\.gguf$/i,'').slice(0,100),bytes:file.size,custom:true,source:'Your file · kept in this browser',license:'Your file’s license',reasoning:/deepseek|reason|\br1\b/i.test(file.name)};
  await metadata(store=>store.put(model),true);return model;
 }catch(error){await target.abort().catch(()=>{});await folder.removeEntry(id+'.gguf').catch(()=>{});throw error;}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export async function removeLocalModel(model:LocalModel){
 if(model.id===activeModelId())throw new Error('Choose a different model before removing this one.');
 if(!model.custom)throw new Error('Use the downloaded-model controls to remove built-in weights.');
 await(await directory()).removeEntry(model.id+'.gguf').catch(error=>{if((error as DOMException).name!=='NotFoundError')throw error;});
 await metadata(store=>store.delete(model.id),true);
}
