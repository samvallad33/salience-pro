import {analyze_turn} from './instant-core/salience_web_core';
import {getWasmCore} from './wasm-init';
import {reflexCandidates} from './reflex-packet';
import type {OwnerMemory} from '../desktop/runtime';
import type {TurnEnvelope} from './instant';
import type {ReflexMatch} from './reflex-preview';

export async function matchDraft(records:(OwnerMemory&{importance?:number;supersededBy?:string;supersedes?:string})[],message:string):Promise<ReflexMatch[]>{
 await getWasmCore();
 const candidates=(await reflexCandidates(records,message)).records;
 const envelope=JSON.parse(
  analyze_turn(
   JSON.stringify({
    message,
    records:candidates.map(r=>{
     const createdMs=Date.parse(r.createdAt||'');
     return{
      id:r.id,
      content:r.content,
      tags:r.tags??[],
      stability:Math.max(1.0,(r as {importance?:number}).importance??1.0),
      timestamp:Number.isFinite(createdMs)?Math.floor(createdMs/1000):0,
      superseded:!!(r as {supersededBy?:string}).supersededBy
     };
    })
   })
  )
 ) as TurnEnvelope;

 const rsbByTarget=new Map(envelope.rsb_receipts.map(r=>[r.origin_node_id,r]));
 const seen=new Set<string>();
 const results:ReflexMatch[]=[];

 for(const rsb of envelope.rsb_receipts){
  const m=candidates.find(c=>c.id===rsb.origin_node_id)??records.find(c=>c.id===rsb.origin_node_id);
  if(!m||seen.has(m.id))continue;
  seen.add(m.id);
  const entity=
   m.tags.find(t=>/^(person|pet|place|project|object):/.test(t)&&envelope.tags.includes(t))??
   m.tags.find(t=>/^(person|pet|place|project|object):/.test(t))??
   `rsb:${rsb.trigger}`;
  results.push({
   id:m.id,
   content:m.content,
   entity,
   reason:`RSB ${rsb.trigger} (${rsb.blake3_receipt_hash.slice(0,12)})`,
   rsbTrigger:rsb.trigger,
   stabilityBefore:rsb.fsrs_stability_before,
   stabilityAfter:rsb.fsrs_stability_after,
   superseded:!!rsb.superseded_fact
  });
 }

 for(const p of envelope.came_back){
  if(seen.has(p.id))continue;
  const m=candidates.find(c=>c.id===p.id)??records.find(c=>c.id===p.id);
  if(!m)continue;
  seen.add(m.id);
  const rsb=rsbByTarget.get(m.id);
  const entity=
   m.tags.find(t=>/^(person|pet|place|project|object):/.test(t)&&envelope.tags.includes(t))??
   m.tags.find(t=>/^(person|pet|place|project|object):/.test(t))??
   m.tags[0]??
   '';
  results.push({
   id:m.id,
   content:m.content,
   entity,
   reason:p.reason,
   ...(rsb
    ?{
       rsbTrigger:rsb.trigger,
       stabilityBefore:rsb.fsrs_stability_before,
       stabilityAfter:rsb.fsrs_stability_after,
       superseded:!!rsb.superseded_fact
      }
    :{})
  });
 }

 return results;
}
