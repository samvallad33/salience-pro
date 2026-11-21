import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {IDBFactory} from 'fake-indexeddb';
let files:Map<string,Blob>;
beforeEach(()=>{
 vi.resetModules();files=new Map();vi.stubGlobal('indexedDB',new IDBFactory());
 const folder={getDirectoryHandle:async()=>folder,getFileHandle:async(name:string,options?:{create?:boolean})=>{
  if(!options?.create&&!files.has(name))throw new DOMException('Missing','NotFoundError');
  return {getFile:async()=>files.get(name)!,createWritable:async()=>{
   const chunks:Uint8Array[]=[];return {write:async(chunk:Uint8Array)=>chunks.push(chunk.slice()),close:async()=>files.set(name,new Blob(chunks as BlobPart[])),abort:async()=>files.delete(name)};
  }};
 },removeEntry:async(name:string)=>{files.delete(name);}};
 vi.stubGlobal('navigator',{storage:{getDirectory:async()=>folder,estimate:async()=>({quota:5e9,usage:0})}});
 const values=new Map();vi.stubGlobal('localStorage',{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value)});
});
afterEach(()=>vi.unstubAllGlobals());
function gguf(name='my-model.gguf'){
 const bytes=new Uint8Array(64),view=new DataView(bytes.buffer);view.setUint32(0,0x46554747,true);view.setUint32(4,3,true);view.setBigUint64(8,1n,true);
 return new File([bytes],name);
}
it('lists Qwen and the pinned DeepSeek download without starting any download',async()=>{
 const network=vi.fn();vi.stubGlobal('fetch',network);
 const {listLocalModels}=await import('../src/lib/web/model-library');const models=await listLocalModels();
 expect(models.map(m=>m.id)).toEqual(['qwen25-15b','deepseek-r1-15b','qwen25-05b','smollm2-135m','qwen3-06b']);
 expect(models[1].url).toContain('9cc28b17e86fa2415fcb070f8ee5ec27c965aa61');expect(network).not.toHaveBeenCalled();
});
it('rejects wrong files and empty model containers before copying anything',async()=>{
 const {addLocalModel}=await import('../src/lib/web/model-library');
 await expect(addLocalModel(new File(['not weights'],'notes.txt'))).rejects.toThrow('GGUF');
 const empty=new Uint8Array(32);new DataView(empty.buffer).setUint32(0,0x46554747,true);new DataView(empty.buffer).setUint32(4,3,true);
 await expect(addLocalModel(new File([empty],'empty.gguf'))).rejects.toThrow('tensors');expect(files.size).toBe(0);
});
it('copies a local model without uploading it, reopens it after reload, and removes only model bytes',async()=>{
 const network=vi.fn();vi.stubGlobal('fetch',network);localStorage.setItem('vestige.chats','unchanged');
 const {addLocalModel,customModelFile}=await import('../src/lib/web/model-library');
 const added=await addLocalModel(gguf());expect((await customModelFile(added)).size).toBe(64);expect(network).not.toHaveBeenCalled();
 vi.resetModules();const reopened=await import('../src/lib/web/model-library');
 expect((await reopened.listLocalModels()).find(m=>m.id===added.id)).toMatchObject({custom:true,bytes:64});
 await reopened.removeLocalModel(added);expect(files.size).toBe(0);expect(localStorage.getItem('vestige.chats')).toBe('unchanged');
});
it('cancels a local copy without leaving a selectable half-file',async()=>{
 const {addLocalModel,listLocalModels}=await import('../src/lib/web/model-library');const abort=new AbortController();abort.abort();
 await expect(addLocalModel(gguf(),undefined,abort.signal)).rejects.toThrow('cancelled');
 expect(files.size).toBe(0);expect((await listLocalModels()).filter(model=>model.custom)).toEqual([]);
});
