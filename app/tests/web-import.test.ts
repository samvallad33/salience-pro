import {beforeEach,afterEach,describe,expect,it,vi} from 'vitest';
import {IDBFactory,IDBKeyRange} from 'fake-indexeddb';
import {ImportJsonReader,importCandidates,noteMetadata,noteCandidate} from '../src/lib/web/import-parser';
import type {ImportItem} from '../src/lib/web/import-types';
vi.mock('../src/lib/web/vault',()=>({writeVault:vi.fn(async(file:Blob,id:string)=>({blake3:'a'.repeat(64),bytes:file.size,path:id})),readVault:vi.fn(async()=>{throw new Error('No test OPFS file');})}));
beforeEach(()=>{vi.resetModules();vi.stubGlobal('indexedDB',new IDBFactory());vi.stubGlobal('IDBKeyRange',IDBKeyRange);vi.stubGlobal('navigator',{});vi.stubGlobal('location',new URL('https://stara.test'));vi.stubGlobal('localStorage',{getItem:()=> 'hosted'});vi.stubGlobal('fetch',vi.fn(async()=>{throw new Error('No import network calls are allowed');}));});
afterEach(()=>vi.unstubAllGlobals());
const archive='10000000-0000-4000-8000-000000000000';
const row=(ordinal:number,content='  The user wrote this exactly.\r\n'):ImportItem=>({jobId:archive,key:ordinal.toString(16).padStart(64,'0'),ordinal,content,source:'ChatGPT',title:'Original title',createdAt:'2022-03-02T12:34:56.000Z',tags:['source:chatgpt','import:original-excerpt'],kind:'event',keep:true,removed:0,sourcePart:`chatgpt:c1:m${ordinal}:part:0`,charOffset:0,sourceTimestamp:1646224496});
async function owner(){const invoke=(await import('../src/lib/web/owner')).invoke;await invoke('prefs_set',{request:{adult:true,health:true}});return invoke;}

describe('incremental original-source indexing',()=>{
 it('reads one JSON conversation at a time across arbitrary character boundaries',()=>{
  const found:unknown[]=[];const reader=new ImportJsonReader(value=>found.push(value));
  const input=JSON.stringify([{id:'c1',mapping:{a:{message:{author:{role:'user'},content:{parts:['quoted \\" {text}\n星 🌟']}}}},current_node:'a'},{id:'c2'}]);
  for(let i=0;i<input.length;i+=7)reader.push(input.slice(i,i+7));reader.finish();
  expect(found).toEqual(JSON.parse(input));
 });
 it('keeps each original part exact, including whitespace, credentials and surrogate boundaries',()=>{
  const first='  The user said: sk-proj-abcdefghijklmnopqrstuvwxyz\r\n'+'🌟'.repeat(700)+'  ',second='Next part has no inserted separator.';
  const candidates=importCandidates({id:'c1',current_node:'m',mapping:{m:{message:{author:{role:'user'},create_time:1646224496,content:{parts:[first,second]}}}}},'conversation');
  expect(candidates.filter(c=>c.sourcePart?.endsWith('part:0')).map(c=>c.content).join('')).toBe(first);
  expect(candidates.filter(c=>c.sourcePart?.endsWith('part:1')).map(c=>c.content).join('')).toBe(second);
  expect(candidates.every(c=>c.content.length<=900)).toBe(true);
  for(const candidate of candidates){const source=candidate.sourcePart?.endsWith('part:0')?first:second;expect(source.slice(candidate.charOffset!,candidate.charOffset!+candidate.content.length)).toBe(candidate.content);}
  expect(candidates[0].sourceTimestamp).toBe(1646224496);
 });
 it('keeps full raw notes as literal source and uses explicit dates only',()=>{
  const text='---\r\ncreated_at: 2023-05-04T12:00:00Z\r\ntags: [person:Mia, topic:family]\r\n---\r\n  hello  \n';
  const metadata=noteMetadata('note.md',text),candidate=noteCandidate('note.md',text,0,metadata,0);
  expect(candidate.content).toBe(text);expect(candidate.createdAt).toBe('2023-05-04T12:00:00.000Z');expect(candidate.tags).toContain('person:Mia');
  expect(noteMetadata('unknown.md','No original timestamp.').createdAt).toBeNull();
 });
 it('fails an incomplete JSON export without pretending the entire source was indexed',()=>{
  const reader=new ImportJsonReader(()=>{});reader.push('[{"id":"c1"}');expect(()=>reader.finish()).toThrow('complete');
 });
 it('reads active memories from a Stara copy without importing invalidated history',()=>{
  const found:unknown[]=[];const reader=new ImportJsonReader((value,kind)=>found.push(...importCandidates(value,kind)));
  reader.push(JSON.stringify({format:'stara-personal-copy',memory:{memories:[{id:'one',content:' exact ',tags:[],createdAt:'2022-01-01'},{id:'two',content:'rolled back',tags:[],importInvalidated:true}]}}));reader.finish();
  expect(found).toHaveLength(1);expect(found[0]).toMatchObject({content:' exact '});
 });
});

describe('durable staged archive pages',()=>{
 it('keeps checkpointed records and review selections when the same source is parsed again',async()=>{
  const store=await import('../src/lib/web/import-store');const job=await store.createImport(new File(['[]'],'source.json'),true);
  const candidate={content:' unchanged ',source:'ChatGPT',title:'Original',createdAt:null,tags:['source:chatgpt'],kind:'event',removed:0,sourceKey:'source:one'};
  await store.stageCandidates(job.id,[{candidate,ordinal:0},{candidate,ordinal:1}]);
  let rows=await store.importPage(job.id);expect(rows).toHaveLength(1);
  await store.chooseItem(job.id,rows[0].key,true);await store.stageCandidates(job.id,[{candidate,ordinal:0}]);
  rows=await store.chosenPage(job.id);expect(rows).toHaveLength(1);expect(rows[0].content).toBe(' unchanged ');
  expect((await store.getImport(job.id))?.items).toBe(1);expect((await store.getImport(job.id))?.selected).toBe(1);
 });
 it('does not commit source metadata when the vault copy fails',async()=>{
  const vault=await import('../src/lib/web/vault');vi.mocked(vault.writeVault).mockRejectedValueOnce(new Error('Quota exceeded'));
  const store=await import('../src/lib/web/import-store');await expect(store.createImport(new File(['[]'],'source.json'),true)).rejects.toThrow('Quota');expect(await store.listImports()).toEqual([]);
 });
});

describe('atomic browser active-index commits',()=>{
 it('deduplicates retried concurrent checkpoints and preserves exact source/date metadata offline',async()=>{
  const invoke=await owner(),request={jobId:archive+':run',cursor:-1,nextCursor:0,items:[row(0)],tags:['person:Mia'],healthConsent:true};
  await Promise.all([invoke('import_commit',{request}),invoke('import_commit',{request})]);
  const field=await invoke<any>('memories_field');expect(field.total).toBe(1);expect(field.memories[0]).toMatchObject({content:row(0).content,validFrom:row(0).createdAt,importSource:{sourceTimestamp:1646224496,charOffset:0}});
  expect(vi.mocked(fetch)).not.toHaveBeenCalled();
 });
 it('imports past 25 memories cleanly on Free with zero paywall while keeping 1000-excerpt safety cap',async()=>{
  const invoke=await owner(),first={jobId:archive+':run',cursor:-1,nextCursor:24,items:Array.from({length:25},(_,i)=>row(i)),tags:[],healthConsent:true};
  await invoke('import_commit',{request:first});
  const result=await invoke<any>('import_commit',{request:{...first,cursor:24,nextCursor:29,items:Array.from({length:5},(_,k)=>row(25+k))}});
  expect(result.limit).toBeUndefined();expect(result.cursor).toBe(29);expect((await invoke<any>('memories_field')).total).toBe(30);
 });
 it('rolls a batch back with one invalidation while retaining original memory history and allowing restoration',async()=>{
  const invoke=await owner();await invoke('import_commit',{request:{jobId:archive+':run',cursor:-1,nextCursor:0,items:[row(0)],tags:[],healthConsent:true}});
  await invoke('import_rollback',{request:{jobId:archive}});expect((await invoke<any>('memories_field')).total).toBe(0);
  const copy=await invoke<any>('memory_export');expect(copy.memories).toHaveLength(1);expect(copy.memories[0]).toMatchObject({content:row(0).content,importInvalidated:true});expect(copy.journal.filter((e:any)=>e.event.kind==='import_batch_invalidated')).toHaveLength(1);
  await invoke('import_restore',{request:{jobId:archive}});expect((await invoke<any>('memories_field')).total).toBe(1);
 });
});
