import {reads} from './transport';
import type {api as upstreamApi} from '../../../packages/vestige-dashboard/src/lib/stores/api';
import {projectMemory,projectGraph} from './visual-projection';
export type * from '../../../packages/vestige-dashboard/src/lib/stores/api';
export {receiptBackfill} from '../../../packages/vestige-dashboard/src/lib/stores/api';
export const unavailable = async ():Promise<never> => {throw new Error('This operation or metric is unavailable in the read-only recorded Maya fixture');};
const denyUrl = ():never=>{throw new Error('Export is unavailable in this read-only checkpoint');};
export const MAYA_ID='mem-0000000000000001';
export const MAYA_RECEIPT='eff-0000000000000017';
async function snapshot(){return Promise.all([reads.memory(MAYA_ID),reads.receipt(MAYA_RECEIPT)]);}
// Explicit compatibility surface. Unsupported methods terminate here, before
// transport. Never spread the upstream API (it includes mutation endpoints).
export const api:typeof upstreamApi = {
 memories:{
  list:async(params={})=>{const [m,r]=await snapshot();const memory=projectMemory(m,r);
    const matches=(!params.node_type||params.node_type===memory.nodeType)&&(!params.handle||[m.id,...memory.tags].includes(params.handle));
    const memories=matches?[memory]:[];return {total:memories.length,returned:memories.length,memories};},
  find:async(handle,limit)=>api.memories.list({handle,limit:String(limit??200)}),
  get:async(id)=>projectMemory(await reads.memory(id),await reads.receipt(MAYA_RECEIPT)),
  delete:unavailable,promote:unavailable,demote:unavailable,suppress:unavailable,unsuppress:unavailable,
 },
 graph:async(params)=>{const [m,r]=await snapshot();if(params?.center_id && params.center_id!==m.id)return unavailable();return projectGraph(m,r);},
 search:async(q)=>{const {memories}=await api.memories.find(q);return {query:q,total:memories.length,durationMs:0,results:memories};},
 stats:unavailable,health:unavailable,timeline:unavailable,stops:unavailable,tool:unavailable,
 dream:unavailable,explore:unavailable,predict:unavailable,importance:unavailable,consolidate:unavailable,
 retentionDistribution:unavailable,
 memoryChangelog:async()=>{const r=await reads.receipt(MAYA_RECEIPT);return {totalEvents:1,events:[{type:'SalienceBackfilled',timestamp:r.timestamp,data:{...r,source:'recorded_maya_fixture'}}]};},
 duplicates:unavailable,duplicatesPlan:unavailable,duplicatesApply:unavailable,contradictions:unavailable,crossProjectPatterns:unavailable,
 memoryAudit:async(id)=>reads.trace(id),intentions:unavailable,deepReference:unavailable,backfill:unavailable,
 sanhedrin:{latest:unavailable,telemetry:unavailable,appeal:unavailable},
 embeddings:{profiles:unavailable,install:unavailable,evaluate:unavailable,migrate:unavailable,activate:unavailable,rollback:unavailable},
 traces:{list:unavailable,get:unavailable,exportUrl:denyUrl},
 // The Maya score adjustment is not a legacy retrieval receipt. Don't synthesize
 // activation paths, trust floors, or backfill failure fields just for a renderer.
 receipts:{list:unavailable,listForRun:unavailable,get:unavailable},
 memoryPrs:{list:unavailable,get:unavailable,act:unavailable,getMode:unavailable,setMode:unavailable},
};
