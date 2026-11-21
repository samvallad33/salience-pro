// Opt-in real-weight test. This exercises Stara's actual owner/Rust-WASM
// memory pipeline with the exact pinned GGUF served by a native Ollama runner.
// It does not certify the separate browser worker or a physical iPhone.
import {afterEach,expect,it,vi} from 'vitest';
import {IDBFactory} from 'fake-indexeddb';
import {readFileSync,writeFileSync} from 'node:fs';
const qa=vi.hoisted(()=>({calls:0,timings:[] as number[],prompts:[] as unknown[]}));
vi.mock('../src/lib/web/qwen',()=>({qwenReady:()=>true,qwenGenerate:async(messages:unknown,schema:unknown,options?:{maxTokens?:number})=>{
 const started=performance.now();qa.calls++;qa.prompts.push(messages);
 const response=await fetch('http://127.0.0.1:11434/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:'stara-ship-check',messages,format:schema,stream:false,keep_alive:'5m',options:{num_ctx:4096,num_predict:options?.maxTokens??140,temperature:.2,num_thread:2}}),signal:AbortSignal.timeout(180000)});
 const result=await response.json();if(!response.ok||result.error)throw new Error(result.error??'Native model failed.');
 qa.timings.push(Math.round(performance.now()-started));return result.message.content;
}}));
afterEach(()=>vi.unstubAllGlobals());
it.skipIf(process.env.STARA_REAL_LOCAL_QA!=='1')('actual Qwen weights reply with Mia evidence, real importance and Undo',async()=>{
 vi.resetModules();qa.calls=0;qa.timings=[];qa.prompts=[];
 const values=new Map([['stara.web.provider','qwen'],['stara.web.local-model','qwen25-05b'],['stara.web.chat-v2','1']]);
 vi.stubGlobal('localStorage',{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value)});
 vi.stubGlobal('indexedDB',new IDBFactory());vi.stubGlobal('navigator',{});vi.stubGlobal('location',new URL('https://stara.test/'));
 const core=await import('../src/lib/web/instant-core/salience_web_core');core.initSync({module:readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm',import.meta.url))});
 const {invoke}=await import('../src/lib/web/owner');await invoke('prefs_set',{request:{adult:true,health:false}});
 const send=(message:string)=>invoke<any>('companion_turn',{request:{message,history:[],remember:true,today:'2026-11-06',user:'Fictional QA'}});
 const first=await send('My little sister Mia gets scared really easily.');
 console.log('Actual first reply:',first.reply||first.voice_error);
 expect(first.voice_error).toBeUndefined();expect(first.reply.trim()).not.toBe('');expect(first.saved.memory).toBe('My little sister Mia gets scared really easily.');expect(first.saved.tags).toContain('person:Mia');
 const second=await send('Taking Mia to the big haunted house for Halloween on Saturday!');
 console.log('Actual recall reply:',second.reply||second.voice_error);
 writeFileSync(new URL('../../.test-tmp/native-qwen-live-result.json',import.meta.url),JSON.stringify({first,second,prompts:qa.prompts,timingsMs:qa.timings},null,2));
 expect(second.voice_error).toBeUndefined();expect(second.reply).toMatch(/Mia/i);expect(second.reply).toMatch(/scar|fear|fright|overwhelm|sensitive/i);
 // Accept natural paraphrases, while requiring a considerate action rather
 // than a generic haunted-house reference or enthusiastic reassurance.
 expect(second.reply).toMatch(/check|ask|comfort|reconsider|adjust|alternative|gentler|before (?:taking|going|proceeding)/i);
 expect(second.reply).not.toMatch(/I'm sure.*(?:great|love|enjoy)|will (?:love|enjoy)/i);
 const raised=second.came_back.find((row:{memory_id:string})=>row.memory_id===first.saved.id);expect(raised).toBeDefined();expect(raised.receipt_id).toMatch(/^eff-/);expect(raised.new_score).toBeGreaterThan(raised.old_score);
 expect((await invoke<any>('owner_memory',{request:{id:first.saved.id}})).importance).toBe(raised.new_score);
 await invoke('rsb_undo',{request:{id:raised.receipt_id}});expect((await invoke<any>('owner_memory',{request:{id:first.saved.id}})).importance).toBe(raised.old_score);
 const third=await send('Taking Mia to an acoustic concert tonight.');
 console.log('Actual control reply:',third.reply||third.voice_error);
 expect(third.voice_error).toBeUndefined();expect(third.reply.trim()).not.toBe('');expect(third.came_back.some((row:{memory_id:string})=>row.memory_id===first.saved.id)).toBe(false);
 expect(qa.calls).toBe(3);
 const report={runtime:'native Ollama runner; browser worker not certified',model:'exact pinned Qwen2.5 0.5B Q4_K_M GGUF',first,second,third,undo:true,generationCalls:qa.calls,timingsMs:qa.timings,prompts:qa.prompts};
 writeFileSync(new URL('../../.test-tmp/native-qwen-live-result.json',import.meta.url),JSON.stringify(report,null,2));console.log('Real generation timings (ms):',qa.timings);
},540000);
