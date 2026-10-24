import type {Memory,GraphResponse} from '$types';
import type {MemoryDetail,Receipt} from './contract.ts';
// The source fixture records salience, not FSRS retention. This bounded channel
// is a visual weight derived only from that score; the host labels the distinction.
export function visualWeight(salience:number):number{return salience/(1+salience);}
export function projectMemory(m:MemoryDetail,r:Receipt):Memory{
  return {id:m.id,content:m.content,nodeType:'event',tags:[r.shared_entity,'place:Bangkok Garden'],
    retentionStrength:visualWeight(m.salience),storageStrength:0,retrievalStrength:0,
    createdAt:'',updatedAt:r.timestamp,combinedScore:m.salience,
    source:'Recorded fixture; retention channel is normalized salience, not measured retention'};
}
export function projectGraph(m:MemoryDetail,r:Receipt):GraphResponse{
  return {nodes:[{id:m.id,label:m.content,type:'event',retention:visualWeight(m.salience),
    tags:[r.shared_entity,'place:Bangkok Garden'],createdAt:'',updatedAt:r.timestamp,
    isCenter:true,stability:m.salience}],edges:[],center_id:m.id,depth:0,nodeCount:1,edgeCount:0};
}
