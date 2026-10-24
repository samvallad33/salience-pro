import {describe,it,expect,vi,beforeEach} from 'vitest';
import {memory,receipt,overview} from './fixture-routes';
vi.mock('../src/lib/transport',()=>({reads:{memory:vi.fn(),receipt:vi.fn(),overview:vi.fn(),trace:vi.fn()}}));
import {reads} from '../src/lib/transport';
import {api,MAYA_ID,MAYA_RECEIPT} from '../src/lib/dashboard-adapter';
beforeEach(()=>{
 vi.clearAllMocks();vi.mocked(reads.memory).mockResolvedValue(memory as Awaited<ReturnType<typeof reads.memory>>);
 vi.mocked(reads.receipt).mockResolvedValue(receipt as Awaited<ReturnType<typeof reads.receipt>>);
 vi.mocked(reads.overview).mockResolvedValue(overview as Awaited<ReturnType<typeof reads.overview>>);
});
describe('private read-only dashboard adapter',()=>{
 it('uses exact recorded values without inventing graph links or access times',async()=>{
  const graph=await api.graph();expect(graph.nodes).toHaveLength(1);expect(graph.edges).toEqual([]);
  expect(graph.nodes[0].id).toBe(MAYA_ID);expect(graph.nodes[0].stability).toBe(receipt.new_score);
  expect(graph.nodes[0].lastAccessed).toBeUndefined();expect(graph.nodes[0].createdAt).toBe('');
  expect(reads.memory).toHaveBeenCalledWith(MAYA_ID);expect(reads.receipt).toHaveBeenCalledWith(MAYA_RECEIPT);
 });
 it('refuses a graph for an unrelated memory',async()=>{await expect(api.graph({center_id:'mem-0000000000000002'})).rejects.toThrow('unavailable');});
 it('does not substitute free-text similarity for exact handles',async()=>{
  expect((await api.search(memory.content)).results).toEqual([]);
  expect((await api.search('person:Maya')).results[0].id).toBe(MAYA_ID);
 });
 it('keeps score adjustments separate from generic retrieval receipts',async()=>{
  const history=await api.memoryChangelog();expect(history.events[0].data.receipt_id).toBe(MAYA_RECEIPT);
  await expect(api.receipts.get(MAYA_RECEIPT)).rejects.toThrow('unavailable');
 });
 it('denies every mutation and generic tool bridge before transport',async()=>{
  const denied=[()=>api.memories.promote(MAYA_ID),()=>api.memories.demote(MAYA_ID),()=>api.memories.delete(MAYA_ID),
   ()=>api.memories.suppress(MAYA_ID),()=>api.memories.unsuppress(MAYA_ID),()=>api.backfill({promote:true}),
   ()=>api.tool('permit_approve',{command:'ALLOW ONCE'}),()=>api.tool('smart_ingest',{}),()=>api.dream(),()=>api.consolidate(),
   ()=>api.duplicatesApply('x'),()=>api.memoryPrs.setMode('fast'),()=>api.embeddings.install('x')];
  for(const call of denied)await expect(call()).rejects.toThrow('unavailable');
  expect(reads.memory).not.toHaveBeenCalled();expect(reads.receipt).not.toHaveBeenCalled();expect(reads.overview).not.toHaveBeenCalled();expect(reads.trace).not.toHaveBeenCalled();
 });
});
