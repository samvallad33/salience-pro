import {beforeEach,afterEach,expect,it,vi} from 'vitest';
const tiny=vi.hoisted(()=>vi.fn());
vi.mock('../src/lib/web/model',()=>({isLocalModel:()=>true,isQuoteMode:()=>true}));
vi.mock('../src/lib/web/automatic-voice',()=>({automaticVoiceEnabled:()=>true,startAutomaticVoice:tiny}));
beforeEach(()=>{vi.resetModules();tiny.mockReset();vi.stubGlobal('navigator',{});vi.stubGlobal('fetch',vi.fn());});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
it('starts the tiny voice on phones without probing loopback',async()=>{
 vi.stubGlobal('navigator',{userAgent:'iPhone Safari'});const {startVoiceCascade}=await import('../src/lib/web/voice-cascade');
 expect(startVoiceCascade()).toBeUndefined();expect(tiny).toHaveBeenCalledOnce();expect(fetch).not.toHaveBeenCalled();
});
it('does not trigger a new local-network permission prompt',async()=>{
 vi.stubGlobal('navigator',{permissions:{query:async()=>({state:'prompt'})}});const {startVoiceCascade}=await import('../src/lib/web/voice-cascade');startVoiceCascade();
 await vi.waitFor(()=>expect(tiny).toHaveBeenCalledOnce());expect(fetch).not.toHaveBeenCalled();
});
it('falls through after 800ms if desktop Ollama never responds',async()=>{
 vi.useFakeTimers();vi.mocked(fetch).mockReturnValue(new Promise(()=>{}));const {startVoiceCascade}=await import('../src/lib/web/voice-cascade');
 expect(startVoiceCascade()).toBeUndefined();await vi.advanceTimersByTimeAsync(800);
 expect(tiny).toHaveBeenCalledOnce();expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:11434/api/tags',expect.objectContaining({credentials:'omit'}));
 expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true);
});
it('uses an existing supported local model without downloading a second one',async()=>{
 vi.mocked(fetch).mockResolvedValue(Response.json({models:[{name:'qwen2.5:1.5b'}]}));const {startVoiceCascade,localOllamaVoice}=await import('../src/lib/web/voice-cascade');startVoiceCascade();
 await vi.waitFor(()=>expect(localOllamaVoice()).toBe('qwen2.5:1.5b'));expect(tiny).not.toHaveBeenCalled();
});
