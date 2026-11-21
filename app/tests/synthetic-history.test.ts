import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {IDBFactory,IDBKeyRange} from 'fake-indexeddb';
import {createBLAKE3} from 'hash-wasm';
import {mkdir,writeFile} from 'node:fs/promises';
import {chatgptJsonChunks,syntheticEvents,DEFAULT_ANCHORS,chatgptConversation,claudeConversation} from '../scripts/synthetic-history';
import {ImportJsonReader,importCandidates} from '../src/lib/web/import-parser';
import type {ImportCandidate,ImportJob} from '../src/lib/web/import-types';
const JOB='31ea119c-9f33-47e1-84ed-fc5077ae1ec1';
beforeEach(()=>{vi.resetModules();vi.stubGlobal('indexedDB',new IDBFactory());vi.stubGlobal('IDBKeyRange',IDBKeyRange);});
afterEach(()=>vi.unstubAllGlobals());
async function store(){return await import('../src/lib/web/import-store');}
async function seedJob(items=0){
 const api=await store();await api.listImports();
 await new Promise<void>((resolve,reject)=>{const opened=indexedDB.open('stara-import-archive-v1');opened.onerror=()=>reject(opened.error);opened.onsuccess=()=>{
  const database=opened.result,transaction=database.transaction('jobs','readwrite');
  transaction.objectStore('jobs').put({id:JOB,name:'SYNTHETIC conversations.json',bytes:1,readBytes:0,phase:'reading',items,selected:0,cursor:-1,saved:0,duplicates:0,removed:0,createdAt:'2026-11-05T08:00:00.000Z',tags:[],healthConsent:true} satisfies ImportJob);
  transaction.oncomplete=()=>{database.close();resolve();};transaction.onerror=()=>reject(transaction.error);
 }});
 return api;
}
function parse(messages:number,piece=127){
 const candidates:ImportCandidate[]=[];const reader=new ImportJsonReader((value,kind)=>candidates.push(...importCandidates(value,kind)));
 for(const chunk of chatgptJsonChunks(messages))for(let at=0;at<chunk.length;at+=piece)reader.push(chunk.slice(at,at+piece));
 reader.finish();return candidates;
}
function eventId(key:string){return key.split(':').find(part=>part.startsWith('syn-bg-')||part.startsWith('syn-anchor-'))!;}
it('keeps the fictional life chronological and incorporates the independent golden anchors exactly',()=>{
 const events=[...syntheticEvents(200)];expect(events).toHaveLength(200);expect(new Set(events.map(event=>event.id)).size).toBe(200);
 expect(events.map(event=>event.at)).toEqual(events.map(event=>event.at).sort());
 for(const anchor of DEFAULT_ANCHORS)expect(events.find(event=>event.id===anchor.id)).toEqual(anchor);
 expect(events.at(0)!.at.startsWith('2019')).toBe(true);expect(events.at(-1)!.at.startsWith('2026')).toBe(true);
});
it('preserves every indexed source character and date across awkward JSON chunk boundaries',()=>{
 const events=[...syntheticEvents(200)],expected=new Map(events.map(event=>[event.id,event]));
 const candidates=parse(200,7),actual=new Map<string,string>();
 for(const candidate of candidates){const id=eventId(candidate.sourceKey);actual.set(id,(actual.get(id)??'')+candidate.content);expect(candidate.createdAt).toBe(expected.get(id)!.at);expect(candidate.tags).toContain('source:chatgpt');}
 expect(actual.size).toBe(200);for(const event of events)expect(actual.get(event.id)).toBe(event.text);
 expect(actual.get('syn-anchor-text-fidelity')).toContain('sk-SYNTHETIC_ONLY');
 expect(actual.get('syn-anchor-text-fidelity')).toContain('Cafe\u0301 and Café');
});
it('preserves both supported chat formats and does not turn synthetic assistant replies into user memories',()=>{
 const events=[...syntheticEvents(100)].slice(0,25),gpt=importCandidates(chatgptConversation(events,0),'conversation'),claude=importCandidates(claudeConversation(events,0),'conversation');
 expect(gpt.map(item=>item.content).join('')).toBe(events.map(event=>event.text).join(''));
 expect(claude.map(item=>item.content).join('')).toBe(events.map(event=>event.text).join(''));
 expect(gpt.some(item=>item.content.includes('What part would you like to carry forward?'))).toBe(false);
});
it('replays a paused parse after module reload without duplicates or losing reviewed choices',async()=>{
 let api=await seedJob();const values=parse(200);const half=Math.floor(values.length/2);
 await api.stageCandidates(JOB,values.slice(0,half).map((candidate,ordinal)=>({candidate,ordinal})));
 const first=(await api.importPage(JOB))[0];await api.chooseItem(JOB,first.key,true);await api.updateImport(JOB,{phase:'paused'});
 vi.resetModules();api=await store();
 for(let at=0;at<values.length;at+=50)await api.stageCandidates(JOB,values.slice(at,at+50).map((candidate,index)=>({candidate,ordinal:at+index})));
 expect((await api.getImport(JOB))?.items).toBe(values.length);expect((await api.getImport(JOB))?.selected).toBe(1);
 expect((await api.chosenPage(JOB))[0].key).toBe(first.key);
 const found=await api.searchImport(JOB,'jump scares');expect(found.items.some(item=>item.content.includes('Mia'))).toBe(true);
});
it('rolls back a whole staging transaction at its capacity boundary',async()=>{
 const api=await seedJob(249_999),values=parse(100).slice(0,2);
 await expect(api.stageCandidates(JOB,values.map((candidate,ordinal)=>({candidate,ordinal})))).rejects.toThrow();
 expect((await api.getImport(JOB))?.items).toBe(249_999);expect(await api.importPage(JOB)).toEqual([]);
});

describe.skipIf(process.env.STARA_HISTORY_STRESS!=='1')('actual50,000-message synthetic archive stress',()=>{
 it('incrementally parses, stages, replays, pages and hashes the full history without rewriting it',async()=>{
  const count=50_000,api=await seedJob();let pending:{candidate:ImportCandidate;ordinal:number}[]=[],ordinal=0,conversationCount=0;
  const reader=new ImportJsonReader((value,kind)=>{conversationCount++;for(const candidate of importCandidates(value,kind))pending.push({candidate,ordinal:ordinal++});});
  const expected=await createBLAKE3();expected.init();for(const event of syntheticEvents(count))expected.update(event.text);
  const started=performance.now();
  for(const chunk of chatgptJsonChunks(count)){reader.push(chunk);while(pending.length>=100)await api.stageCandidates(JOB,pending.splice(0,100));}
  reader.finish();if(pending.length)await api.stageCandidates(JOB,pending.splice(0));
  const job=await api.getImport(JOB);expect(job?.items).toBe(ordinal);expect(ordinal).toBeGreaterThanOrEqual(count);
  const stagedMs=Math.round(performance.now()-started),actual=await createBLAKE3();actual.init();let after=-1,read=0;
  for(;;){const page=await api.importPage(JOB,after,200);if(!page.length)break;for(const item of page){actual.update(item.content);after=item.ordinal;read++;}}
  const actualDigest=actual.digest('hex'),expectedDigest=expected.digest('hex');
  expect(read).toBe(ordinal);expect(actualDigest).toBe(expectedDigest);
  const sample=(await api.importPage(JOB,-1,25));await api.chooseItem(JOB,sample[0].key,true);await api.updateImport(JOB,{phase:'paused'});
  // A fresh parser replays the immutable source; existing stable keys are not overwritten.
  let replayOrdinal=0,replayed=0;pending=[];
  const replay=new ImportJsonReader((value,kind)=>{if(replayed++>=20)return;for(const candidate of importCandidates(value,kind))pending.push({candidate,ordinal:replayOrdinal++});});
  for(const chunk of chatgptJsonChunks(count)){if(replayed>=20)break;replay.push(chunk);}
  for(let at=0;at<pending.length;at+=100)await api.stageCandidates(JOB,pending.slice(at,at+100));
  expect((await api.getImport(JOB))?.items).toBe(ordinal);expect((await api.getImport(JOB))?.selected).toBe(1);
  const result={synthetic:true,humanMessages:count,conversationCount,indexedExcerpts:ordinal,stagedMs,totalMs:Math.round(performance.now()-started),verbatimBLAKE3:actualDigest,scope:'Import preservation and staging; not an LLM recall-quality result'};
  const folder=new URL('../../.test-tmp/synthetic-history/',import.meta.url);await mkdir(folder,{recursive:true});
  await writeFile(new URL('stress-result.json',folder),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result));
 },300_000);
});
