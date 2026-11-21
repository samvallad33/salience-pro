import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const fake=vi.hoisted(()=>({compat:false,config:undefined as any}));
vi.mock('@wllama/wllama',()=>({Wllama:class{
 constructor(_paths:unknown,config:unknown){fake.config=config;}
 setCompat(){}
 getWorkerResources(){return {wasmPath:'https://stara.test/main.wasm',compat:fake.compat};}
}}));
beforeEach(()=>{fake.compat=false;vi.stubGlobal('document',{baseURI:'https://stara.test/'});});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
it('uses compat assets if the browser cannot validate an actual Memory64 module',async()=>{
 vi.spyOn(WebAssembly,'validate').mockReturnValue(false);
 const {createQwen}=await import('../src/lib/web/qwen-runtime');
 const resources=createQwen().getWorkerResources();
 expect(resources.compat).toBe(true);expect(resources.wasmPath).not.toBe('https://stara.test/main.wasm');
 expect((resources.jsPath as {code:string}).code).toContain('wasm');
});
it('preserves a supported main build and the SDK’s existing compat selection',async()=>{
 vi.spyOn(WebAssembly,'validate').mockReturnValue(true);
 const {createQwen}=await import('../src/lib/web/qwen-runtime');
 expect(createQwen().getWorkerResources()).toEqual({wasmPath:'https://stara.test/main.wasm',compat:false});
 fake.compat=true;expect(createQwen().getWorkerResources().compat).toBe(true);
});
it('routes actual SDK error-logger calls into the startup failure observer',async()=>{
 const observer={stage:vi.fn(),fail:vi.fn()};
 const {createQwen}=await import('../src/lib/web/qwen-runtime');createQwen(observer);
 fake.config.logger.error({message:'Uncaught CompileError: WebAssembly.compile(): Memory64 is not enabled'});
 expect(observer.fail).toHaveBeenCalledWith({code:'wasm-compile',message:'The browser could not compile the model runtime.'});
});
