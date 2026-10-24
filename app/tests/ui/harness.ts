import type {Page} from '@playwright/test';
import {overview,memory,receipt,auditError} from '../fixture-routes';
export async function desktopHarness(page:Page){
 await page.addInitScript(({overview,memory,receipt,auditError})=>{
  const calls:string[]=[];Object.assign(window,{desktopCalls:calls,__TAURI_INTERNALS__:{invoke:async(command:string,args?:{request?:{id:string}})=>{
   calls.push(command);
   if(command==='dashboard_overview')return overview;
   if(command==='memory_get'&&args?.request?.id===memory.id)return memory;
   if(command==='receipt_get'&&args?.request?.id===receipt.receipt_id)return receipt;
   if(command==='memory_trace')throw auditError;
   throw new Error('Unregistered command');
  }}});
 },{overview,memory,receipt,auditError});
}
export function instrumentGPU(){
 const proof={adapters:[] as {vendor:string;architecture:string}[],devices:0,submissions:0,shaderErrors:[] as string[],uncaptured:[] as string[],losses:[] as string[]};
 Object.assign(window,{gpuProof:proof});
 const gpu=navigator.gpu;if(!gpu)return;
 const request=gpu.requestAdapter.bind(gpu);
 gpu.requestAdapter=async(...args)=>{
  const adapter=await request(...args);if(!adapter)return adapter;
  proof.adapters.push({vendor:adapter.info.vendor,architecture:adapter.info.architecture});
  const requestDevice=adapter.requestDevice.bind(adapter);
  adapter.requestDevice=async(...args)=>{
   const device=await requestDevice(...args);proof.devices++;
   device.addEventListener('uncapturederror',(event:Event)=>{if('error' in event && event.error && typeof event.error==='object' && 'message' in event.error)proof.uncaptured.push(String(event.error.message));});
   void device.lost.then(v=>{if(v.reason!=='destroyed')proof.losses.push(v.message);});
   const shader=device.createShaderModule.bind(device);
   device.createShaderModule=(descriptor)=>{const module=shader(descriptor);void module.getCompilationInfo().then(info=>{for(const m of info.messages)if(m.type==='error')proof.shaderErrors.push(m.message);});return module;};
   const submit=device.queue.submit.bind(device.queue);device.queue.submit=(commands)=>{proof.submissions++;submit(commands);};return device;
  };return adapter;
 };
}
