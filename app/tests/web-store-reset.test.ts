import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {IDBFactory,IDBObjectStore} from 'fake-indexeddb';
const model=vi.hoisted(()=>({generate:vi.fn()}));
vi.mock('../src/lib/web/model',()=>({generate:model.generate,ready:()=>true,currentModel:()=> 'test voice',isLocalModel:()=>false,isQuoteMode:()=>false,selectModel:vi.fn()}));
let invoke:typeof import('../src/lib/web/owner').invoke;
const ui={'vestige.chats.v2':'{"current":"mia","chats":[]}','vestige.talk.v1':null,'vestige.came.seen.v1':'["eff-old"]'};
const reply=(message:string)=>JSON.stringify({reply:'I hear you.',memory:message,kind:'fact',tags:['person:Mia'],health:false,came_back:[]});
beforeEach(async()=>{
 vi.resetModules();model.generate.mockReset();vi.stubGlobal('indexedDB',new IDBFactory());vi.stubGlobal('navigator',{});vi.stubGlobal('location',new URL('https://stara.test'));vi.stubGlobal('fetch',vi.fn(async()=>Response.json({available:false})));
 invoke=(await import('../src/lib/web/owner')).invoke;await invoke('prefs_set',{request:{adult:true,health:false}});
 model.generate.mockResolvedValue(reply('My sister Mia gets scared easily.'));
 await invoke('companion_turn',{request:{message:'My sister Mia gets scared easily.',remember:true}});
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
it('backs up the complete store and chat UI before resetting, then restores both',async()=>{
 const before=await invoke('memory_export');
 const reset=await invoke<any>('store_reset',{request:{ui}});
 expect(reset.ui['vestige.chats.v2']).toBeNull();expect((await invoke<any>('memories_field')).total).toBe(0);
 // Free tier preserves messagesUsed across store reset so users cannot reset the 50-message Free cap.
 expect((await invoke<any>('plan_status')).messagesUsed).toBe(1);expect(await invoke('prefs_get')).toMatchObject({adult:true,health:false});
 expect(await invoke('store_reset_status')).toEqual({available:true});
 const restored=await invoke<any>('store_restore',{request:{ui:{}}});
 expect(restored.ui).toEqual(ui);expect(await invoke('memory_export')).toEqual(before);expect((await invoke<any>('plan_status')).messagesUsed).toBe(1);
 await invoke('store_restore',{request:{ui}});expect((await invoke<any>('memories_field')).total).toBe(0);
});
it('rolls back the entire swap if any transaction write fails',async()=>{
 const before=await invoke('memory_export'),put=IDBObjectStore.prototype.put;
 vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,value,key){if(key==='revision')throw new DOMException('Quota','QuotaExceededError');return put.call(this,value,key);});
 await expect(invoke('store_reset',{request:{ui}})).rejects.toThrow();
 vi.restoreAllMocks();expect(await invoke('memory_export')).toEqual(before);expect(await invoke('store_reset_status')).toEqual({available:false});
});
it('prevents an in-flight model reply from repopulating the newly reset store',async()=>{
 let finish:(value:string)=>void=()=>{};model.generate.mockImplementation(()=>new Promise<string>(resolve=>finish=resolve));
 const pending=invoke('companion_turn',{request:{message:'Another Mia message.',remember:true}});
 await vi.waitFor(()=>expect(model.generate).toHaveBeenCalledTimes(2));
 await invoke('store_reset',{request:{ui}});finish(reply('Another Mia message.'));
 await expect(pending).rejects.toThrow('store was reset');expect((await invoke<any>('memories_field')).total).toBe(0);
});
