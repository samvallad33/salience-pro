// These tests exercise the real owner's candidate selection and context limits.
// No model response is synthesized: generation is deliberately stopped. The
// current local path checks candidates before compiling its smaller voice fence.
// Passing does NOT prove model understanding.
import {beforeEach,afterEach,describe,expect,it,vi} from 'vitest';
import {IDBFactory} from 'fake-indexeddb';
import {readFileSync} from 'node:fs';
import corpus from './fixtures/fictional-life-golden.json';
const capture=vi.hoisted(()=>({generate:vi.fn()}));
vi.mock('../src/lib/web/model',()=>({generate:capture.generate,ready:()=>true,currentModel:()=> 'Qwen context capture',isLocalModel:()=>true,isQuoteMode:()=>false,selectModel:vi.fn()}));
vi.mock('../src/lib/web/qwen',()=>({qwenReady:()=>true}));
type Record=typeof corpus.records[number];
type Case=typeof corpus.cases[number];
let invoke:typeof import('../src/lib/web/owner').invoke;
const stopped='INFERENCE_NOT_RUN_CONTEXT_CAPTURE_ONLY';
beforeEach(async()=>{
 vi.resetModules();capture.generate.mockReset();capture.generate.mockRejectedValue(new Error(stopped));
 vi.stubGlobal('indexedDB',new IDBFactory());vi.stubGlobal('navigator',{});vi.stubGlobal('location',new URL('https://stara.test'));
 vi.stubGlobal('localStorage',{getItem:()=> 'qwen25-15b'});
 vi.stubGlobal('fetch',vi.fn(()=>{throw new Error('Semantic fixture tests must never use network inference.');}));
 const core=await import('../src/lib/web/instant-core/salience_web_core');core.initSync({module:readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm',import.meta.url))});
 invoke=(await import('../src/lib/web/owner')).invoke;
});
afterEach(()=>vi.unstubAllGlobals());
async function seed(records:Record[]){
 const database=await new Promise<IDBDatabase>((resolve,reject)=>{const open=indexedDB.open('stara-browser-memory-v1',1);open.onupgradeneeded=()=>open.result.createObjectStore('state');open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error);});
 await new Promise<void>((resolve,reject)=>{const t=database.transaction('state','readwrite');t.objectStore('state').put({
  memories:records,journal:[],receipts:[],messages:0,prefs:{adult:true,health:true,notify:false,version:'golden-isolated-test'},
 },'owner');t.oncomplete=()=>resolve();t.onerror=()=>reject(t.error);});
 database.close();
}
async function assembled(test:Case){
 const records=corpus.records.filter(record=>Date.parse(record.at)<=Date.parse(test.at));
 await seed(records);
 const selected=(await(await import('../src/lib/web/reflex-packet')).reflexCandidates(records,test.prompt,corpus.person)).records;
 const turn=await invoke<any>('companion_turn',{request:{message:test.prompt,history:[],remember:false,today:test.at.slice(0,10),user:corpus.person}});
 expect(turn.voice_error).toBe(stopped);expect(turn.reply).toBe('');expect(turn.saved).toBeNull();
 const messages=capture.generate.mock.calls[0][0] as {role:string;content:string}[];
 const marker='MEMORY EVIDENCE:';
 const system=messages[0].content;
 expect(system).toContain(marker);
 const fence=system.slice(system.indexOf(marker));
 expect(new TextEncoder().encode(fence).length).toBeLessThan(200);
 const decoded=JSON.parse(fence.slice(marker.length));
 const evidence=(Array.isArray(decoded)?decoded:[]) as {id:string;quote:string}[];
 if(!Array.isArray(decoded))expect(decoded.identity).toContain('ask which person');
 expect(evidence.length).toBeLessThanOrEqual(2);
 for(const row of evidence){const source=records.find(record=>record.id===row.id);expect(source).toBeDefined();expect(source!.text).toContain(row.quote);}
 expect(selected.length).toBeLessThanOrEqual(32);
 expect(messages.reduce((n,m)=>n+new TextEncoder().encode(m.content).length+32,32)).toBeLessThanOrEqual(3496);
 for(const chosen of selected){const original=records.find(r=>r.id===chosen.id);expect(original).toBeDefined();expect(chosen.content).toBe(original!.text);expect(chosen.tags).toEqual(original!.tags);}
 const after=await invoke<any>('memory_export');expect(after.receipts).toEqual([]);expect(after.journal).toEqual([]);
 expect(after.memories).toHaveLength(records.length);
 expect(fetch).not.toHaveBeenCalled();
 return {selected,messages};
}
describe('handwritten fictional-life candidate selection (no LLM quality claim)',()=>{
 for(const test of corpus.cases){
  const check=test.expectedFailure?it.fails:it;
  check(`${test.id}: ${test.expectedFailure?'known unsupported semantics':'bounded verbatim context'}; expected model decision=${test.expectedRecall}`,async()=>{
   const {selected}=await assembled(test);const ids=selected.map(m=>m.id);
   for(const id of test.expectedRelevantIds)expect(ids,`${test.id} must offer this actual source record to the packet compiler`).toContain(id);
   for(const id of test.expectedExcludedIds)expect(ids,`${test.id} must exclude retired or out-of-scope records`).not.toContain(id);
  });
 }
 it('has at least 30 handwritten cases, spans years, and includes explicit no-gold/unsupported expectations',()=>{
  expect(corpus.fictional).toBe(true);expect(corpus.cases.length).toBeGreaterThanOrEqual(30);
  expect(corpus.records.some(r=>r.at.startsWith('2019'))).toBe(true);expect(corpus.records.some(r=>r.at.startsWith('2026'))).toBe(true);
  expect(corpus.cases.filter(c=>c.expectedRecall==='none').length).toBeGreaterThanOrEqual(8);
  expect(corpus.cases.filter(c=>c.expectedFailure).length).toBeGreaterThanOrEqual(1);
  expect(new Set(corpus.records.map(r=>r.id)).size).toBe(corpus.records.length);
  expect(new Set(corpus.records.map(r=>r.messageId)).size).toBe(corpus.records.length);
 });
});
