import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {IDBFactory} from 'fake-indexeddb';
import {readFileSync} from 'node:fs';
let invoke:typeof import('../src/lib/web/owner').invoke;
beforeEach(async()=>{
 vi.resetModules();vi.stubGlobal('indexedDB',new IDBFactory());vi.stubGlobal('navigator',{});vi.stubGlobal('location',new URL('https://stara.test'));vi.stubGlobal('localStorage',{getItem:(key:string)=>key==='stara.web.provider'?'quote':key==='stara.web.chat-v2'?'1':null});
 vi.stubGlobal('fetch',vi.fn(()=>{throw new Error('No network in reflex test');}));
 const core=await import('../src/lib/web/instant-core/salience_web_core');core.initSync({module:readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm',import.meta.url))});
 invoke=(await import('../src/lib/web/owner')).invoke;await invoke('prefs_set',{request:{adult:true,health:false}});
});
afterEach(()=>vi.unstubAllGlobals());
const turn=(message:string)=>invoke<any>('companion_turn',{request:{message,remember:true,history:[]}});
it('previews a real source without saving the draft, counting a message or minting receipts',async()=>{
 const first=await turn('My little sister Mia gets scared really easily.');
 const before=await invoke<any>('memory_export'),plan=await invoke<any>('plan_status');
 const networkBeforePreview=vi.mocked(fetch).mock.calls.length;
 const index=await invoke<any>('reflex_index');
 const {matchDraft}=await import('../src/lib/web/reflex-match');
 const matches=await matchDraft(index.records,'Taking Mia to a haunted house.');
 expect(matches).toEqual([expect.objectContaining({id:first.saved.id,entity:'person:Mia',content:'My little sister Mia gets scared really easily.'})]);
 expect(await matchDraft(index.records,'Taking Mia to an acoustic concert.')).toEqual([]);
 expect(await matchDraft(index.records,'Taking Noah to a haunted house.')).toEqual([]);
 expect(vi.mocked(fetch).mock.calls.length).toBe(networkBeforePreview);
 expect(await invoke('memory_export')).toEqual(before);expect(await invoke('plan_status')).toEqual(plan);
 expect((await invoke<any>('reflex_index',{request:{version:index.version}})).records).toBeNull();
 const sent=await turn('Taking Mia to a haunted house.');expect(sent.came_back[0].receipt_id).toMatch(/^eff-/);
 await invoke('rsb_undo',{request:{id:sent.came_back[0].receipt_id}});
 expect((await invoke<any>('owner_memory',{request:{id:first.saved.id}})).importance).toBeLessThan(sent.came_back[0].new_score);
});
it('refreshes the preview index after a correction and preserves explicit ended facts',async()=>{
 const first=await turn('My sister Mia gets scared of haunted houses.');
 const index=await invoke<any>('reflex_index');
 const edited=await invoke<any>('memory_correct',{request:{id:first.saved.id,content:'Mia likes quiet walks.'}});
 const next=await invoke<any>('reflex_index',{request:{version:index.version}});
 expect(next.version).not.toBe(index.version);expect(next.records.map((r:any)=>r.id)).toContain(edited.nodeId);expect(next.records.map((r:any)=>r.id)).not.toContain(first.saved.id);
});
