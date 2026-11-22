import {Unzip,UnzipInflate} from 'fflate';
import {ImportJsonReader,importCandidates,noteMetadata,noteCandidate,parseStrataJsonlLine} from './import-parser';
import {originalFile,getImport,stageCandidates,updateImport} from './import-store';
import {IMPORT_SOURCE_LIMIT,type ImportCandidate} from './import-types';
const context=self as unknown as {onmessage:((e:MessageEvent<{jobId?:string;action?:string}>)=>void)|null;postMessage:(v:unknown)=>void};
context.onmessage=async({data})=>{
 if(data.action==='ready'){context.postMessage({ready:true});return;}
 const jobId=data.jobId!;
 let bytes=0,ordinal=0,expanded=0,pending:{candidate:ImportCandidate;ordinal:number}[]=[],found=false,jsonInput=false;
 const decoder=new TextDecoder('utf-8',{fatal:true});
 const parser=new ImportJsonReader((value,kind)=>{for(const candidate of importCandidates(value,kind))pending.push({candidate,ordinal:ordinal++});});
 const push=(chunk:Uint8Array,final=false)=>{expanded+=chunk.length;if(expanded>IMPORT_SOURCE_LIMIT)throw new Error('The conversations JSON expands beyond 512 MB. Split this archive into smaller exports.');parser.push(decoder.decode(chunk,{stream:!final}));};
 const jsonl=()=>{
  const decode=new TextDecoder('utf-8',{fatal:true});let buffer='',lineIndex=0;
  return (chunk:Uint8Array,final=false)=>{
   expanded+=chunk.length;if(expanded>IMPORT_SOURCE_LIMIT)throw new Error('This Strata log expands beyond the 512 MB index limit.');
   buffer+=decode.decode(chunk,{stream:!final});
   const lines=buffer.split(/\r?\n/);
   buffer=final?'':(lines.pop()??'');
   for(const line of lines){
    if(!line.trim())continue;
    for(const candidate of parseStrataJsonlLine(line,lineIndex++))pending.push({candidate,ordinal:ordinal++});
   }
  };
 };
 const note=(name:string)=>{
  const decode=new TextDecoder('utf-8',{fatal:true});let buffer='',prefix='',part=0,charOffset=0,metadata:ReturnType<typeof noteMetadata>|undefined;
  return (chunk:Uint8Array,final=false)=>{
   expanded+=chunk.length;if(expanded>IMPORT_SOURCE_LIMIT)throw new Error('This archive expands beyond the 512 MB index limit. The unchanged source file remains in the vault.');
   const text=decode.decode(chunk,{stream:!final});buffer+=text;if(!metadata){prefix+=text;if(prefix.length>=4096||final)metadata=noteMetadata(name,/\.html?$/i.test(name)&&!final?'':prefix.slice(0,4096));}
   if(!metadata)return;
   while(buffer.length>=900||final&&buffer.length){let length=Math.min(900,buffer.length);if(length<buffer.length&&/[\uD800-\uDBFF]/.test(buffer[length-1]))length--;const content=buffer.slice(0,length);buffer=buffer.slice(length);pending.push({candidate:noteCandidate(name,content,part++,metadata,charOffset),ordinal:ordinal++});charOffset+=length;}
  };
 };
 const flush=async()=>{while(pending.length){await stageCandidates(jobId,pending.splice(0,100));}await updateImport(jobId,{readBytes:bytes});context.postMessage({progress:true});};
 try{
  const file=await originalFile(jobId),job=await getImport(jobId);if(!file||!job)throw new Error('The original archive is no longer available.');
  const prefix=new Uint8Array(await file.slice(0,4).arrayBuffer()),zip=prefix[0]===80&&prefix[1]===75;
  let unzip:Unzip|undefined;
  if(zip){unzip=new Unzip(entry=>{
   let consume:((chunk:Uint8Array,final?:boolean)=>void)|undefined;
   if(/(^|\/)conversations\.json$/i.test(entry.name)){if(jsonInput)throw new Error('This ZIP has more than one conversations JSON. Choose the JSON file directly.');jsonInput=true;consume=push;}
   else if(/\.(jsonl|ndjson|strata)$/i.test(entry.name))consume=jsonl();
   else if(/\.(md|markdown|mdown|txt|html?)$/i.test(entry.name)&&!/(^|\/)chat\.html?$/i.test(entry.name))consume=note(entry.name);
   if(!consume)return;found=true;entry.ondata=(error,chunk,final)=>{if(error)throw error;consume!(chunk,final);};entry.start();
  });unzip.register(UnzipInflate);}
  const jsonlStream=!zip&&/\.(jsonl|ndjson|strata)$/i.test(job.name)?jsonl():undefined;
  const notes=!zip&&!jsonlStream&&/\.(md|markdown|mdown|txt|html?)$/i.test(job.name)?note(job.name):undefined;
  if(!zip&&!notes&&!jsonlStream)jsonInput=true;
  const reader=file.stream().getReader();
  for(;;){const next=await reader.read();if(next.done)break;bytes+=next.value.length;if(unzip)unzip.push(next.value,false);else if(jsonlStream)jsonlStream(next.value);else if(notes)notes(next.value);else push(next.value);await flush();}
  if(unzip){unzip.push(new Uint8Array(),true);if(!found)throw new Error('This ZIP has no supported conversations JSON, Strata JSONL, Markdown, text or HTML notes.');}
  else if(jsonlStream)jsonlStream(new Uint8Array(),true);else if(notes)notes(new Uint8Array(),true);else push(new Uint8Array(),true);
  if(jsonInput)parser.finish();await flush();await updateImport(jobId,{phase:'review',readBytes:file.size,error:undefined});context.postMessage({done:true});
 }catch(cause){const error=cause instanceof Error?cause.message:String(cause);await updateImport(jobId,{phase:'error',error}).catch(()=>{});context.postMessage({error});}
};
