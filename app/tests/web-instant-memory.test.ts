import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {IDBFactory} from 'fake-indexeddb';
import {getTestKeyPair,mintTestLease} from './pro-test-keys';
vi.mock('../src/lib/web/pro-lease',async importOriginal=>{
 const actual=await importOriginal<typeof import('../src/lib/web/pro-lease')>();
 return {...actual,verifyProLease:async(token:string|undefined|null,opts?:Parameters<typeof actual.verifyProLease>[1])=>{const {publicJwk}=await getTestKeyPair();return actual.verifyProLease(token,{...opts,publicJwk:opts?.publicJwk??publicJwk});}};
});
const voice=vi.hoisted(()=>({ready:false,generate:vi.fn(),cancel:vi.fn()}));
vi.mock('../src/lib/web/qwen',()=>({qwenReady:()=>voice.ready,cancelQwen:voice.cancel,qwenGenerate:voice.generate}));
let invoke:typeof import('../src/lib/web/owner').invoke;
beforeEach(async()=>{
 vi.resetModules();
 voice.ready=false;voice.generate.mockReset();voice.cancel.mockReset();
 const values=new Map([['stara.web.provider','quote'],['stara.web.local-model','qwen25-15b'],['stara.web.chat-v2','1']]);
 vi.stubGlobal('localStorage',{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value)});
 vi.stubGlobal('indexedDB',new IDBFactory());vi.stubGlobal('navigator',{});vi.stubGlobal('location',new URL('https://stara.test'));
 vi.stubGlobal('fetch',vi.fn(async()=>{throw new Error('No network is allowed in the instant-turn test.');}));
 const core=await import('../src/lib/web/instant-core/salience_web_core');
 core.initSync({module:readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm',import.meta.url))});
 invoke=(await import('../src/lib/web/owner')).invoke;
 await invoke('prefs_set',{request:{adult:true,health:false}});
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
const turn=(message:string,remember=true)=>invoke<any>('companion_turn',{request:{message,history:[],remember,today:'2026-11-05'}});
it('runs the real Rust WASM with no model or network, recalls an exact Mia quote and undoes the linked receipt',async()=>{
 const source='My little sister Mia gets scared really easily.';
 const first=await turn(source);
 expect(first.model).toBe('Instant local · Rust memory');expect(first.saved.memory).toBe(source);expect(first.saved.tags).toContain('person:Mia');
 const second=await turn('Taking Mia to the big haunted house for Halloween on Saturday!');
 expect(second.reply).toContain(source);expect(second.reply).not.toContain('panic attack');
 expect(second.came_back[0].memory_id).toBe(first.saved.id);
 const {receipts}=await invoke<any>('rsb_receipts');
 expect(receipts[0]).toMatchObject({trigger_id:second.saved.id,memory_id:first.saved.id,engine:'browser-rust-quote-v1',old_score:1,new_score:1.5});
 await invoke('rsb_undo',{request:{id:receipts[0].receipt_id}});
 expect((await invoke<any>('owner_memory',{request:{id:first.saved.id}})).importance).toBe(1);
 expect(fetch).not.toHaveBeenCalled();
});
it('does not turn a shared name or an unrelated financial worry into gold',async()=>{
 await turn('My little sister Mia gets scared really easily.');
 expect((await turn('Taking Mia to an acoustic concert tonight.')).came_back).toEqual([]);
 expect((await turn('Mia is overwhelmed by loan debt.')).came_back).toEqual([]);
});
it('keeps off-record and health-consent controls in force without an LLM classifier',async()=>{
 const privateTurn=await turn('My sister Mia lives in Portland.',false);expect(privateTurn.saved).toBeNull();
 const sensitive=await turn('My sister Mia has a peanut allergy.');expect(sensitive.save_skipped).toBe('health_consent');
 expect((await invoke<any>('memories_field')).total).toBe(0);expect(fetch).not.toHaveBeenCalled();
});
it('honors a scoped explicit ending without erasing original history',async()=>{
 const first=await turn('My sister Mia gets scared of haunted houses.');
 const ended=await turn('Mia is no longer afraid of haunted houses.');expect(ended.came_back).toEqual([]);
 expect(ended.saved.tags).toContain('ends-of:Mia');
 const next=await turn('Taking Mia to the haunted house tonight.');
 expect(next.came_back.map((m:any)=>m.memory_id)).not.toContain(first.saved.id);
 expect((await invoke<any>('owner_memory',{request:{id:first.saved.id}})).content).toBe('My sister Mia gets scared of haunted houses.');
});
it('returns the Rust turn even when a prepared tiny voice never answers',async()=>{
 vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});voice.ready=true;voice.generate.mockReturnValue(new Promise(()=>{}));
 const {saveSelectedModel,VOICE_MODEL}=await import('../src/lib/web/local-model');saveSelectedModel(VOICE_MODEL);
 const result=await turn('My sister Nadia enjoys quiet walks.');
 expect(result.saved.memory).toBe('My sister Nadia enjoys quiet walks.');expect(voice.generate).not.toHaveBeenCalled();
 // The voice deadline has not advanced. Awaiting it would hang this test.
 await vi.advanceTimersByTimeAsync(1200);expect(voice.cancel).not.toHaveBeenCalled();
});
it('applies tone, length and avoided topics to actual Rust quote composition',async()=>{
 await turn('My sister Mia gets scared really easily.');
 const calm=await invoke<any>('companion_turn',{request:{message:'Taking Mia to the haunted house tonight.',remember:false,tone:'calm',history:[]}});
 expect(calm.reply).toContain('one step at a time');
 const avoided=await invoke<any>('companion_turn',{request:{message:'Taking Mia to the haunted house tonight.',remember:false,avoid:['fear'],length:'short',history:[]}});
 expect(avoided.used).toEqual([]);expect(avoided.reply).toContain('What matters most here?');
});
it('recalls Elena hates surprises deterministically with 0ms LLM latency and prompt line',async()=>{
 const first=await turn('Elena hates surprises');
 expect(first.model).toBe('Instant local · Rust memory');
 expect(first.saved.memory).toBe('Elena hates surprises');
 expect(first.saved.tags).toContain('person:Elena');

 const second=await turn('huge bday party with Elena');
 expect(second.model).toBe('Instant local · Rust memory');
 expect(second.came_back.length).toBe(1);
 expect(second.came_back[0].memory_id).toBe(first.saved.id);
 expect(second.reply).toContain('Hold on—something came back about Elena. Want to rethink that plan?');
 expect(second.reply).toContain('Elena hates surprises');
 expect(second.reply).not.toContain('「');
 expect(second.reply).toContain('check what feels comfortable for them, or whether this is something they would enjoy');

 const {receipts}=await invoke<any>('rsb_receipts');
 expect(receipts[0]).toMatchObject({trigger_id:second.saved.id,memory_id:first.saved.id,engine:'browser-rust-quote-v1'});
 expect(fetch).not.toHaveBeenCalled();
});
it('enforces the 3 production invariants: Act 1 boundary interdiction, Act 6 dynamic session seed rotation, and Act 0 DAG causal anchor probe fallback',async()=>{
 // Invariant 1: Act 1 Pre-Execution Boundary/Technical Interdiction (Breaker 14)
 const b1=await turn('The electrician said Breaker 14 is shared with the sump pump.');
 expect(b1.saved.tags).toContain('object:Breaker 14');
 const b2=await turn('Flipping off Breaker 14 before the rainstorm tonight.');
 expect(b2.came_back.length).toBe(1);
 expect(b2.came_back[0].memory_id).toBe(b1.saved.id);
 expect(b2.reply).toContain('Hold on—something came back about Breaker 14. Want to rethink that plan?');

 // Invariant 2: Act 6 Dynamic Session Seed rotates clause realization on identical repeated input
 const r1=await turn('I had a really exhausting day at the office.');
 const r2=await turn('I had a really exhausting day at the office.');
 console.log('DEBUG R1:', r1.reply);
 console.log('DEBUG R2:', r2.reply);
 expect(r1.reply).not.toBe(r2.reply);

 // Invariant 3: Act 0 DAG-Backed Causal Anchor Probe on slang/fragment input (< 1 frame slot)
 const frag=await turn('ugh yeah lol maybe tomorrow');
 expect(frag.saved).toBeNull();
 expect(frag.reply).toContain('I tracked your note on Breaker 14.');
 expect(frag.reply).toContain('Where are you taking that from here?');
 expect(fetch).not.toHaveBeenCalled();
});
it('runs 80+ accumulating turns in IndexedDB with zero came_back false positives and negative assertions',async()=>{
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
  if(url==='/api/pro/config')return Response.json({available:true,activationAvailable:true,organization:'org',benefit:'ben',api:'https://api.polar.sh',sandbox:false});
  if(url==='/api/pro/validate'){
   const leaseToken=await mintTestLease({key:'SALIENCE-TEST-KEY',org:'org',ben:'ben'});
   return Response.json({displayKey:'****-TEST',checkedAt:Date.now(),expiresAtMs:null,leaseToken});
  }
  throw new Error('No network is allowed in the instant-turn test: ' + url);
 }));
 await invoke('pro_activate',{request:{key:'SALIENCE-TEST-KEY'}});

 const messages = [
  "Went to an Indian buffet with Dave and it was incredible.",
  "Tried that new ramen spot downtown.",
  "Cooked carnitas tacos for the family tonight.",
  "Marcus and I played Scrabble and he destroyed me.",
  "Went hiking at Red Rock Canyon this morning.",
  "Saw an indie rock band at the Fonda with Sarah.",
  "Finally watched Dune 2 on the big screen.",
  "Grabbed a quick latte with Brian before his shift.",
  "Drove out to Joshua Tree for the weekend.",
  "Threw a surprise 30th birthday dinner for Maya.",
  "Spent 4 hours refactoring our auth middleware into Rust.",
  "There's a race condition in the WebSocket loop that only happens in CI.",
  "My cousin Leo and I tried a Thai place and it was awesome",
  "Built a small wooden desk for the garage today.",
  "Went for a 5-mile run around the lake at sunrise.",
  "Finished reading that biography of Oppenheimer.",
  "Helped Dave move his couch down three flights of stairs.",
  "Tried making homemade sourdough bread from scratch.",
  "Replaced the air filter on the furnace before winter.",
  "Fixed a leaking faucet in the bathroom upstairs.",
  "Had an awesome brainstorm session with the product team.",
  "Took the dog for a long walk through the pine trails.",
  "Ordered sushi from that place near the harbor.",
  "Started learning a bit of Portuguese on the commute.",
  "Wrote a clean integration test harness for the auth worker.",
  "Planted two lavender bushes in the front yard.",
  "Watched the meteor shower from the roof deck last night.",
  "Swapped the mechanical switches on my keyboard.",
  "Baked blueberry muffins for breakfast this morning.",
  "Spent two hours organizing all the old receipts in folders.",
  "Met up with Sarah for an afternoon tea break.",
  "Cleaned the espresso machine group head and portafilter.",
  "Ran 3 miles on the treadmill while listening to an album.",
  "Refactored the SQLite migration script into pure SQL.",
  "Found a great vintage wool jacket at the thrift shop.",
  "Put new strings on the acoustic guitar this afternoon.",
  "Made a big pot of lentil soup for dinner.",
  "Updated the Dockerfile to use multi-stage cache layers.",
  "Went camping near Mount Rainier over the weekend.",
  "Took my niece to the science museum downtown.",
  "Tested the local SQLite vacuum performance with 100k rows.",
  "Bought fresh peaches from the farmers market on Saturday.",
  "Got a solid 8 hours of uninterrupted sleep last night.",
  "Installed an extra shelf in the pantry for canned goods.",
  "Took a train out to Portland for a quick day trip.",
  "Brewed a fresh pour-over coffee with Ethiopian beans.",
  "Replaced the wiper blades on the car before the storm.",
  "Finished drafting the Q3 systems architecture memo.",
  "Walked along the coastal bluffs during low tide.",
  "Tried roasting a whole chicken with rosemary and garlic.",
  "Fixed an elusive CSS grid overflow on mobile viewport.",
  "Spent Saturday afternoon sketching ideas in my notebook.",
  "Had lunch with an old college mentor downtown.",
  "Wrote a small CLI utility to batch rename log files.",
  "Cleared out the garage and filled four donation bags.",
  "Made a batch of cold brew concentrate for the week.",
  "Listened to a fascinating lecture on causal inference.",
  "Adjusted the derailleur on my road bike for smoother shifting.",
  "Took a quiet walk around the neighborhood as the sun set.",
  "Optimized our CI pipeline by parallelizing test jobs.",
  "Baked chocolate chip cookies for the neighbors next door.",
  "Organized my digital photo archive by year and event.",
  "Swapped out the halogen bulbs for warm LED equivalents.",
  "Went bouldering at the climbing gym with some friends.",
  "Made fresh pasta with a simple tomato basil sauce.",
  "Configured automated snapshots for our Postgres database.",
  "Read through the release notes for the new Rust compiler.",
  "Took a scenic drive through the mountain pass yesterday.",
  "Spent an hour stretching and doing mobility exercises.",
  "Tried a new Ethiopian restaurant with some coworkers.",
  "Painted the guest room walls a calming sage green.",
  "Built a small toy birdhouse with scrap cedar planks.",
  "Listened to an orchestral performance at symphony hall.",
  "Replaced the battery in the smoke detector in the hallway.",
  "Wrote a documentation guide for our local onboarding setup.",
  "Walked through the botanical gardens in the rain.",
  "Made homemade dumplings with pork and scallions.",
  "Dialed in the friction damper on the standing desk.",
  "Checked the tire pressure before the road trip tomorrow.",
  "Finished configuring the reverse proxy for local microservices.",
  "Spent a peaceful Sunday afternoon reading on the porch."
 ];

 for (const msg of messages) {
  const res = await turn(msg);
  expect(res.came_back).toEqual([]);
  const r = res.reply;
  expect(r).not.toContain('intersects with a future plan');
  expect(r).not.toContain('wake this up');
  expect(r).not.toContain('What else is on your mind');
  expect(r).not.toContain('「');
  expect(r).not.toContain('」');
  expect(r).not.toContain('I hear that you');
  expect(r).not.toContain('incredible incredible');
 }

 const total = (await invoke<any>('memories_field')).total;
 expect(total).toBeGreaterThanOrEqual(80);
}, 15_000);
