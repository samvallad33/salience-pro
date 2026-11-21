// Loaded only when someone prepares Qwen or sends their first local turn.
import {Wllama} from '@wllama/wllama';
import wasm from '@wllama/wllama/esm/wasm/wllama.wasm?url';
import compatWasm from '@wllama/wllama-compat/wasm/wllama.wasm?url';
import compatWorker from '@wllama/wllama-compat/wasm/wllama.js?raw';
import {observeRuntimeLog,runtimeFeatures,type RuntimeObserver} from './runtime-diagnostics';
// The SDK's Memory64 probe only constructs a Memory object. Also require the
// browser to validate an actual Memory64 module before choosing that build.
// Keep this local to our instance: never alter browser WebAssembly globals.
class VerifiedWllama extends Wllama{
 forceCompat=false;
 override getWorkerResources(){
  const resources=super.getWorkerResources();
  if(resources.compat||!this.forceCompat&&runtimeFeatures().memory64Module)return resources;
  return {...resources,compat:true,wasmPath:new URL(compatWasm,document.baseURI).href,jsPath:{code:compatWorker}};
 }
}
export function createQwen(observer?:RuntimeObserver,options?:{compat?:boolean}){
 const engine=new VerifiedWllama({default:wasm},{allowOffline:true,suppressNativeLog:false,logger:{
  debug:(...values)=>observeRuntimeLog('debug',values,observer),
  log:(...values)=>observeRuntimeLog('log',values,observer),
  warn:(...values)=>observeRuntimeLog('warn',values,observer),
  error:(...values)=>observeRuntimeLog('error',values,observer),
 }});
 engine.setCompat({wasm:compatWasm,worker:{code:compatWorker}},'firefox_safari');
 engine.forceCompat=!!options?.compat;
 return engine;
}
