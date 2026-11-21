// Technical startup facts only. Never retain raw logs, prompts, file names or replies.
export type LoadStage='checking'|'download'|'runtime'|'backend'|'tensors'|'context'|'ready';
export type FaultCode='wasm-compile'|'memory'|'isolation'|'gpu-feature'|'gpu-device'|'runtime-fetch'|'worker'|'load-timeout'|'cancelled'|'load';
export type RuntimeFault={code:FaultCode;message:string};
export type RuntimeObserver={stage:(stage:LoadStage)=>void;fail:(fault:RuntimeFault)=>void};
const messages:Record<FaultCode,string>={
 'wasm-compile':'The browser could not compile the model runtime.',
 memory:'The model runtime could not allocate the memory it needs.',
 isolation:'The browser could not start the model’s shared memory.',
 'gpu-feature':'The model runtime requires a GPU feature this browser did not provide.',
 'gpu-device':'The model’s GPU device failed or was lost.',
 'runtime-fetch':'The browser could not fetch a model runtime asset.',
 worker:'The model worker stopped with an error.',
 'load-timeout':'The model did not finish opening before its startup deadline.',
 cancelled:'Model preparation was cancelled.',
 load:'The model could not finish opening.',
};
function text(value:unknown):string{
 if(typeof value==='string')return value;
 if(value&&typeof value==='object'&&'message' in value&&typeof value.message==='string')return value.message;
 return '';
}
export function runtimeFault(value:unknown,worker=false):RuntimeFault{
 const line=text(value);
 const code:FaultCode=/cancelled/i.test(line)?'cancelled':
  /could not finish opening|startup deadline/i.test(line)?'load-timeout':
  /sharedarraybuffer|cross.origin isolat|shared memory/i.test(line)?'isolation':
  /shader.?f16|unsupported.*feature|feature.*not supported/i.test(line)?'gpu-feature':
  /out of memory|cannot allocate|allocation fail|failed to allocate|memory access out of bounds|buffer.*(?:too large|allocat)/i.test(line)?'memory':
  /compileerror|webassembly\.(?:compile|instantiate)|memory64 is not enabled|wasm.*(?:compil|validat)/i.test(line)?'wasm-compile':
  /device.*lost|gpu.*(?:fail|error)|webgpu.*(?:fail|error)/i.test(line)?'gpu-device':
  /failed to fetch|networkerror|fetch.*(?:fail|error)/i.test(line)?'runtime-fetch':worker?'worker':'load';
 return {code,message:messages[code]};
}
export function observeRuntimeLog(level:'debug'|'log'|'warn'|'error',values:unknown[],observer?:RuntimeObserver){
 if(!observer)return;
 // The SDK sends ErrorEvent to logger.error on an uncaught worker error.
 // Forward it so a dead worker does not remain pending until our watchdog.
 if(level==='error'){
  const first=values.find(value=>text(value));
  observer.fail(runtimeFault(first,true));
  return;
 }
 for(const value of values){
  const line=text(value);
  if(/constructing llama_context|llama_context:.*n_ctx/i.test(line))observer.stage('context');
  else if(/loading model|load_tensors:|loading model tensors/i.test(line))observer.stage('tensors');
  else if(/Calling wllamaStart/i.test(line))observer.stage('backend');
  else if(/Loading ["']wllama\.wasm/i.test(line))observer.stage('runtime');
 }
}
export function runtimeFeatures(){
 let memory64Module=false;
 try{memory64Module=WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,5,3,1,4,1]));}catch{/* Feature unavailable. */}
 return {
  isolated:typeof crossOriginIsolated!=='undefined'&&crossOriginIsolated,
  sharedArrayBuffer:typeof SharedArrayBuffer!=='undefined',
  jspi:!!(WebAssembly as typeof WebAssembly&{Suspending?:unknown}).Suspending,
  memory64Module,
 };
}
