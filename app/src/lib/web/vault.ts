export type VaultReceipt={blake3:string;bytes:number;path:string};
const DIRECTORY='stara-verbatim-vault';
function valid(id:string){if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new Error('Invalid archive identifier.');}
async function directory(){if(!navigator.storage?.getDirectory)throw new Error('A local vault is unavailable in this browser.');return(await navigator.storage.getDirectory()).getDirectoryHandle(DIRECTORY,{create:true});}
function task<T>(data:Record<string,unknown>,onProgress?: (loaded:number,total:number)=>void,signal?:AbortSignal){
 return new Promise<T>((resolve,reject)=>{
  const worker=new Worker(new URL('./vault-worker.ts',import.meta.url),{type:'module'});
  let settled=false,created=false;
  const finish=(error?:Error,result?:T)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',abort);worker.terminate();error?reject(error):resolve(result!);};
  // Only the worker can attest that this operation created the file. Never
  // delete an existing sealed original rejected by the no-overwrite check.
  const abort=()=>{finish(new Error('Archive copy cancelled. Your original file has not changed.'));if(created)void directory().then(folder=>folder.removeEntry(String(data.id)+'.source')).catch(()=>{});};
  signal?.addEventListener('abort',abort,{once:true});
  worker.onerror=()=>finish(new Error('The local archive worker could not start. Keep your original file and try again.'));
  worker.onmessage=({data:result})=>{
   if(result.created){created=true;return;}
   if(typeof result.loaded==='number'){onProgress?.(result.loaded,result.total);return;}
   if(result.error)finish(new Error(result.error));else finish(undefined,result as T);
  };
  if(signal?.aborted)abort();else worker.postMessage(data);
 });
}
export async function writeVault(file:Blob,id:string,onProgress?:(loaded:number,total:number)=>void,signal?:AbortSignal){
 valid(id);
 const storage=await navigator.storage?.estimate?.().catch(()=>null);
 if(storage?.quota&&storage.quota-(storage.usage??0)<file.size+32*1024*1024)throw new Error('Not enough free browser storage for the unchanged original archive.');
 return task<VaultReceipt>({action:'write',file,id},onProgress,signal);
}
export async function readVault(id:string){valid(id);return(await(await directory()).getFileHandle(id+'.source')).getFile();}
export async function verifyVault(id:string,expected:string,onProgress?:(loaded:number,total:number)=>void){valid(id);if(!/^[0-9a-f]{64}$/i.test(expected))throw new Error('This archive has no valid BLAKE3 fingerprint.');return(await task<{verified:boolean}>({action:'verify',id,expected},onProgress)).verified;}
export async function prepareVault(){await task<{ready:boolean}>({action:'ready'});}
