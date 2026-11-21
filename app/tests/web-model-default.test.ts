import {afterEach,expect,it,vi} from 'vitest';
afterEach(()=>vi.unstubAllGlobals());
it('defaults to Pure STRATA Reflex (Instant local) without an import-time download',async()=>{
 vi.resetModules();vi.stubGlobal('localStorage',{getItem:()=>null});
 const network=vi.fn();vi.stubGlobal('fetch',network);
 const model=await import('../src/lib/web/model');
 expect(model.isLocalModel()).toBe(true);expect(model.currentModel()).toBe('Instant local · Rust memory');expect(model.isQuoteMode()).toBe(true);
 expect((await import('../src/lib/web/local-model')).DEFAULT_MODEL.bytes).toBe(491400032);
 expect(network).not.toHaveBeenCalled();
});
it('honors someone who explicitly chose hosted AI',async()=>{
 vi.resetModules();vi.stubGlobal('localStorage',{getItem:()=> 'hosted'});
 const model=await import('../src/lib/web/model');expect(model.isLocalModel()).toBe(false);
 expect(model.currentModel()).toContain('hosted');
});
it('an explicit local-provider recovery retains the selected model and never calls hosted inference',async()=>{
 vi.resetModules();const values=new Map([['stara.web.provider','hosted'],['stara.web.local-model','qwen3-06b'],['stara.web.chat-v2','1']]);
 vi.stubGlobal('location',new URL('https://stara.test/?provider=local'));
 vi.stubGlobal('localStorage',{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value)});
 const network=vi.fn();vi.stubGlobal('fetch',network);
 const model=await import('../src/lib/web/model');expect(model.isLocalModel()).toBe(true);expect(model.isQuoteMode()).toBe(false);
 expect(values.get('stara.web.local-model')).toBe('qwen3-06b');expect(values.get('stara.web.provider')).toBe('qwen');expect(network).not.toHaveBeenCalled();
});
it('preserves hosted quota codes for the on-device recovery action',async()=>{
 vi.resetModules();vi.stubGlobal('location',new URL('https://stara.test/'));vi.stubGlobal('localStorage',{getItem:()=> 'hosted'});
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({error:'Hosted allowance used.',code:'hosted_quota'},{status:429})));
 const model=await import('../src/lib/web/model');await expect(model.generate([{role:'user',content:'Hello'}])).rejects.toMatchObject({code:'hosted_quota'});
});
it('keeps the tiny voice selection',async()=>{
 vi.resetModules();vi.stubGlobal('localStorage',{getItem:(key:string)=>key==='stara.web.local-model'?'smollm2-135m':null});
 const model=await import('../src/lib/web/local-model');expect(model.activeModelId()).toBe('smollm2-135m');
});
it('an explicit Qwen3 link selects real chat while preserving saved data and cached models',async()=>{
 vi.resetModules();const values=new Map([['stara.web.provider','quote'],['stara.web.local-model','qwen25-15b']]);
 vi.stubGlobal('location',new URL('https://stara.test/?model=qwen3-06b'));
 vi.stubGlobal('localStorage',{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value)});
 const model=await import('../src/lib/web/model');expect(model.isQuoteMode()).toBe(false);expect(model.currentModel()).toContain('Qwen3 0.6B');
 expect(values.get('stara.web.provider')).toBe('qwen');expect(values.get('stara.web.local-model')).toBe('qwen3-06b');
});
it('can explicitly switch from hosted to quote mode without downloading a model',async()=>{
 vi.resetModules();const values=new Map([['stara.web.provider','hosted']]);
 vi.stubGlobal('window',new EventTarget());vi.stubGlobal('localStorage',{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value)});
 const network=vi.fn();vi.stubGlobal('fetch',network);
 const model=await import('../src/lib/web/model');await model.selectInstant();
 expect(model.isLocalModel()).toBe(true);expect(model.currentModel()).toBe('Instant local · Rust memory');
 expect(values.get('stara.web.auto-voice')).toBe('on');expect(network).not.toHaveBeenCalled();
});
it('does not switch providers in the middle of a hosted reply',async()=>{
 vi.resetModules();vi.stubGlobal('localStorage',{getItem:()=> 'hosted'});
 let finish:(value:Response)=>void=()=>{};
 vi.stubGlobal('fetch',vi.fn(()=>new Promise<Response>(resolve=>finish=resolve)));
 const model=await import('../src/lib/web/model');
 const pending=model.generate([{role:'user',content:'Hello'}]);
 await expect(model.selectModel(true)).rejects.toThrow('current reply');
 finish(Response.json({text:'Hello'}));await pending;
 expect(model.isLocalModel()).toBe(false);
});
