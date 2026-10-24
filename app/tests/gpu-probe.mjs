import {chromium} from '@playwright/test';
import fs from 'node:fs';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-webgpu']});
const page=await browser.newPage({viewport:{width:1440,height:1000}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
await page.addInitScript(()=>{
 window.gpuProof={adapters:[],devices:0,submissions:0,shaderErrors:[],uncaptured:[],losses:[]};
 const gpu=navigator.gpu;if(!gpu)return;
 const request=gpu.requestAdapter.bind(gpu);
 gpu.requestAdapter=async(...args)=>{
  const a=await request(...args);if(!a)return a;
  window.gpuProof.adapters.push({vendor:a.info.vendor,architecture:a.info.architecture,device:a.info.device,description:a.info.description});
  const requestDevice=a.requestDevice.bind(a);
  a.requestDevice=async(...args)=>{
   const d=await requestDevice(...args);window.gpuProof.devices++;
   d.addEventListener('uncapturederror',e=>window.gpuProof.uncaptured.push(e.error.message));
   d.lost.then(v=>{if(v.reason!=='destroyed')window.gpuProof.losses.push(v.message);});
   const shader=d.createShaderModule.bind(d);
   d.createShaderModule=(descriptor)=>{const m=shader(descriptor);m.getCompilationInfo().then(info=>{for(const x of info.messages)if(x.type==='error')window.gpuProof.shaderErrors.push({label:descriptor.label,message:x.message});});return m;};
   const submit=d.queue.submit.bind(d.queue);d.queue.submit=(commands)=>{window.gpuProof.submissions++;return submit(commands);};return d;
  };return a;
 };
});
await page.goto('http://127.0.0.1:4173/dashboard/field');
await page.waitForTimeout(10000);
const proof=await page.evaluate(()=>({gpu:window.gpuProof,body:document.body.innerText,canvas:[...document.querySelectorAll('canvas')].map(c=>({width:c.width,height:c.height}))}));
await page.screenshot({path:'../evidence/webgpu-checkpoint/gpu-initial.png'});
fs.writeFileSync('../evidence/webgpu-checkpoint/gpu-initial.json',JSON.stringify({errors,...proof},null,2));
console.log(JSON.stringify({errors,...proof},null,2));
await browser.close();
