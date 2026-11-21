import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {IDBFactory} from 'fake-indexeddb';
import {readFileSync} from 'node:fs';
const fake=vi.hoisted(()=>({generate:vi.fn(),quote:vi.fn()}));
vi.mock('../src/lib/web/qwen',()=>({qwenReady:()=>true,qwenGenerate:fake.generate}));
vi.mock('../src/lib/web/instant',async()=>({...await vi.importActual<typeof import('../src/lib/web/instant')>('../src/lib/web/instant'),quoteAnswer:fake.quote}));
let invoke:typeof import('../src/lib/web/owner').invoke;
beforeEach(async()=>{
 vi.resetModules();fake.generate.mockReset();fake.quote.mockReset();
 const actual=await vi.importActual<typeof import('../src/lib/web/instant')>('../src/lib/web/instant');fake.quote.mockImplementation(actual.quoteAnswer);
 vi.stubGlobal('localStorage',{getItem:(key:string)=>key==='stara.web.provider'?'qwen':key==='stara.web.local-model'?'qwen3-06b':null});vi.stubGlobal('indexedDB',new IDBFactory());vi.stubGlobal('navigator',{});vi.stubGlobal('location',new URL('https://stara.test'));
 const core=await import('../src/lib/web/instant-core/salience_web_core');core.initSync({module:readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm',import.meta.url))});
 invoke=(await import('../src/lib/web/owner')).invoke;await invoke('prefs_set',{request:{adult:true,health:false}});
});
afterEach(()=>vi.unstubAllGlobals());
it('sends each normal turn to the actual model interface even when it is not yet prepared',async()=>{
 fake.generate.mockResolvedValueOnce(JSON.stringify({reply:'That sounds like a difficult day. What happened?'}));
 const first=await invoke<any>('companion_turn',{request:{message:'I had a difficult day.',history:[]}});
 fake.generate.mockResolvedValueOnce(JSON.stringify({reply:'For a quick dinner, what ingredients do you have?'}));
 const second=await invoke<any>('companion_turn',{request:{message:'Can you help me plan dinner?',history:[]}});
 expect(first.reply).toBe('That sounds like a difficult day. What happened?');expect(second.reply).toBe('For a quick dinner, what ingredients do you have?');
 expect(fake.generate).toHaveBeenCalledTimes(2);expect(fake.quote).toHaveBeenCalledTimes(2);expect(first.model).toContain('Qwen3 0.6B');
});
it('reports a stopped voice without substituting a templated conversation or losing the admitted source',async()=>{
 fake.generate.mockRejectedValue(new Error('Model preparation failed'));
 const result=await invoke<any>('companion_turn',{request:{message:'Tell me something about my day.',history:[]}});
 expect(result.voice_error).toBe('Model preparation failed');expect(result.reply).toBe('');expect(result.saved.memory).toBe('Tell me something about my day.');expect((await invoke<any>('memories_field')).total).toBe(1);
});
it('routes exact source facts in real Rust while Qwen writes the reply',async()=>{
 const message='My little sister Mia gets scared really easily.';
 fake.generate.mockResolvedValueOnce(JSON.stringify({reply:'What tends to frighten her?'}));
 const first=await invoke<any>('companion_turn',{request:{message,history:[],remember:true}});
 expect(first.saved.memory).toBe(message);expect(first.saved.tags).toContain('person:Mia');
 fake.generate.mockResolvedValueOnce(JSON.stringify({reply:'Since Mia gets scared easily, ask whether she would enjoy this first.'}));
 const second=await invoke<any>('companion_turn',{request:{message:'Taking Mia to a haunted house.',history:[],remember:true}});
 expect(second.came_back[0].memory_id).toBe(first.saved.id);
 expect(second.used).toEqual([first.saved.id]);
 expect(fake.quote).toHaveBeenCalledTimes(2);
 const [messages,schema]=fake.generate.mock.calls.at(-1)!;
 expect(schema.required).toEqual(['reply']);
 expect(messages[0].content).toContain('MEMORY EVIDENCE');expect(messages[0].content).toContain(first.saved.id);
 expect(second.memoryEngine).toBe('browser-h2sk-v1');expect(second.memoryProof).toMatch(/^[a-f0-9]{64}$/);
 await invoke('rsb_undo',{request:{id:second.came_back[0].receipt_id}});
 expect((await invoke<any>('owner_memory',{request:{id:first.saved.id}})).importance).toBe(1);
});
it('rejects model-invented fields while preserving only the actual user source',async()=>{
 fake.generate.mockResolvedValue(JSON.stringify({reply:'Hello',health:false,came_back:[{id:'m99',reason:'Invented'}]}));
 const result=await invoke<any>('companion_turn',{request:{message:'My sister Mia likes music.',history:[],remember:true}});
 expect(result.voice_error).toContain('invalid reply');expect(result.came_back).toEqual([]);expect(result.saved.memory).toBe('My sister Mia likes music.');
 expect((await invoke<any>('rsb_receipts')).receipts).toEqual([]);expect((await invoke<any>('memories_field')).total).toBe(1);
});
it('retains off-record and medical-consent gates with source preservation',async()=>{
 fake.generate.mockResolvedValue(JSON.stringify({reply:'Understood.'}));
 expect((await invoke<any>('companion_turn',{request:{message:'My sister Mia lives in Portland.',remember:false}})).saved).toBeNull();
 const health=await invoke<any>('companion_turn',{request:{message:'My sister Mia has a peanut allergy.',remember:true}});
 expect(health.save_skipped).toBe('health_consent');expect((await invoke<any>('memories_field')).total).toBe(0);
});
it('extracts person tag from raw first message and recalls preference on bday party with role binding and no false reassurance',async()=>{
 const message='Elena hates surprises';
 fake.generate.mockResolvedValueOnce(JSON.stringify({reply:'Understood, I will keep that in mind.'}));
 const first=await invoke<any>('companion_turn',{request:{message,history:[],remember:true}});
 expect(first.saved.memory).toBe(message);
 expect(first.saved.tags).toContain('person:Elena');
 expect(first.saved.tags).toContain('avoid:surprises');

 fake.generate.mockResolvedValueOnce(JSON.stringify({reply:'Since Elena hates surprises, is this something she would enjoy, or is it a surprise?'}));
 const second=await invoke<any>('companion_turn',{request:{message:'huge bday party with Elena',history:[],remember:true}});
 expect(second.came_back.length).toBeGreaterThan(0);
 expect(second.came_back[0].memory_id).toBe(first.saved.id);
 expect(second.used).toEqual([first.saved.id]);

 const [messages]=fake.generate.mock.calls.at(-1)!;
 expect(messages[0].content).toContain('MEMORY EVIDENCE');
 expect(messages[0].content).toContain(first.saved.id);
 expect(messages[0].content).toContain('ROLE BINDING');
 expect(messages[0].content).toContain('Elena');
 expect(messages[0].content).toMatch(/talking ABOUT|NOT the user|NEVER address/i);
 expect(messages[0].content).toMatch(/false reassurance/i);
 expect(messages[1].content).toBe('huge bday party with Elena');
});
it('detects role mistake when model addresses user as third party and retries/corrects',async()=>{
 const message='Elena hates surprises';
 fake.generate.mockResolvedValueOnce(JSON.stringify({reply:'Understood.'}));
 const first=await invoke<any>('companion_turn',{request:{message,history:[],remember:true}});
 
 // Model mistakenly addresses the user as Elena in first attempt, then fixes it on retry
 fake.generate.mockResolvedValueOnce(JSON.stringify({reply:'Elena, you are going to have a fantastic time!'}));
 fake.generate.mockResolvedValueOnce(JSON.stringify({reply:'Since Elena hates surprises, is this party something she would enjoy?'}));
 
 const second=await invoke<any>('companion_turn',{request:{message:'huge bday party with Elena',history:[],remember:true}});
 expect(fake.generate).toHaveBeenCalledTimes(3);
 expect(second.reply).toBe('Since Elena hates surprises, is this party something she would enjoy?');
});
