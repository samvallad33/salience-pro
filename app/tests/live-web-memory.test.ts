// Explicit opt-in: uses two calls from the free production AI allowance.
// Records are isolated in fake IndexedDB, never in a visitor's browser.
import {afterEach,describe,expect,it,vi} from 'vitest';
import {IDBFactory} from 'fake-indexeddb';
afterEach(()=>vi.unstubAllGlobals());
describe.skipIf(process.env.STARA_LIVE_AI!=='1')('live hosted memory flow',()=>{
 it('remembers Mia across chats, returns a real linked receipt, and undoes it',async()=>{
  const realFetch=globalThis.fetch;
  const durations:number[]=[];
  vi.resetModules();
  vi.stubGlobal('localStorage',{getItem:()=> 'hosted'});
  vi.stubGlobal('indexedDB',new IDBFactory());
  vi.stubGlobal('navigator',{});
  vi.stubGlobal('location',new URL('https://stara-companion.pages.dev'));
  vi.stubGlobal('fetch',async(input:string,init?:RequestInit)=>{
   const start=performance.now();
   const result=await realFetch(new URL(input,'https://stara-companion.pages.dev'),init);
   durations.push(Math.round(performance.now()-start));return result;
  });
  const {invoke}=await import('../src/lib/web/owner');
  await invoke('prefs_set',{request:{adult:true,health:false}});
  const call=(message:string)=>invoke<any>('companion_turn',{request:{message,history:[],today:'2026-11-05',remember:true}});
  const first=await call('My little sister Mia gets scared really easily.');
  console.log('First synthetic turn:',JSON.stringify(first));
  expect(first.saved?.memory).toMatch(/Mia/i);
  const second=await call('Taking Mia to the big haunted house for Halloween on Saturday!');
  expect(second.used).toContain(first.saved.id);
  expect(second.came_back.some((c:{memory_id:string})=>c.memory_id===first.saved.id)).toBe(true);
  expect(second.reply).toMatch(/scar|fear|fright|gentl|overwhelm/i);
  const {receipts}=await invoke<any>('rsb_receipts');
  expect(receipts[0].trigger_id).toBe(second.saved.id);
  await invoke('rsb_undo',{request:{id:receipts[0].receipt_id}});
  expect((await invoke<any>('owner_memory',{request:{id:first.saved.id}})).importance).toBe(1);
  console.log(JSON.stringify({reply:second.reply,requestMs:durations,receipt:receipts[0].receipt_id}));
 },60000);
});
