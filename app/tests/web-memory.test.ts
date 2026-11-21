import {beforeEach,describe,expect,it,vi} from 'vitest';
import {IDBFactory} from 'fake-indexeddb';
let invoke:typeof import('../src/lib/web/owner').invoke;
beforeEach(async()=>{
 vi.resetModules();vi.stubGlobal('localStorage',{getItem:()=> 'hosted'});vi.stubGlobal('indexedDB',new IDBFactory());vi.stubGlobal('navigator',{});vi.stubGlobal('location',new URL('https://stara.test'));
 invoke=(await import('../src/lib/web/owner')).invoke;
 await invoke('prefs_set',{request:{adult:true,health:false}});
});
function answer(value:unknown){vi.stubGlobal('fetch',vi.fn(async()=>Response.json({text:JSON.stringify(value)})));}
const call=(message:string,remember=true)=>invoke<any>('companion_turn',{request:{message,history:[],today:'2026-11-05',remember}});
describe('browser memory records and actual recall effects',()=>{
 it('persists a memory across new chats, records a linked raise, and undoes that exact receipt',async()=>{
  answer({reply:'I’ll keep that in mind.',memory:'The user’s sister Mia is easily frightened.',kind:'fact',tags:['person:Mia','fear:easily-frightened'],health:false,came_back:[]});
  const first=await call('My little sister Mia gets scared really easily.');
  expect(first.saved.id).toMatch(/^mem-[0-9a-f]{16}$/);
  answer({reply:'Would Mia enjoy a gentler Halloween plan? You mentioned she gets scared easily.',memory:'The user plans to take Mia to a haunted house.',kind:'event',tags:['person:Mia'],health:false,came_back:[{id:first.saved.id,reason:'The haunted house could frighten Mia.'}]});
  const second=await call('Taking Mia to a haunted house on Saturday!');
  expect(second.came_back[0].memory_id).toBe(first.saved.id);
  const rows=await invoke<any>('rsb_receipts');
  expect(rows.receipts[0].trigger_id).toBe(second.saved.id);
  expect(rows.receipts[0].old_score).toBe(1);
  expect(rows.receipts[0].new_score).toBe(1.5);
  expect((await invoke<any>('owner_memory',{request:{id:second.saved.id}})).content).toContain('haunted house');
  await invoke('rsb_undo',{request:{id:rows.receipts[0].receipt_id}});
  expect((await invoke<any>('owner_memory',{request:{id:first.saved.id}})).importance).toBe(1);
 });
 it('never creates a gold event for an invented memory ID',async()=>{
  answer({reply:'Hello.',memory:'',kind:'note',tags:[],health:false,came_back:[{id:'mem-0000000000000000',reason:'Invented'}]});
  const result=await call('Hello');expect(result.came_back).toEqual([]);expect((await invoke<any>('rsb_receipts')).receipts).toEqual([]);
 });
 it('off the record leaves saved memories and receipts unchanged',async()=>{
  answer({reply:'Hello.',memory:'A private fact.',kind:'fact',tags:['person:Sam'],health:false,came_back:[]});
  const result=await call('This is private.',false);expect(result.saved).toBeNull();expect((await invoke<any>('memories_field')).total).toBe(0);expect((await invoke<any>('rsb_receipts')).receipts).toEqual([]);
 });
 it('does not save anything when the hosted AI request fails',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({error:'Daily free limit reached'},{status:429})));
  await expect(call('A fact')).rejects.toThrow('Daily free limit');expect((await invoke<any>('memories_field')).total).toBe(0);
 });
 it.each([['short','1-2'],['balanced','2-4'],['detailed','5-8']])('sends names, %s reply length, tone and avoided topics to the model',(length,sentences)=>{
  answer({reply:'Understood.',memory:'',kind:'note',tags:[],health:false,came_back:[]});
  return invoke('companion_turn',{request:{message:'Hello',companion:'Nova',user:'Taylor',tone:'calm',length,avoid:['work on weekends']}}).then(()=>{
   const calls=vi.mocked(fetch).mock.calls;
   const request=calls.find(([url])=>url==='/api/generate');
   const system=JSON.parse(String(request?.[1]?.body)).messages[0].content;
   expect(system).toContain('You are Nova');expect(system).toContain('Call the user Taylor');
   expect(system).toContain('Tone: calm');expect(system).toContain(sentences);expect(system).toContain('work on weekends');
  });
 });
 it('exports actual saved memories and receipts without account secrets',async()=>{
  answer({reply:'Noted.',memory:'Taylor loves quiet walks.',kind:'fact',tags:['person:Taylor'],health:false,came_back:[]});
  const saved=await call('I love quiet walks.');
  const copy=await invoke<any>('memory_export');
  expect(copy.memories[0]).toMatchObject({id:saved.saved.id,content:'I love quiet walks.'});
  expect(copy.journal).toHaveLength(1);expect(copy).not.toHaveProperty('license');expect(copy).not.toHaveProperty('key');
  expect((await invoke<any>('memories_field')).total).toBe(1);
 });
 it('keeps the original words when an AI summary invents a new person',async()=>{
  answer({reply:'I understand.',memory:"My friend Emma’s little sister Mia gets scared easily.",kind:'fact',tags:['exact person:Mia'],health:false,came_back:[]});
  const message='My little sister Mia gets scared really easily.';
  const result=await call(message);
  expect(result.saved.memory).toBe(message);expect(result.saved.tags).toContain('person:Mia');
  expect((await invoke<any>('owner_memory',{request:{id:result.saved.id}})).content).not.toContain('Emma');
 });
 it('never drops a real personal fact to "nothing to remember" if the LLM returns an empty memory field',async()=>{
  answer({reply:'Got it, keeping quiet spaces in mind for Elena. Does she prefer small dinners instead?',memory:'',kind:'note',tags:[],health:false,came_back:[]});
  const first=await call('My best friend Elena hates surprise parties in loud, crowded places.');
  expect(first.saved).not.toBeNull();
  expect(first.saved.memory).toContain('Elena');
  expect(first.saved.tags).toContain('person:Elena');
  await invoke('prefs_set',{request:{adult:true,health:true}});
  answer({reply:'That sounds intense for Elena. What helps her feel safest when you hang out?',memory:'',kind:'note',tags:[],health:false,came_back:[]});
  const second=await call('My best friend Elena gets severe panic attacks when surprised in loud, crowded places.');
  expect(second.saved).not.toBeNull();
  expect(second.saved.memory).toContain('Elena');
  expect(second.saved.tags).toContain('person:Elena');
 });
});
