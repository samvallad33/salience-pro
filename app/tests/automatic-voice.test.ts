import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const fake=vi.hoisted(()=>({load:vi.fn(),cancel:vi.fn(),local:true}));
vi.mock('../src/lib/web/qwen',()=>({loadQwen:fake.load,cancelQwen:fake.cancel}));
vi.mock('../src/lib/web/model',()=>({isLocalModel:()=>fake.local}));
beforeEach(()=>{
 vi.resetModules();fake.load.mockReset().mockResolvedValue(undefined);fake.cancel.mockReset();fake.local=true;
 const values=new Map();vi.stubGlobal('localStorage',{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value)});
 vi.stubGlobal('navigator',{});
});
afterEach(()=>vi.unstubAllGlobals());
it('prepares only the pinned tiny voice once and never gates the caller',async()=>{
 const {saveSelectedModel,VOICE_MODEL}=await import('../src/lib/web/local-model');saveSelectedModel(VOICE_MODEL);
 fake.load.mockReturnValue(new Promise(()=>{}));const {startAutomaticVoice}=await import('../src/lib/web/automatic-voice');
 expect(startAutomaticVoice()).toBeUndefined();startAutomaticVoice();expect(fake.load).toHaveBeenCalledOnce();
 expect(fake.load.mock.calls[0][0].bytes).toBe(77571936);
});
it('honors save-data, explicit larger model choices, and hosted privacy choices',async()=>{
 const {startAutomaticVoice}=await import('../src/lib/web/automatic-voice');
 vi.stubGlobal('navigator',{connection:{saveData:true}});startAutomaticVoice();expect(fake.load).not.toHaveBeenCalled();
 vi.stubGlobal('navigator',{});const {saveSelectedModel,BUILTIN_MODELS}=await import('../src/lib/web/local-model');saveSelectedModel(BUILTIN_MODELS[0]);startAutomaticVoice();expect(fake.load).not.toHaveBeenCalled();
 fake.local=false;startAutomaticVoice();expect(fake.load).not.toHaveBeenCalled();
});
it('makes stop effective even when browser settings cannot be persisted',async()=>{
 vi.stubGlobal('localStorage',{getItem:()=>{throw new Error('Blocked');},setItem:()=>{throw new Error('Blocked');}});
 const {startAutomaticVoice,setAutomaticVoice,automaticVoiceEnabled}=await import('../src/lib/web/automatic-voice');
 setAutomaticVoice(false);expect(automaticVoiceEnabled()).toBe(false);startAutomaticVoice();expect(fake.load).not.toHaveBeenCalled();expect(fake.cancel).toHaveBeenCalledOnce();
});
