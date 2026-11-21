import {createBLAKE3} from 'hash-wasm';
const scope=self as unknown as {onmessage:((event:MessageEvent)=>void)|null;postMessage:(value:unknown)=>void};
const DIRECTORY='stara-verbatim-vault';
const CHUNK=1024*1024;
function valid(id:string){if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new Error('Invalid archive identifier.');}
async function directory(){if(!navigator.storage?.getDirectory)throw new Error('This browser cannot keep a local verbatim vault.');return(await navigator.storage.getDirectory()).getDirectoryHandle(DIRECTORY,{create:true});}
async function fingerprint(file:Blob,progress?:(loaded:number)=>void){
 const hash=await createBLAKE3();hash.init();
 for(let at=0;at<file.size;at+=CHUNK){const bytes=new Uint8Array(await file.slice(at,at+CHUNK).arrayBuffer());hash.update(bytes);progress?.(Math.min(at+bytes.length,file.size));}
 return hash.digest('hex');
}
scope.onmessage=async({data})=>{
 let partial=false;
 try{
  if(data.action==='ready'){await createBLAKE3();scope.postMessage({ready:true});return;}
  valid(data.id);const folder=await directory();
  if(data.action==='verify'){
   const file=await(await folder.getFileHandle(data.id+'.source')).getFile();
   const digest=await fingerprint(file,loaded=>scope.postMessage({loaded,total:file.size}));
   scope.postMessage({verified:digest===data.expected,blake3:digest,bytes:file.size});return;
  }
  const file=data.file as Blob;
  if(!file?.size)throw new Error('Choose a nonempty archive.');
  let existing=false;try{await folder.getFileHandle(data.id+'.source');existing=true;}catch(error){if((error as DOMException).name!=='NotFoundError')throw error;}
  if(existing)throw new Error('This archive already exists. Original vault files are never overwritten.');
  const handle=await folder.getFileHandle(data.id+'.source',{create:true});partial=true;scope.postMessage({created:true});
  const hash=await createBLAKE3();hash.init();
  type SyncHandle={write:(bytes:Uint8Array,options:{at:number})=>number;flush:()=>void;close:()=>void};
  const syncFactory=(handle as FileSystemFileHandle&{createSyncAccessHandle?:()=>Promise<SyncHandle>}).createSyncAccessHandle;
  const sync=syncFactory?await syncFactory.call(handle):undefined;
  const writer=sync?undefined:await handle.createWritable();let closed=false;
  try{
   for(let at=0;at<file.size;at+=CHUNK){
    const bytes=new Uint8Array(await file.slice(at,at+CHUNK).arrayBuffer());hash.update(bytes);
    if(sync){if(sync.write(bytes,{at})!==bytes.length)throw new Error('Archive storage is full.');}else await writer!.write(bytes);
    scope.postMessage({loaded:Math.min(at+bytes.length,file.size),total:file.size});
   }
   sync?.flush();if(writer)await writer.close();closed=true;
  }finally{sync?.close();if(writer&&!closed)await writer.abort().catch(()=>{});}
  const blake3=hash.digest('hex'),stored=await handle.getFile();
  if(stored.size!==file.size||await fingerprint(stored)!==blake3)throw new Error('The stored archive did not match the original bytes. Nothing was committed.');
  partial=false;scope.postMessage({blake3,bytes:stored.size,path:DIRECTORY+'/'+data.id+'.source'});
 }catch(cause){
  if(partial)await(await directory()).removeEntry(data.id+'.source').catch(()=>{});
  scope.postMessage({error:cause instanceof Error?cause.message:String(cause)});
 }
};
