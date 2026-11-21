import {beforeEach,afterEach,expect,it,vi} from 'vitest';
const fake=vi.hoisted(()=>({create:vi.fn(),models:vi.fn(),download:vi.fn(),load:vi.fn(),chat:vi.fn(),exit:vi.fn()}));
vi.mock('../src/lib/web/qwen-runtime',()=>({createQwen:(observer:unknown)=>{fake.create(observer);return {
 isModelLoaded:()=>false,modelManager:{getModels:fake.models,getModelOrDownload:fake.download},
 loadModel:fake.load,createChatCompletion:fake.chat,exit:fake.exit,getNumThreads:()=>3,
};}}));
beforeEach(async()=>{
 vi.resetModules();for(const fn of Object.values(fake))fn.mockReset();
 const {BUILTIN_MODELS,saveSelectedModel}=await import('../src/lib/web/local-model');const model=BUILTIN_MODELS[4];saveSelectedModel(model);
 fake.models.mockResolvedValue([{url:model.url}]);fake.download.mockResolvedValue({size:model.bytes});
 fake.load.mockResolvedValue(undefined);fake.exit.mockResolvedValue(undefined);
 vi.stubGlobal('window',new EventTarget());vi.stubGlobal('crossOriginIsolated',true);vi.stubGlobal('navigator',{hardwareConcurrency:4});
});
afterEach(()=>vi.unstubAllGlobals());
it('loads Qwen3 0.6B through its cache with thinking disabled and leaves a CPU available',async()=>{
 const {loadQwen}=await import('../src/lib/web/qwen');const {BUILTIN_MODELS}=await import('../src/lib/web/local-model');
 await loadQwen();expect(fake.download.mock.calls[0][0]).toEqual({url:BUILTIN_MODELS[4].url});
 expect(fake.load.mock.calls[0][1]).toMatchObject({n_ctx:2048,n_threads:2,n_gpu_layers:0,n_batch:64,n_ubatch:32,warmup:false,cache_idle_slots:false});
 expect(fake.load.mock.calls[0][1]).toMatchObject({reasoning:false,default_template_kwargs:{enable_thinking:false}});
});
it('uses a small single-thread CPU context for the tiny voice even when WebGPU exists',async()=>{
 const adapter=vi.fn();vi.stubGlobal('navigator',{hardwareConcurrency:8,gpu:{requestAdapter:adapter}});
 const {VOICE_MODEL,saveSelectedModel}=await import('../src/lib/web/local-model');saveSelectedModel(VOICE_MODEL);fake.download.mockResolvedValue({size:VOICE_MODEL.bytes});
 const {loadQwen}=await import('../src/lib/web/qwen');await loadQwen(VOICE_MODEL);
 expect(adapter).not.toHaveBeenCalled();expect(fake.load.mock.calls[0][1]).toMatchObject({n_ctx:1024,n_threads:1,n_gpu_layers:0,n_parallel:1,jinja:true});
});
it('collects a complete streamed response before returning it to memory writes',async()=>{
 fake.chat.mockImplementation(async(options)=>{
  options.onData({prompt_progress:{processed:10},choices:[]});
  options.onData({choices:[{delta:{content:'{"reply":"Hello"}'},finish_reason:null}]});
  options.onData({choices:[{delta:{},finish_reason:'stop'}]});
 });
 const {qwenGenerate}=await import('../src/lib/web/qwen');
 expect(await qwenGenerate([{role:'user',content:'Hello'}],{})).toBe('{"reply":"Hello"}');
 expect(fake.chat.mock.calls[0][0]).toMatchObject({stream:true,return_progress:true,temperature:.7,top_p:.8,top_k:20,min_p:0,max_tokens:500,chat_template_kwargs:{enable_thinking:false}});
});
it('refuses a token-limited partial answer instead of saving partial memory',async()=>{
 fake.chat.mockImplementation(async(options)=>options.onData({choices:[{delta:{content:'{"reply":'},finish_reason:'length'}]}));
 const {qwenGenerate}=await import('../src/lib/web/qwen');
 await expect(qwenGenerate([{role:'user',content:'Hello'}],{})).rejects.toThrow('reply limit');
 expect(fake.exit).toHaveBeenCalled();
});
it('destroys a crashed generation worker and opens a new one for retry',async()=>{
 fake.chat.mockRejectedValueOnce(new Error('worker stopped')).mockImplementationOnce(async(options)=>options.onData({choices:[{delta:{content:'Hello'},finish_reason:'stop'}]}));
 const {qwenGenerate}=await import('../src/lib/web/qwen');
 await expect(qwenGenerate([{role:'user',content:'Hello'}])).rejects.toThrow('worker stopped');
 expect(fake.exit).toHaveBeenCalled();
 expect(await qwenGenerate([{role:'user',content:'Hello'}])).toBe('Hello');
 expect(fake.create).toHaveBeenCalledTimes(2);
});
it('cancel stops a stuck download immediately and permits retry',async()=>{
 fake.download.mockImplementationOnce(()=>new Promise(()=>{}));
 const {loadQwen,cancelQwen}=await import('../src/lib/web/qwen');
 const waiting=loadQwen();const rejected=expect(waiting).rejects.toThrow('Cancelled');
 await vi.waitFor(()=>expect(fake.download).toHaveBeenCalled());cancelQwen();await rejected;
 await loadQwen();expect(fake.load).toHaveBeenCalledTimes(1);expect(fake.exit).toHaveBeenCalled();
});
it('Send joins an in-progress preparation instead of creating another model worker',async()=>{
 let finish:()=>void=()=>{};
 fake.load.mockImplementationOnce(()=>new Promise<void>(resolve=>finish=resolve));
 fake.chat.mockImplementationOnce(async(options)=>options.onData({choices:[{delta:{content:'Hello'},finish_reason:'stop'}]}));
 const {loadQwen,qwenGenerate}=await import('../src/lib/web/qwen');
 const preparing=loadQwen();await vi.waitFor(()=>expect(fake.load).toHaveBeenCalledOnce());
 const reply=qwenGenerate([{role:'user',content:'Hello'}]);finish();
 await preparing;expect(await reply).toBe('Hello');expect(fake.create).toHaveBeenCalledOnce();
});
it('tries GPU acceleration and reuses cached weights on CPU when GPU loading fails',async()=>{
 vi.stubGlobal('navigator',{hardwareConcurrency:4,gpu:{requestAdapter:async()=>({isFallbackAdapter:false,features:new Set(['shader-f16'])})}});
 fake.load.mockRejectedValueOnce(new Error('GPU memory unavailable')).mockResolvedValue(undefined);
 const {loadQwen}=await import('../src/lib/web/qwen');await loadQwen();
 expect(fake.load.mock.calls.map(call=>call[1].n_gpu_layers)).toEqual([99999,0]);
 expect(fake.download).toHaveBeenCalledTimes(1);expect(fake.exit).toHaveBeenCalled();
});
it('adapts DeepSeek instructions and never exposes reasoning as the saved answer',async()=>{
 const {BUILTIN_MODELS,saveSelectedModel}=await import('../src/lib/web/local-model');
 const deepseek=BUILTIN_MODELS[1];saveSelectedModel(deepseek);fake.download.mockResolvedValue({size:deepseek.bytes});
 fake.chat.mockImplementation(async(options)=>{
  options.onData({choices:[{delta:{reasoning_content:'private model deliberation'},finish_reason:null}]});
  options.onData({choices:[{delta:{content:'{"reply":"Hello"}'},finish_reason:'stop'}]});
 });
 const {qwenGenerate}=await import('../src/lib/web/qwen');
 const result=await qwenGenerate([{role:'system',content:'Stara instructions'},{role:'user',content:'Hello'}],{});
 expect(result).toBe('{"reply":"Hello"}');
 const options=fake.chat.mock.calls[0][0];expect(options.temperature).toBe(.6);expect(options.max_tokens).toBe(1500);
 expect(options.messages).toEqual([{role:'user',content:'Stara instructions\n\nHello'}]);
});
it('does not download a large phone model when the GPU lacks required f16 support',async()=>{
 vi.stubGlobal('navigator',{userAgent:'iPhone Safari',hardwareConcurrency:6,gpu:{requestAdapter:async()=>({features:new Set()})}});
 const {BUILTIN_MODELS}=await import('../src/lib/web/local-model');
 const {loadQwen}=await import('../src/lib/web/qwen');await expect(loadQwen(BUILTIN_MODELS[0])).rejects.toThrow('cannot accelerate');
 expect(fake.download).not.toHaveBeenCalled();expect(fake.load).not.toHaveBeenCalled();
});
it('uses bounded GPU batches on phones and never automatically starts a heavy CPU fallback',async()=>{
 vi.stubGlobal('navigator',{userAgent:'iPhone Safari',hardwareConcurrency:6,gpu:{requestAdapter:async()=>({features:new Set(['shader-f16'])})}});
 fake.load.mockRejectedValueOnce(new Error('GPU allocation failed'));
 const {BUILTIN_MODELS}=await import('../src/lib/web/local-model');fake.download.mockResolvedValue({size:BUILTIN_MODELS[0].bytes});
 const {loadQwen}=await import('../src/lib/web/qwen');await expect(loadQwen(BUILTIN_MODELS[0])).rejects.toThrow('automatic CPU fallback was stopped');
 expect(fake.load.mock.calls).toHaveLength(1);expect(fake.load.mock.calls[0][1]).toMatchObject({n_gpu_layers:8,n_batch:32,n_ubatch:16,warmup:false});
 expect(fake.exit).toHaveBeenCalled();
});
it('offloads the small default model completely on compatible phone GPUs with bounded batches',async()=>{
 vi.stubGlobal('navigator',{userAgent:'iPhone Safari',hardwareConcurrency:6,gpu:{requestAdapter:async()=>({features:new Set(['shader-f16'])})}});
 const {loadQwen}=await import('../src/lib/web/qwen');await loadQwen();
 expect(fake.load.mock.calls[0][1]).toMatchObject({n_gpu_layers:99999,n_batch:32,n_ubatch:16});
});
it('allows CPU only when explicitly requested for a large phone model',async()=>{
 vi.stubGlobal('navigator',{userAgent:'iPhone Safari',hardwareConcurrency:6});
 const {loadQwen}=await import('../src/lib/web/qwen');await loadQwen(undefined,{cpu:true});
 expect(fake.load.mock.calls[0][1]).toMatchObject({n_gpu_layers:0,n_batch:32,n_ubatch:16});
});
it('rejects a dead worker immediately instead of waiting for the opening watchdog',async()=>{
 fake.load.mockImplementationOnce(()=>{
  fake.create.mock.calls[0][0].fail({code:'wasm-compile',message:'The browser could not compile the model runtime.'});
  return new Promise(()=>{});
 });
 const {loadQwen,qwenDiagnostics}=await import('../src/lib/web/qwen');
 await expect(loadQwen()).rejects.toThrow('[wasm-compile; runtime]');
 expect(fake.exit).toHaveBeenCalled();
 expect(JSON.parse(qwenDiagnostics()).faults[0]).toMatchObject({code:'wasm-compile',stage:'runtime'});
 // Failure is recoverable without deleting cached weights or saved memories.
 fake.load.mockResolvedValue(undefined);await loadQwen();
});
it('records actual startup stages without retaining an error payload or model label',async()=>{
 fake.load.mockImplementationOnce(()=>{
  fake.create.mock.calls[0][0].stage('tensors');
  throw new Error('Failed to allocate private-therapy-notes.gguf token SECRET_CONTENT');
 });
 const {loadQwen,qwenDiagnostics}=await import('../src/lib/web/qwen');
 const {BUILTIN_MODELS}=await import('../src/lib/web/local-model');
 await expect(loadQwen({...BUILTIN_MODELS[4],label:'private-therapy-notes.gguf'})).rejects.toThrow('Failed to allocate');
 const report=qwenDiagnostics();expect(report).not.toContain('therapy');expect(report).not.toContain('SECRET_CONTENT');
 expect(JSON.parse(report).faults[0]).toMatchObject({code:'memory',stage:'tensors'});
});
