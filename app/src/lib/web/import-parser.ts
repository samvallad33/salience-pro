import {IMPORT_RECORD_LIMIT,type ImportCandidate} from './import-types';

type Frame={kind:'object'|'array';path:string[];state:'key'|'colon'|'value'|'comma';key?:string;index:number;allowEnd:boolean};
/** Incremental JSON syntax validation. Retains only one conversation/memory,
 * rather than decoding an entire multi-year export into one JS object. */
export class ImportJsonReader{
 private stack:Frame[]=[];private token='';private string=false;private escape=false;private scalar=false;
 private capture:string[]|null=null;private captureBytes=0;private captureDepth=0;private target='';
 private rootStarted=false;private rootDone=false;private found=false;private format='';private stara=false;
 constructor(private record:(value:unknown,kind:'conversation'|'memory')=>void){}
 private path(){const f=this.stack.at(-1);return f?[...f.path,f.kind==='array'?String(f.index):f.key??'']:[];}
 private expected(){const f=this.stack.at(-1);return f?f.state==='value':!this.rootStarted;}
 private finishValue(){const f=this.stack.at(-1);if(f){f.state='comma';f.allowEnd=true;if(f.kind==='array')f.index++;}else this.rootDone=true;}
 private take(raw:string){
  const f=this.stack.at(-1);
  if(this.capture){this.capture.push(raw);this.captureBytes+=raw.length;if(this.captureBytes>IMPORT_RECORD_LIMIT)throw new Error('One conversation is larger than 16 MB. Split that conversation into a separate smaller export.');}
  if(raw==='{'||raw==='['){
   if(!this.expected())throw new Error('The archive contains invalid JSON.');
   const path=this.path();
   const joined=path.join('.');
   if(raw==='['&&['','conversations','memory.memories','memories','strata','records','events'].includes(joined)){this.found=true;if(joined==='memory.memories')this.stara=true;}
   if(!this.rootStarted)this.rootStarted=true;
   const target=f?.kind==='array'&&(f.path.length===0||['conversations','memory.memories','memories','strata','records','events'].includes(f.path.join('.')));
   if(raw==='{'&&target&&!this.capture){this.capture=[raw];this.captureBytes=1;this.captureDepth=1;this.target=f!.path.join('.');this.found=true;}
   else if(this.capture)this.captureDepth++;
   this.stack.push({kind:raw==='{'?'object':'array',path,state:raw==='{'?'key':'value',index:0,allowEnd:true});return;
  }
  if(raw==='}'||raw===']'){
   if(!f||f.kind!==(raw==='}'?'object':'array')||!['key','value','comma'].includes(f.state))throw new Error('The archive contains invalid JSON.');
   if(!f.allowEnd)throw new Error('The archive contains a trailing comma.');
   if(f.state==='value'&&f.kind==='object')throw new Error('A JSON value is missing.');
   this.stack.pop();this.finishValue();
   if(this.capture&&--this.captureDepth===0){const value=JSON.parse(this.capture.join(''));const kind=this.target==='memory.memories'?'memory':'conversation';if(kind==='memory')this.stara=true;this.capture=null;this.record(value,kind);}
   return;
  }
  if(raw===','){if(!f||f.state!=='comma')throw new Error('The archive contains invalid JSON.');f.state=f.kind==='object'?'key':'value';f.allowEnd=false;return;}
  if(raw===':'){if(!f||f.kind!=='object'||f.state!=='colon')throw new Error('The archive contains invalid JSON.');f.state='value';return;}
  const value=JSON.parse(raw);
  if(f?.kind==='object'&&f.state==='key'){if(typeof value!=='string')throw new Error('A JSON key is invalid.');f.key=value;f.state='colon';return;}
  if(!this.expected())throw new Error('The archive contains invalid JSON.');
  if(f?.path.length===0&&f.key==='format')this.format=String(value);
  this.rootStarted=true;this.finishValue();
 }
 push(chunk:string){
  for(const char of chunk){
   if(this.string){this.token+=char;if(this.token.length>IMPORT_RECORD_LIMIT)throw new Error('One text field exceeds the 16 MB safety limit.');if(this.escape)this.escape=false;else if(char==='\\')this.escape=true;else if(char==='"'){this.string=false;this.take(this.token);this.token='';}continue;}
   if(this.scalar){if(!/[\s{}\[\],:]/.test(char)){this.token+=char;if(this.token.length>IMPORT_RECORD_LIMIT)throw new Error('One JSON value exceeds the 16 MB safety limit.');continue;}this.scalar=false;this.take(this.token);this.token='';}
   if(/\s/.test(char))continue;
   if(char==='"'){this.string=true;this.token=char;continue;}
   if(/[{}\[\],:]/.test(char)){this.take(char);continue;}
   this.scalar=true;this.token=char;
  }
 }
 finish(){if(this.scalar){this.take(this.token);this.scalar=false;}if(this.string||this.stack.length||!this.rootDone)throw new Error('This JSON file ended before it was complete.');if(this.stara&&this.format!=='stara-personal-copy')throw new Error('That is not a supported Stara personal copy.');if(!this.found)throw new Error('Choose a ChatGPT/Claude conversations export or a Stara personal copy.');}
}

function date(value:unknown):string|null{
 const ms=typeof value==='number'?value*(value<1e12?1000:1):typeof value==='string'?Date.parse(value):NaN;
 return Number.isFinite(ms)&&ms>=Date.UTC(1900,0)&&ms<=Date.now()?new Date(ms).toISOString():null;
}
function chunks(text:string){const result:string[]=[];for(let at=0;at<text.length;){let end=Math.min(text.length,at+900);if(end<text.length&&/[\uD800-\uDBFF]/.test(text[end-1]))end--;result.push(text.slice(at,end));at=end;}return result;}
function safeTags(tags:unknown){return Array.isArray(tags)?[...new Set(tags.filter((t):t is string=>typeof t==='string'&&t.length<=80&&/^[a-z][a-z0-9_-]*:\S/.test(t)))].slice(0,24):[];}
/** Original human words, never assistant output or inferred biographical facts. */
export function importCandidates(value:unknown,kind:'conversation'|'memory'):ImportCandidate[]{
 if(!value||typeof value!=='object')return[];
 const v=value as Record<string,any>,out:ImportCandidate[]=[];
 const append=(text:string,key:string,source:string,title:string,at:unknown,tags:string[]=[],nodeKind='event',originalId?:string)=>{
  if(!text.length)return;if(key.length>4000)throw new Error('A source identifier exceeds this reader’s safety limit. The unchanged original remains in the vault.');const parts=chunks(text);
  let charOffset=0;parts.forEach((content,i)=>{out.push({content,source,title,createdAt:date(at),tags:[...new Set([...tags,`source:${source.toLowerCase().split(' ')[0]}`,'import:original-excerpt'])],kind:nodeKind,sourceKey:`${key}:${i}`,sourcePart:key,charOffset,removed:0,...(typeof at==='string'&&at.length<=200||typeof at==='number'?{sourceTimestamp:at}:{}),...(originalId&&originalId.length<=200?{originalId}:{} )});charOffset+=content.length;});
 };
 if(kind==='memory'||(v.kind==='remember'&&v.memory&&typeof v.memory==='object')){
  const m=v.kind==='remember'&&v.memory&&typeof v.memory==='object'?v.memory as Record<string,any>:v;
  if(m.supersededBy||m.superseded||m.importInvalidated||typeof m.content!=='string')return[];
  const mid=String(m.id??m.node_id??'');if(!mid)return[];
  append(m.content,`stara:${mid}`,String(m.source??'Strata').slice(0,200),String(m.title??'Strata memory log').slice(0,200),m.importSource?m.importSource.createdAt:m.validFrom??m.createdAt??m.timestamp,safeTags(m.tags),String(m.nodeType??m.kind??'note').slice(0,40),mid);return out;
 }
 if(!v.mapping&&!Array.isArray(v.chat_messages)&&(typeof v.content==='string'||typeof v.text==='string')&&(typeof v.id==='string'||typeof v.node_id==='string'||Array.isArray(v.tags))){
  if(v.supersededBy||v.superseded||v.importInvalidated)return[];
  const body=typeof v.content==='string'?v.content:v.text as string;
  const mid=String(v.id??v.node_id??'');
  if(!body.trim())return[];
  append(body,mid?`strata:${mid}`:`strata:row:${out.length}`,String(v.source??'Strata Log').slice(0,200),String(v.title??'Strata Log').slice(0,200),v.validFrom??v.createdAt??v.created_at??v.timestamp,safeTags(v.tags),String(v.nodeType??v.node_type??v.kind??'note').slice(0,40),mid||undefined);
  return out;
 }
 if(v.mapping&&typeof v.mapping==='object'&&typeof(v.id??v.conversation_id)==='string'){
  const branch:{id:string;message:any}[]=[],seen=new Set<string>();let id=v.current_node;
  while(typeof id==='string'&&v.mapping[id]&&!seen.has(id)){seen.add(id);const node=v.mapping[id];if(node.message?.author?.role==='user')branch.unshift({id,message:node.message});id=node.parent;}
  for(const item of branch){const parts=item.message.content?.parts;if(!Array.isArray(parts))continue;parts.forEach((part,index)=>{if(typeof part==='string')append(part,`chatgpt:${v.conversation_id??v.id}:${item.id}:part:${index}`,'ChatGPT',String(v.title??'Untitled conversation').slice(0,200),item.message.create_time??v.create_time);});}
 }else if(Array.isArray(v.chat_messages)&&typeof v.uuid==='string'){
  v.chat_messages.forEach((m:any,i:number)=>{if(m?.sender!=='human')return;const parts=typeof m.text==='string'&&m.text?[m.text]:Array.isArray(m.content)?m.content.filter((b:any)=>b.type==='text'&&typeof b.text==='string').map((b:any)=>b.text):[];parts.forEach((text:string,index:number)=>append(text,`claude:${v.uuid}:${m.uuid??i}:part:${index}`,'Claude',String(v.name??'Untitled conversation').slice(0,200),m.created_at??v.created_at));});
 }
 return out;
}

/** Parse one line from a newline-delimited Vestige/Stara Strata log (.jsonl / .strata / .ndjson). */
export function parseStrataJsonlLine(line:string,lineIndex:number):ImportCandidate[]{
 const trimmed=line.trim();
 if(!trimmed||trimmed.startsWith('//')||trimmed.startsWith('#'))return[];
 const parsed=JSON.parse(trimmed) as unknown;
 if(!parsed||typeof parsed!=='object')return[];
 const v=parsed as Record<string,any>;
 const fallbackId=typeof v.id==='string'?v.id:typeof v.node_id==='string'?v.node_id:`line-${lineIndex}`;
 const normalized=v.memory&&typeof v.memory==='object'?v:{...v,id:fallbackId};
 return importCandidates(normalized,'memory');
}
export function extractStrataJsonl(text:string):ImportCandidate[]{
 const out:ImportCandidate[]=[];
 const lines=text.split(/\r?\n/);
 for(let i=0;i<lines.length;i++){
  if(!lines[i].trim())continue;
  out.push(...parseStrataJsonlLine(lines[i],i));
 }
 return out;
}

/** Markdown/HTML/plain-note indexing preserves the literal source characters.
 * Explicit metadata may supply a date; filesystem modification time never does. */
export function noteMetadata(name:string,prefix:string){
 const stamp=/^(?:created_at|created|creation_date|date):\s*["']?([^\r\n"']+)/mi.exec(prefix)?.[1]?.trim()??/data-created-at\s*=\s*["']([^"']+)["']/i.exec(prefix)?.[1];
 const tagged=/^tags:\s*\[([^\]\r\n]*)\]/mi.exec(prefix)?.[1]??/^tags:\s*([^\r\n]+)/mi.exec(prefix)?.[1]??'';
 const tags=tagged.split(',').map(t=>t.trim().replace(/^["']|["']$/g,''));
 const ambiguous=/\.html?$/i.test(name)&&(prefix.match(/data-created-at\s*=/gi)?.length??0)>1;
 return {source:/\.md(?:own)?$|\.markdown$/i.test(name)?'Obsidian':'Apple Notes',title:name.slice(0,200),createdAt:ambiguous?null:date(stamp),tags:safeTags(tags),...(!ambiguous&&stamp?{sourceTimestamp:stamp}:{})};
}
export function noteCandidate(name:string,content:string,part:number,metadata:ReturnType<typeof noteMetadata>,charOffset=part*900):ImportCandidate{return {...metadata,content,kind:'event',sourceKey:`note:${name}:${part}`,sourcePart:`note:${name}`,charOffset,removed:0,tags:[...metadata.tags,`source:${metadata.source==='Obsidian'?'obsidian':'apple-notes'}`,'import:verbatim-note']};}
