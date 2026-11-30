import type {Wllama} from '@wllama/wllama';
import {withActivityDeadline,withDeadline} from './deadline';
import {LOCAL_MODEL,MODEL_BYTES,DEFAULT_MODEL,VOICE_MODEL,activeModelId,type LocalModel} from './local-model';
import {resolveLocalModel,customModelFile} from './model-library';
import {extractReplyPrefix} from './reply-stream';
import {phoneRuntime} from './device';
import {runtimeFault,runtimeFeatures,type LoadStage,type RuntimeFault} from './runtime-diagnostics';

export const QWEN_MODEL=LOCAL_MODEL;
export type Progress={phase:'idle'|'download'|'loading'|'ready'|'generating'|'error';loaded:number;total:number;error?:string;detail?:string;modelId?:string;modelLabel?:string};
let state:Progress={phase:'idle',loaded:0,total:MODEL_BYTES};
const listeners=new Set<(state:Progress)=>void>();
function report(next:Progress){state={...next,modelId:activeSpec.id,modelLabel:activeSpec.label};for(const listener of listeners)listener(state);window.dispatchEvent(new CustomEvent('stara-local-progress',{detail:state}));}
export function watchQwen(listener:(state:Progress)=>void){listeners.add(listener);listener(state);return()=>{listeners.delete(listener);};}
let engine:Wllama|undefined;
let loading:Promise<void>|undefined;
let controller:AbortController|undefined;
let generating=false;
let activeSpec:LocalModel=DEFAULT_MODEL;
let loadedId:string|undefined;
export function qwenReady(){return !!engine?.isModelLoaded()&&loadedId===activeModelId();}
type StartupReport={version:1;runtime:'wllama-3.8.1';model:string;bytes:number;phone:boolean;features:ReturnType<typeof runtimeFeatures>;build?:'compat'|'memory64';gpu?:{available:boolean;f16:boolean};events:{stage:LoadStage;ms:number}[];faults:{code:RuntimeFault['code'];stage:LoadStage;ms:number}[]};
let startupReport:StartupReport|undefined;
export function qwenDiagnostics(){return JSON.stringify(startupReport??{version:1,status:'No model preparation in this tab.'},null,2);}
export function cancelQwen(){controller?.abort();}
export async function loadQwen(choice?:LocalModel,options?:{cpu?:boolean;compat?:boolean;phone?:boolean}){
 const spec=choice??await resolveLocalModel();
 if(engine?.isModelLoaded()&&loadedId===spec.id)return;
 if(loading){if(activeSpec.id!==spec.id)throw new Error('Wait for the current model preparation or cancel it first.');return loading;}
 if(engine)await unloadQwen();
 activeSpec=spec;
 loading=(async()=>{
  controller=new AbortController();
  const operation=controller;
  let active:Wllama|undefined;
  const mobile=options?.phone??phoneRuntime();
  const startedAt=performance.now();let stage:LoadStage='checking';let monitorEnabled=true;
  let rejectWorker:((error:Error)=>void)|undefined,loadTouch:(()=>void)|undefined;
  const diagnostic:StartupReport={version:1,runtime:'wllama-3.8.1',model:spec.custom?'custom-gguf':spec.id,bytes:spec.bytes,phone:mobile,features:runtimeFeatures(),events:[{stage,ms:0}],faults:[]};
  startupReport=diagnostic;
  const stageLabels:Record<LoadStage,string>={checking:'Checking this browser',download:'Downloading model weights',runtime:'Starting the model runtime',backend:'Starting the model backend',tensors:'Reading model weights',context:'Preparing the conversation',ready:'Ready'};
  const observe={stage:(next:LoadStage)=>{
   if(!monitorEnabled||next===stage)return;stage=next;loadTouch?.();
   if(diagnostic.events.length<24)diagnostic.events.push({stage,ms:Math.round(performance.now()-startedAt)});
   if(state.phase==='loading')report({...state,detail:stageLabels[stage]+'…'});
  },fail:(fault:RuntimeFault)=>{
   if(!monitorEnabled||!rejectWorker)return;
   if(diagnostic.faults.length<4)diagnostic.faults.push({code:fault.code,stage,ms:Math.round(performance.now()-startedAt)});
   rejectWorker(new Error(`${fault.message} [${fault.code}; ${stage}]`));
  }};
  let openingTimer:ReturnType<typeof setInterval>|undefined;
  const release=()=>{if(engine===active){engine=undefined;loadedId=undefined;}void active?.exit().catch(()=>{});};
  report({phase:spec.custom?'loading':'download',loaded:0,total:spec.bytes,detail:'Checking the saved model…'});
  try{
   const adapter=!options?.cpu&&navigator.gpu?await withDeadline(()=>navigator.gpu.requestAdapter({powerPreference:'high-performance'}),5000,'GPU unavailable').catch(()=>null):null;
   let accelerated=!!adapter&&!(adapter as GPUAdapter&{isFallbackAdapter?:boolean}).isFallbackAdapter&&adapter.features.has('shader-f16');
   diagnostic.gpu={available:!!adapter,f16:!!adapter?.features.has('shader-f16')};
   if(mobile&&spec.bytes>750e6&&!accelerated&&!options?.cpu)throw new Error('This phone cannot accelerate this large model. Choose the lighter Qwen 0.5B, hosted AI with no download, or explicitly try CPU below. Your saved memories are unchanged.');
   const model=await withActivityDeadline(async(signal,touch)=>{
    const {createQwen}=await import('./qwen-runtime');
    if(signal.aborted)throw new Error('Cancelled.');
    active=createQwen(observe,{compat:options?.compat});engine=active;
    if(spec.custom)return [await customModelFile(spec)];
    if(spec.id==='stara-350m'){
     observe.stage('download');const started=performance.now();let previous=0;
     const {downloadAndCacheStaraModel}=await import('./chunk-loader');
     return [await downloadAndCacheStaraModel((loaded,total)=>{
      if(loaded>previous){touch();previous=loaded;}
      const seconds=(performance.now()-started)/1000;
      const detail=seconds>1?`${(loaded/seconds/1e6).toFixed(1)} MB/s · ${(loaded/1e6).toFixed(0)} / ${(total/1e6).toFixed(0)} MB`:'Preparing Stara 350M for this browser…';
      report({phase:'download',loaded,total,detail});
     },signal)];
    }
    const cached=(await active.modelManager.getModels()).some(m=>m.url===spec.url);
    if(!cached&&navigator.storage?.estimate){
     const storage=await navigator.storage.estimate().catch(()=>null);
     if(storage?.quota&&storage.quota-(storage.usage??0)<spec.bytes+64*1024*1024)throw new Error('There is not enough browser storage for this model. Free some space or choose another model. Your memories have not changed.');
    }
    observe.stage('download');const started=performance.now();let previous=0;
    return await active.modelManager.getModelOrDownload({url:spec.url!},{signal,progressCallback:({loaded,total})=>{
     if(loaded>previous){touch();previous=loaded;}
     const seconds=(performance.now()-started)/1000;
     const detail=cached?'Using the saved model — no download.':seconds>1?`${(loaded/seconds/1e6).toFixed(1)} MB/s · ${(loaded/1e6).toFixed(0)} / ${((total||spec.bytes)/1e6).toFixed(0)} MB`:'Downloading the model once for this browser…';
     report({phase:'download',loaded,total:total||spec.bytes,detail});
    }});
   },90000,'The model download stopped making progress. Check your connection and try again.',release,operation.signal);
   if(!Array.isArray(model)&&model.size!==spec.bytes)throw new Error('The model download is incomplete. Please try again.');
   const open=(layers:number)=>withActivityDeadline(async(_signal,touch)=>{
    loadTouch=touch;observe.stage('runtime');
    const resources=active!.getWorkerResources?.();if(resources)diagnostic.build=resources.compat?'compat':'memory64';
    const failure=new Promise<never>((_resolve,reject)=>rejectWorker=reject);
    try{return await Promise.race([active!.loadModel(model,{
    // Qwen3 has eight KV heads: 4096 tokens cost 448 MiB in FP16 cache alone.
    // Halve that allocation, with a matching prompt + generation budget.
    n_ctx:2048,n_batch:mobile?32:layers?256:64,n_ubatch:mobile?16:layers?128:32,n_parallel:1,warmup:false,cache_idle_slots:false,jinja:true,
    // Hardware acceleration is optional. Keep one logical CPU for the UI.
    n_gpu_layers:layers,n_threads:crossOriginIsolated?Math.min(4,Math.max(1,Math.floor((navigator.hardwareConcurrency||2)/2))):1,
    ...(spec.architecture==='qwen3'?{reasoning:false,default_template_kwargs:{enable_thinking:false}}:{}),
    }),failure]);}finally{rejectWorker=undefined;loadTouch=undefined;}
   },mobile?90000:layers?60000:180000,'The model could not finish opening. Its download is saved. Choose the lighter Qwen 0.5B or hosted AI. Your memories have not changed.',release,operation.signal);
   report({phase:'loading',loaded:spec.bytes,total:spec.bytes,detail:accelerated?'Preparing your model with GPU acceleration…':'Preparing your model on the CPU…'});
   const openingAt=performance.now();
   openingTimer=setInterval(()=>{if(state.phase==='loading')report({...state,detail:`${stageLabels[stage]} · ${Math.round((performance.now()-openingAt)/1000)}s · Cancel is available.`});},4000);
   try{await open(accelerated?(mobile&&spec.architecture!=='qwen3'?8:99999):0);}
   catch(cause){
    if(!accelerated||operation.signal.aborted)throw cause;
    if(mobile&&spec.bytes>750e6)throw new Error('The GPU could not open this model on your phone. Its download is saved; automatic CPU fallback was stopped. Choose the lighter Qwen 0.5B, hosted AI, or explicitly try CPU. '+(cause instanceof Error?cause.message:'').slice(0,160));
    // Failed/unsupported GPU runtime: use the same cached weights on CPU.
    await active?.exit().catch(()=>{});active=(await import('./qwen-runtime')).createQwen(observe,{compat:options?.compat});engine=active;accelerated=false;
    report({phase:'loading',loaded:spec.bytes,total:spec.bytes,detail:'GPU acceleration is unavailable. Preparing your model on the CPU…'});
    await open(0);
   }
   const threads=active!.getNumThreads();
   loadedId=spec.id;
   observe.stage('ready');
   report({phase:'ready',loaded:spec.bytes,total:spec.bytes,detail:accelerated?'Ready · GPU acceleration':`Ready · CPU · ${threads} ${threads===1?'thread':'threads'}`});
  }catch(cause){
   release();
   if(!diagnostic.faults.length)diagnostic.faults.push({code:operation.signal.aborted?'cancelled':runtimeFault(cause).code,stage,ms:Math.round(performance.now()-startedAt)});
   const error=operation.signal.aborted?'Cancelled. Your saved memories have not changed.':cause instanceof Error?cause.message:'Qwen could not load on this device. Check available storage and memory, then try again.';
   report({...state,phase:'error',error});throw new Error(error,{cause});
  }finally{monitorEnabled=false;rejectWorker=undefined;loadTouch=undefined;clearInterval(openingTimer);if(controller===operation)controller=undefined;loading=undefined;}
 })();
 return loading;
}
export async function qwenGenerate(messages:{role:'system'|'user'|'assistant';content:string}[],schema?:unknown,options?:{stop?:string[];maxTokens?:number;publish?:boolean}){
 if(generating)throw new Error('Qwen is already working on a reply. Please wait for it to finish.');
 generating=true;
 try{
  await loadQwen();
  const active=engine!;
  const spec=activeSpec;
  const operation=new AbortController();controller=operation;
  let text='',finished=false,processed=-1,preview='';
  report({...state,phase:'generating',error:undefined,detail:'Reading your message…'});
  try{
   await withActivityDeadline((signal,touch)=>active.createChatCompletion({
    messages:localMessages(messages,spec.reasoning&&spec.architecture!=='qwen3'),max_tokens:options?.maxTokens??(spec.reasoning?(schema?1500:512):(schema?500:120)),...(options?.stop?{stop:options.stop}:{}),temperature:spec.architecture==='qwen3'?.7:spec.reasoning?.6:.2,...(spec.architecture==='qwen3'?{top_p:.8,top_k:20,min_p:0,chat_template_kwargs:{enable_thinking:false}}:{}),cache_prompt:true,abortSignal:signal,stream:true,return_progress:true,
    onData:chunk=>{
     if(signal.aborted)return;
     if(chunk.prompt_progress&&chunk.prompt_progress.processed>processed){processed=chunk.prompt_progress.processed;touch();}
     let thinking=false;
     for(const choice of chunk.choices??[]){
      if(choice.delta?.content){
       text+=choice.delta.content;touch();
       if(schema&&options?.publish!==false){const next=extractReplyPrefix(text);if(next&&next!==preview){preview=next;window.dispatchEvent(new CustomEvent('stara-local-reply',{detail:next}));}}
      }
      if((choice.delta as {reasoning_content?:string})?.reasoning_content){touch();thinking=true;}
      if(choice.finish_reason==='stop')finished=true;
     }
     report({...state,phase:'generating',detail:text?'Writing your reply…':thinking?'Thinking…':'Reading your message…'});
    },
    ...(schema?{response_format:{type:'json_schema' as const,json_schema:{name:'stara_turn',schema,strict:true}}}:{}),
   }),90000,'Qwen stopped making progress. Try again or choose hosted AI. Your saved memories have not changed.',()=>{
    if(engine===active)engine=undefined;void active.exit().catch(()=>{});
   },operation.signal);
   if(!finished)throw new Error('Qwen reached its reply limit. Your memories have not changed. Try a shorter message.');
  }catch(cause){
   // A crashed worker can still retain SDK metadata. Never reuse that dead
   // engine on the next Send; cached weights can reopen a fresh worker.
   if(engine===active){engine=undefined;loadedId=undefined;}
   await active.exit().catch(()=>{});
   report({...state,phase:'error',error:cause instanceof Error?cause.message:'Qwen could not finish.'});throw cause;
  }
  finally{if(controller===operation)controller=undefined;}
  if(typeof text!=='string'||!text.trim())throw new Error('Qwen did not finish a reply. Please try again.');
  report({...state,phase:'ready',detail:undefined});
  return text;
 }finally{generating=false;}
}
export async function unloadQwen(){cancelQwen();const active=engine;engine=undefined;loadedId=undefined;await active?.exit().catch(()=>{});report({phase:'idle',loaded:0,total:activeSpec.bytes});}
export function localMessages(messages:{role:'system'|'user'|'assistant';content:string}[],reasoning:boolean){
 if(!reasoning)return messages;
 const instruction=messages.filter(m=>m.role==='system').map(m=>m.content).join('\n');
 const result=messages.filter(m=>m.role!=='system').map(m=>({...m}));
 const first=result.find(m=>m.role==='user');
 if(first&&instruction)first.content=instruction+'\n\n'+first.content;
 return result;
}
export async function downloadedModels(){
 const urls:string[]=[];
 try{
  const {getCachedStaraModel}=await import('./chunk-loader');
  if(await getCachedStaraModel())urls.push('/models/stara-350m-Q4_0.gguf');
 }catch(error){
  console.debug('No cached Stara model:',error);
 }
 const runtime=(await import('./qwen-runtime')).createQwen();
 urls.push(...(await runtime.modelManager.getModels()).map(m=>m.url));
 return urls;
}
export async function removeDownloadedModel(model:LocalModel){
 if(loading||generating)throw new Error('Wait for the current operation or cancel it before removing model files.');
 if(loadedId===model.id)await unloadQwen();
 if(model.id==='stara-350m'){
  try{
   const folder=await(await navigator.storage.getDirectory()).getDirectoryHandle('stara-local-models');
   await folder.removeEntry('stara-350m-v1.1.gguf');
  }catch(error){
   console.debug('Failed to remove Stara model:',error);
  }
  return;
 }
 const runtime=(await import('./qwen-runtime')).createQwen();const found=(await runtime.modelManager.getModels()).find(m=>m.url===model.url);
 await found?.remove();
}
