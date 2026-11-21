import {expect,it,vi} from 'vitest';
import {observeRuntimeLog,runtimeFault,runtimeFeatures} from '../src/lib/web/runtime-diagnostics';
it.each([
 ['WebAssembly.compile(): Memory64 is not enabled','wasm-compile'],
 ['Cannot allocate WebAssembly.Memory','memory'],
 ['SharedArrayBuffer is not defined','isolation'],
 ['ShaderF16 feature is not supported','gpu-feature'],
 ['GPU device was lost','gpu-device'],
 ['Failed to fetch runtime asset','runtime-fetch'],
 ['The model could not finish opening.','load-timeout'],
 ['Cancelled.','cancelled'],
])('classifies startup failure %s without retaining its text',(message,code)=>{
 const fault=runtimeFault(new Error(message+' PRIVATE_TEXT'));expect(fault.code).toBe(code);
 expect(JSON.stringify(fault)).not.toContain('PRIVATE_TEXT');
});
it('forwards a cross-realm ErrorEvent while exposing only a fixed fault message',()=>{
 const observer={stage:vi.fn(),fail:vi.fn()};
 observeRuntimeLog('error',[{message:'Uncaught CompileError: WebAssembly.compile(): Memory64 is not enabled',filename:'blob:private'}],observer);
 expect(observer.fail).toHaveBeenCalledWith({code:'wasm-compile',message:'The browser could not compile the model runtime.'});
});
it('retains only recognized stage names and ignores arbitrary native content',()=>{
 const observer={stage:vi.fn(),fail:vi.fn()};
 for(const line of ['Loading "wllama.wasm" from "/assets/runtime.wasm"','Calling wllamaStart...','Loading model...','constructing llama_context','private user reply'])observeRuntimeLog('debug',[line],observer);
 expect(observer.stage.mock.calls).toEqual([['runtime'],['backend'],['tensors'],['context']]);expect(observer.fail).not.toHaveBeenCalled();
});
it('does not retain or forward logs without an active load observer',()=>{
 expect(observeRuntimeLog('error',[new Error('private')])).toBeUndefined();
});
it('probes actual module validation rather than assuming that constructing memory proves compilation works',()=>{
 const validate=vi.spyOn(WebAssembly,'validate').mockReturnValue(false);
 try{expect(runtimeFeatures().memory64Module).toBe(false);expect(validate).toHaveBeenCalledWith(new Uint8Array([0,97,115,109,1,0,0,0,5,3,1,4,1]));}finally{validate.mockRestore();}
});
