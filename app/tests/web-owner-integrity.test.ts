import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {IDBFactory} from 'fake-indexeddb';
import {changes} from '../src/lib/rsb';
import {readFileSync} from 'node:fs';
const provider=vi.hoisted(()=>({local:false,generate:vi.fn()}));
vi.mock('../src/lib/web/model',()=>({generate:provider.generate,ready:()=>true,currentModel:()=>provider.local?'Qwen test':'hosted test',isLocalModel:()=>provider.local,isQuoteMode:()=>false,selectModel:vi.fn()}));
vi.mock('../src/lib/web/qwen',()=>({qwenReady:()=>true}));
let invoke:typeof import('../src/lib/web/owner').invoke;
const reply=(memory='',tags:string[]=[],came_back:{id:string;reason:string}[]=[])=>({reply:'Understood.',memory,kind:'fact',tags,health:false,came_back});
const call=(message='A fictional fact.',history:{role:'user'|'assistant';text:string}[]=[])=>invoke<any>('companion_turn',{request:{message,history,remember:true}});
beforeEach(async()=>{
 vi.resetModules();provider.local=false;provider.generate.mockReset();
 vi.stubGlobal('localStorage',{getItem:()=> 'qwen25-15b'});
 vi.stubGlobal('indexedDB',new IDBFactory());vi.stubGlobal('navigator',{});vi.stubGlobal('location',new URL('https://stara.test'));
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({available:false})));
 const core=await import('../src/lib/web/instant-core/salience_web_core');core.initSync({module:readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm',import.meta.url))});
 invoke=(await import('../src/lib/web/owner')).invoke;await invoke('prefs_set',{request:{adult:true,health:false}});
});
afterEach(()=>vi.unstubAllGlobals());
async function journalIsIntact(){
 const copy=await invoke<any>('memory_export');let previous='genesis';
 for(const entry of copy.journal){
  expect(entry.previous).toBe(previous);
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(previous+'\n'+JSON.stringify(entry.event)));
  previous=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');expect(entry.digest).toBe(previous);
 }
 return copy;
}
it('keeps historical memory snapshots and real receipts intact through recall, correction and Undo',async()=>{
 provider.generate.mockResolvedValueOnce(JSON.stringify(reply('Mia is easily frightened.',['person:Mia'])));
 const first=await call('Mia is easily frightened.');
 provider.generate.mockResolvedValueOnce(JSON.stringify(reply('Mia has a Halloween plan.',['person:Mia'],[{id:first.saved.id,reason:'A haunted house could frighten Mia.'}])));
 const recalled=await call('Mia has a Halloween plan.');
 const correction=await invoke<any>('memory_correct',{request:{id:first.saved.id,content:'Mia dislikes loud surprises.'}});
 const copy=await journalIsIntact();
 expect(copy.receipts.find((r:any)=>r.receipt_id===correction.receiptId)).toMatchObject({operation:'correction',supersedes:first.saved.id});
 expect(changes(copy.receipts)).toHaveLength(1);
 expect((await invoke<any>('owner_memory',{request:{id:first.saved.id}})).content).toBe('Mia is easily frightened.');
 expect((await invoke<any>('memories_field')).memories.map((m:any)=>m.id)).not.toContain(first.saved.id);
 await invoke('rsb_undo',{request:{id:recalled.came_back[0].receipt_id}});
 expect((await invoke<any>('owner_memory',{request:{id:correction.nodeId}})).importance).toBeLessThan(recalled.came_back[0].new_score);
 await journalIsIntact();
});
it('versions tag removal and can undo an edit without fabricating a recall event',async()=>{
 provider.generate.mockResolvedValueOnce(JSON.stringify(reply('Mia prefers quiet walks.',['person:Mia','place:Park'])));
 const first=await call('Mia prefers quiet walks in the Park.');
 const untag=await invoke<any>('memory_untag',{request:{id:first.saved.id,tag:'place:Park'}});
 expect(untag.nodeId).not.toBe(first.saved.id);
 expect((await invoke<any>('owner_memory',{request:{id:first.saved.id}})).tags).toContain('place:Park');
 expect(await invoke('universe_topics')).not.toHaveProperty('place:Park');
 const copy=await journalIsIntact();expect(changes(copy.receipts)).toEqual([]);
 await invoke('rsb_undo',{request:{id:copy.receipts[0].receipt_id}});
 expect((await invoke<any>('memories_field')).memories[0].tags).toContain('place:Park');
 expect((await invoke<any>('plan_status')).memories).toBe(1);await journalIsIntact();
});
it('rejects malformed model output before counting a turn or persisting a memory',async()=>{
 provider.generate.mockResolvedValue(JSON.stringify({...reply('A medical fact.'),health:'false'}));
 await expect(call()).rejects.toThrow('valid reply');
 expect((await invoke<any>('plan_status')).messagesUsed).toBe(0);
 expect((await invoke<any>('memories_field')).total).toBe(0);
});
it('preserves the actual message when a small model invents a numeric or written age',async()=>{
 for(const age of ['5-year-old','five-year-old']){
  provider.generate.mockResolvedValueOnce(JSON.stringify(reply(`Mia is a ${age} girl who gets scared.`,['person:Mia'])));
  const message='My little sister Mia gets scared really easily.';
  const result=await call(message);expect(result.saved.memory).toBe(message);
 }
});
it('finds a relevant older memory and bounds the local prompt without truncating facts',async()=>{
 provider.generate.mockResolvedValueOnce(JSON.stringify(reply('Mia is easily frightened.',['person:Mia'])));
 const first=await call('Mia is easily frightened.');
 for(let i=0;i<24;i++){const fact='An unrelated fact '+i+': '+'界'.repeat(500);provider.generate.mockResolvedValueOnce(JSON.stringify(reply(fact,['person:Someone'+i])));await call(fact);}
 provider.local=true;provider.generate.mockResolvedValueOnce(JSON.stringify({reply:'Understood.'}));
 await call('Taking Mia to a haunted house.',[{role:'user',text:'Long history: '+'界'.repeat(2000)}]);
 const messages=provider.generate.mock.calls.at(-1)![0] as {role:string;content:string}[];
 const cost=messages.reduce((n,m)=>n+new TextEncoder().encode(m.content).length+32,32);
 expect(cost).toBeLessThanOrEqual(3496);
 expect(messages[0].content).toContain(first.saved.id);
 expect(messages[0].content).toContain('Mia is easily frightened.');
 expect(messages.at(-1)?.content).toBe('Taking Mia to a haunted house.');
},15_000);
it('refuses overlong local input before inference rather than silently dropping words',async()=>{
 provider.local=true;
 await expect(call('界'.repeat(1500))).rejects.toThrow('on-device context');
 expect(provider.generate).not.toHaveBeenCalled();expect((await invoke<any>('plan_status')).messagesUsed).toBe(0);
});
it('keeps a complete relevant source in Qwen3’s smaller context',async()=>{
 provider.generate.mockResolvedValueOnce(JSON.stringify(reply('Mia is easily frightened.',['person:Mia'])));
 const first=await call('Mia is easily frightened.');
 const {saveSelectedModel,BUILTIN_MODELS}=await import('../src/lib/web/local-model');saveSelectedModel(BUILTIN_MODELS[4]);
 const core=await import('../src/lib/web/instant-core/salience_web_core');core.initSync({module:(await import('node:fs')).readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm',import.meta.url))});
 provider.local=true;provider.generate.mockRejectedValueOnce(new Error('CONTEXT_ONLY'));
 expect((await call('Taking Mia to a haunted house.')).voice_error).toBe('CONTEXT_ONLY');
 const messages=provider.generate.mock.calls.at(-1)![0] as {role:string;content:string}[];
 expect(messages[0].content).toContain('MEMORY EVIDENCE');
 expect(messages[0].content).toContain('Mia is easily frightened.');
 expect(messages.reduce((n,m)=>n+new TextEncoder().encode(m.content).length+32,32)).toBeLessThanOrEqual(1536);
});
it('does not wait for a stalled billing service before local Free inference',async()=>{
 provider.local=true;vi.stubGlobal('fetch',vi.fn(()=>new Promise(()=>{})));
 provider.generate.mockResolvedValueOnce(JSON.stringify({reply:'Understood.'}));
 await expect(call('Hello')).resolves.toHaveProperty('reply','Understood.');
 expect(fetch).not.toHaveBeenCalled();
});
it('opens only the existing fixed support destinations',async()=>{
 const assign=vi.fn();vi.stubGlobal('location',{origin:'https://stara.test',assign});
 await invoke('help_open',{request:{which:'world'}});
 expect(assign).toHaveBeenCalledWith('https://findahelpline.com/');
 await expect(invoke('help_open',{request:{which:'https://example.test'}})).rejects.toThrow('not one the app opens');
 expect(assign).toHaveBeenCalledTimes(1);
});
it('blocks 8B tag bleed and ungrounded RSB recall across unrelated turns (Starbucks 405 regression)',async()=>{
 provider.generate.mockResolvedValueOnce(JSON.stringify(reply('My dad leaves annoying three minute voicemails about tire pressure.',['habit:voicemails','person:dad'])));
 const t1=await call('My dad always leaves these annoying three minuet voicemails asking if i checked my tire pressure');
 provider.generate.mockResolvedValueOnce(JSON.stringify(reply('The traffic on the 405 was brutal today just grabbing iced coffee',['place:405','habit:voicemails'],[{id:t1.saved.id,reason:'similar frustration'}])));
 const t2=await call('The traffic on the 405 was brutal today just grabbing iced coffee');
 expect(t2.saved.tags).not.toContain('habit:voicemails');
 expect(t2.saved.tags).toContain('place:405');
 expect(t2.came_back).toEqual([]);
});
