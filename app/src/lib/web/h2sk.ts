// Same Rust packet compiler and gate as Vestige PR #671, compiled into Stara's
// own WASM bundle. Browser admission/consent/effect receipts stay with owner.ts.
import {admit_statement,compile_packet,verify_reply} from './instant-core/salience_web_core';
import {getWasmCore} from './wasm-init';
import type {OwnerMemory} from '../desktop/runtime';
export type Edge={from:string;to:string;kind:'Corrects'|'Supersedes';seq:number};
type Event={id:string;seq:number;text:string;tags:string[];source_date:string|null;stability_q:null};
type Entry={event:unknown;digest:string};
type Indexed=OwnerMemory&{importSource?:{createdAt:string|null};supersedes?:string;sourceDate?:string};
export type Prefix={offset:number;source_root:string;events:Event[];edges:Edge[];previous_receipt_hash:null};
export type Packet={hash:string;source_root:string;section:{id:string;quote:string;canonical:string;banner:string|null;modality:string;source_date:string|null}[];currency:{apex:string|null;values:Record<string,string[]>;status:string}[];gate:unknown};
export type Options={query:string;symbols:string[];today:string|null;bindings:Record<string,string>;view_ids:string[]};

export function prepareH2sk(){return getWasmCore();}
export async function sourcePrefix(records:Indexed[],journal:Entry[]):Promise<Prefix>{
 await prepareH2sk();const seq=new Map<string,number>(),edges:Edge[]=[];
 journal.forEach(({event},index)=>{
  const value=event as {kind?:string;memory?:{id:string};memoryIds?:string[];receipt?:{after?:{id:string};supersedes?:string};edges?:Edge[]};
  if(value.memory?.id&&!seq.has(value.memory.id))seq.set(value.memory.id,index+1);
  for(const id of value.memoryIds??[])if(!seq.has(id))seq.set(id,index+1);
  if(value.receipt?.after?.id){seq.set(value.receipt.after.id,index+1);if(value.receipt.supersedes)edges.push({from:value.receipt.after.id,to:value.receipt.supersedes,kind:'Corrects',seq:index+1});}
  if(value.kind==='h2sk_links')for(const edge of value.edges??[])edges.push({...edge,seq:index+1});
 });
 const events=records.map(record=>{
  const origin=record.importSource?record.importSource.createdAt:record.sourceDate??record.validFrom??record.createdAt;
  const tags=record.tags.filter(tag=>!tag.startsWith('slot-value:'));
  // Person handles already admitted by the owner become exact symbol-index
  // keys; this does not merge aliases or invent a person from model output.
  tags.push(...tags.filter(tag=>/^(person|place|pet|project|object):/.test(tag)).map(tag=>'symbol:'+tag));
  const event:Event={id:record.id,seq:seq.get(record.id)??0,text:record.content,tags,source_date:typeof origin==='string'?origin.slice(0,10):null,stability_q:null};
  return (JSON.parse(admit_statement(JSON.stringify({event,prior:[],edges:[]}))) as {event:Event}).event;
 });
 const ids=new Set(events.map(event=>event.id));
 return {offset:journal.length,source_root:journal.at(-1)?.digest??'genesis',events,edges:edges.filter(edge=>ids.has(edge.from)&&ids.has(edge.to)),previous_receipt_hash:null};
}
export async function admitSource(prefix:Prefix,message:string,tags:string[],at:string){
 await prepareH2sk();const event:Event={id:'pending',seq:prefix.offset+1,text:message,tags,source_date:at.slice(0,10),stability_q:null};
 return JSON.parse(admit_statement(JSON.stringify({event,prior:prefix.events,edges:prefix.edges}))) as {event:Event;edges:Edge[]};
}
export async function packetForVoice(prefix:Prefix,ids:string[],message:string,today:string){
 await prepareH2sk();const options:Options={query:message,symbols:[],today:today||null,bindings:{},view_ids:ids.slice(0,2)};
 const packet=JSON.parse(compile_packet(JSON.stringify({prefix,options}))) as Packet;
 return {packet,options};
}
export async function checkVoice(packet:Packet,options:Options,draft:string){
 await prepareH2sk();return JSON.parse(verify_reply(JSON.stringify({receipt:packet,options,input:{draft,expected_receipt_hash:packet.hash}}))) as 'Allow'|'SliceMismatch'|{Abstain?:{answer:string};StaleLiteral?:{controlling:string[]};FalseAbstention?:{controlling:string[]}};
}
// The byte-level Qwen tokenizer needs at most one token per UTF-8 byte. This
// strict bound holds before a model is loaded and includes the fence framing.
// Full sources, dates, compiler hash and effect receipts remain in the UI/store.
export function voiceFence(packet:Packet,selected:string[],receipts:{memory_id:string;receipt_id:string}[],excerpts:Map<string,string>=new Map(),replyTo=''){
 const wanted=[...new Set(selected.map(id=>packet.currency.find(row=>row.values[id]&&row.apex)?.apex??id))].slice(0,2);
 let rows=wanted.flatMap(id=>{const section=packet.section.find(section=>section.id===id);if(!section)return[];const excerpt=excerpts.get(id);return[{id,quote:excerpt&&section.quote.includes(excerpt)?excerpt:section.quote,state:section.banner?.includes('CONTROLLING')?'CURRENT':section.banner?.includes('OVERRULED')?'HISTORICAL':'SOURCE',receipt:receipts.find(receipt=>receipt.memory_id===id)?.receipt_id}];});
 for(let limit=360;;limit=Math.floor(limit*.7)){
  const fence='MEMORY EVIDENCE:\n'+JSON.stringify(rows.map(row=>({...row,quote:Array.from(row.quote).slice(0,limit).join('')})));
  if(new TextEncoder().encode(fence).length<200){
   if(!rows.length&&replyTo){for(let context=120;context>=16;context=Math.floor(context*.7)){const continuation='CONVERSATION CONTEXT:\n'+JSON.stringify({reply_to:Array.from(replyTo).slice(0,context).join('')});if(new TextEncoder().encode(continuation).length<200)return continuation;}}
   return fence;
  }
  if(limit<=32){if(rows.length>1){rows=rows.slice(0,1);limit=120;}else return 'MEMORY EVIDENCE: []';}
 }
}
