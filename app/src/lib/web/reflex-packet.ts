import {reflex_packet} from './instant-core/salience_web_core';
import {getWasmCore} from './wasm-init';
import {rankMemoriesWithVestige} from './retrieval';
import type {OwnerMemory} from '../desktop/runtime';

export async function reflexCandidates<T extends OwnerMemory>(records:T[],message:string,selfName=''){
 await getWasmCore();
 // Full Vestige v6.2.3 12-stage engine orders active records while honoring
 // explicit person-scoped endings.
 const active=await rankMemoriesWithVestige(records,message);
 const packet=JSON.parse(reflex_packet(JSON.stringify({message,records:active}))) as {candidates:string[];entities:string[];bridges:{id:string;path:string[]}[];source:string};
 const tokens=(value:string)=>value.normalize('NFKC').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
 const query=' '+tokens(message).join(' ')+' ',allowed=new Set(packet.candidates);
 // An explicitly supplied owner identity binds I/me/my to their own records,
 // alongside other named people. It does not infer or merge personal aliases.
 if(selfName&&/\b(?:i|me|my|mine)\b/i.test(message)){
  const own=active.filter(record=>record.tags.some(tag=>tag.startsWith('person:')&&tokens(tag.slice(7)).join(' ')===tokens(selfName).join(' ')));
  const selfHits=JSON.parse(reflex_packet(JSON.stringify({message,records:own}))) as {candidates:string[]};
  for(const id of selfHits.candidates)allowed.add(id);
 }
 const people=[...new Set(active.flatMap(record=>record.tags.filter(tag=>tag.startsWith('person:'))))];
 const ambiguous:string[][]=[];
 for(const first of new Set(people.map(tag=>tokens(tag.slice(7))[0]).filter(Boolean))){
  const matches=people.filter(tag=>tokens(tag.slice(7))[0]===first);
  const exactFull=matches.some(tag=>tokens(tag.slice(7)).length>1&&query.includes(' '+tokens(tag.slice(7)).join(' ')+' '));
  if(matches.length<2||exactFull||!query.includes(' '+first+' '))continue;
  ambiguous.push(matches.map(tag=>tag.slice(7)));
  for(const record of active)if(record.tags.some(tag=>matches.includes(tag)))allowed.add(record.id);
 }
 return {...packet,ambiguous,records:active.filter(record=>allowed.has(record.id)).slice(0,32)};
}

export function ambiguityFence(groups:string[][]){
 for(let limit=24;limit>=0;limit--){
  const fence='MEMORY EVIDENCE: '+JSON.stringify({identity:'ambiguous; ask which person before using personal facts',names:groups[0].slice(0,2).map(name=>Array.from(name).slice(0,limit).join(''))});
  if(new TextEncoder().encode(fence).length<200)return fence;
 }
 return 'MEMORY EVIDENCE: {"identity":"ambiguous; ask which person"}';
}

// A byte-level tokenizer cannot need more tokens than UTF-8 bytes. This
// conservative bound works before weights open, without another model pass.
// Longer sources stay intact in the store; the fence labels exact excerpts.
export async function memoryFence(records:OwnerMemory[],receipts:{memory_id:string;receipt_id:string}[],count=(text:string)=>Promise.resolve(new TextEncoder().encode(text).length)){
 let limit=360;
 for(;;){
  const rows=records.slice(0,2).map(m=>({handle:m.id,quote:Array.from(m.content).slice(0,limit).join(''),...(m.content.length>limit?{excerpt:true}:{}),...(receipts.find(r=>r.memory_id===m.id)?{receipt:receipts.find(r=>r.memory_id===m.id)!.receipt_id}:{})}));
  const fence='MEMORY EVIDENCE:\n'+JSON.stringify(rows);
  if(await count(fence)<200)return fence;
  if(limit>40){limit=Math.floor(limit*.7);continue;}
  if(records.length>1)return memoryFence(records.slice(0,1),receipts,count);
  // Extremely long handles cannot consume the model's entire context.
  return 'RECORDED MEMORY: []';
 }
}
