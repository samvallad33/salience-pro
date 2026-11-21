import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const fake=vi.hoisted(()=>({generate:vi.fn(),ready:false,cancel:vi.fn()}));
vi.mock('../src/lib/web/model',()=>({generate:fake.generate}));
vi.mock('../src/lib/web/qwen',()=>({qwenReady:()=>fake.ready,cancelQwen:fake.cancel}));
beforeEach(async()=>{vi.resetModules();fake.ready=false;fake.generate.mockReset();fake.cancel.mockReset();vi.stubGlobal('localStorage',{getItem:()=>null});const {saveSelectedModel,VOICE_MODEL}=await import('../src/lib/web/local-model');saveSelectedModel(VOICE_MODEL);});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
const answer=()=>({reply:'Original exact quote reply',quotes:['My sister Mia gets scared easily.'],memory:'unchanged',tags:['person:Mia'],kind:'note',health:false,came_back:[{id:'mem-real',reason:'a real connection'}]});
it('does not invoke the model while it is absent, downloading, failed, or not ready',async()=>{
 const {optionalVoice}=await import('../src/lib/web/instant');const result=answer();
 expect(await optionalVoice(result,'A plan')).toBe(false);expect(fake.generate).not.toHaveBeenCalled();expect(result.reply).toBe('Original exact quote reply');
});
it('permits the tiny model to select phrasing without changing quotes, tags or facts',async()=>{
 fake.ready=true;fake.generate.mockResolvedValue('{"style":"gentle","memory":"invented"}');
 const {optionalVoice}=await import('../src/lib/web/instant');const result=answer();
 expect(await optionalVoice(result,'A plan')).toBe(true);
 expect(result.reply).toContain(result.quotes[0]);expect(result.reply).not.toContain('invented');
 expect(result.memory).toBe('unchanged');expect(result.tags).toEqual(['person:Mia']);expect(result.came_back[0].id).toBe('mem-real');
});
it('bounds a stalled optional voice and retains the immediate quote response',async()=>{
 vi.useFakeTimers();fake.ready=true;fake.generate.mockReturnValue(new Promise(()=>{}));
 const {optionalVoice}=await import('../src/lib/web/instant');const result=answer();const pending=optionalVoice(result,'A plan');
 await vi.advanceTimersByTimeAsync(1200);expect(await pending).toBe(false);expect(fake.cancel).toHaveBeenCalledOnce();expect(result.reply).toBe('Original exact quote reply');
});
