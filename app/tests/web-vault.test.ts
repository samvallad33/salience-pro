import {beforeEach,afterEach,expect,it,vi} from 'vitest';
let files:Map<string,Blob>,messages:any[],scope:{postMessage:(v:unknown)=>void;onmessage?:(e:any)=>Promise<void>};
const id='12345678-1234-1234-1234-123456789abc';
beforeEach(async()=>{
 vi.resetModules();files=new Map();messages=[];scope={postMessage:value=>messages.push(value)};
 const folder={getDirectoryHandle:async()=>folder,removeEntry:async(name:string)=>files.delete(name),getFileHandle:async(name:string,options?:{create?:boolean})=>{
  if(!files.has(name)){if(!options?.create)throw new DOMException('Missing','NotFoundError');files.set(name,new Blob());}
  return {getFile:async()=>files.get(name),createWritable:async()=>{const parts:Uint8Array[]=[];return {write:async(value:Uint8Array)=>{parts.push(value.slice());},close:async()=>{files.set(name,new Blob(parts as BlobPart[]));},abort:async()=>{files.delete(name);}};}};
 }};
 vi.stubGlobal('navigator',{storage:{getDirectory:async()=>folder}});vi.stubGlobal('self',scope);
 await import('../src/lib/web/vault-worker');
});
afterEach(()=>vi.unstubAllGlobals());
it('stores the exact source bytes and emits the standard BLAKE3 fingerprint',async()=>{
 await scope.onmessage!({data:{action:'write',id,file:new Blob(['abc'])}});
 expect(messages.at(-1)).toMatchObject({bytes:3,blake3:'6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85'});
 expect(await files.get(id+'.source')!.text()).toBe('abc');
});
it('never normalizes line endings, whitespace, Unicode or JSON escaping',async()=>{
 const original='  café cafe\u0301 🫶\r\n\t{"quote":"a\\nb", "space": "  "}\r\n'.repeat(60000);
 const file=new Blob([original]);await scope.onmessage!({data:{action:'write',id,file}});
 expect(await files.get(id+'.source')!.text()).toBe(original);
 const result=messages.at(-1);expect(result.bytes).toBe(file.size);
 expect(messages.filter(m=>typeof m.loaded==='number').length).toBeGreaterThan(1);
 await scope.onmessage!({data:{action:'verify',id,expected:result.blake3}});expect(messages.at(-1).verified).toBe(true);
 files.set(id+'.source',new Blob([original+'changed']));
 await scope.onmessage!({data:{action:'verify',id,expected:result.blake3}});expect(messages.at(-1).verified).toBe(false);
});
it('refuses to overwrite an already stored original',async()=>{
 files.set(id+'.source',new Blob(['first original']));
 await scope.onmessage!({data:{action:'write',id,file:new Blob(['replacement'])}});
 expect(messages.at(-1).error).toContain('never overwritten');expect(await files.get(id+'.source')!.text()).toBe('first original');
});
