import {beforeEach,afterEach,expect,it,vi} from 'vitest';
const fake=vi.hoisted(()=>({generate:vi.fn(),cancel:vi.fn(),local:true}));
vi.mock('../src/lib/web/model',()=>({isLocalModel:()=>fake.local,isQuoteMode:()=>true,generate:fake.generate}));
vi.mock('../src/lib/web/qwen',()=>({qwenReady:()=>true,cancelQwen:fake.cancel,watchQwen:()=>()=>{}}));
vi.mock('../src/lib/web/voice-cascade',()=>({localOllamaVoice:()=>undefined}));
beforeEach(async()=>{vi.resetModules();fake.local=true;fake.generate.mockReset();fake.cancel.mockReset();vi.stubGlobal('localStorage',{getItem:()=>null});const {VOICE_MODEL,saveSelectedModel}=await import('../src/lib/web/local-model');saveSelectedModel(VOICE_MODEL);});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
it('accepts a generated gentle question but rejects invented names, numbers and medical advice',async()=>{
 const {checkedFollowup}=await import('../src/lib/web/followup');
 const source='My sister Mia gets scared easily.';
 expect(checkedFollowup('Would you like to ask Mia what feels comfortable?',source)).toBeTruthy();
 expect(checkedFollowup('Would you like to ask Jessica about it?',source)).toBeUndefined();
 expect(checkedFollowup('Would you like to try 20 tickets?',source)).toBeUndefined();
 expect(checkedFollowup('Would you like to try medication?',source)).toBeUndefined();
 expect(checkedFollowup('Sure. To get started, can you tell me what feels comfortable?',source)).toBe('can you tell me what feels comfortable?');
 expect(checkedFollowup('Do you want to scare her off?',source)).toBeUndefined();
});
it('keeps optional voice local and refuses to call a hosted provider',async()=>{
 fake.local=false;const {generateFollowup}=await import('../src/lib/web/followup');
 expect(await generateFollowup('A new plan',['A saved fear.'])).toBeUndefined();expect(fake.generate).not.toHaveBeenCalled();
});
it('times out optional voice without affecting the already completed memory turn',async()=>{
 vi.useFakeTimers();fake.generate.mockReturnValue(new Promise(()=>{}));
 const {generateFollowup}=await import('../src/lib/web/followup');const pending=generateFollowup('A new plan',['A saved fear.']);
 await vi.advanceTimersByTimeAsync(10000);expect(await pending).toBeUndefined();expect(fake.cancel).toHaveBeenCalledOnce();
});
