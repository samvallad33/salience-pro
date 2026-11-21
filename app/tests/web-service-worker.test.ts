import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
function worker(saved?:Response){
 const listeners:Record<string,(e:any)=>void>={};
 const cache={match:vi.fn(async()=>saved),put:vi.fn(async()=>{})};
 const fetch=vi.fn(async()=>new Response('network'));
 runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{
  self:{location:{origin:'https://stara.test'},addEventListener:(type:string,fn:any)=>listeners[type]=fn,skipWaiting:vi.fn(),clients:{claim:vi.fn(async()=>{})}},
  URL,Response,fetch,caches:{open:async()=>cache,keys:async()=>[],delete:vi.fn()},
 });
 return {listeners,cache,fetch};
}
it('never intercepts or caches license config or API traffic',()=>{
 const {listeners}=worker();const respondWith=vi.fn();
 listeners.fetch({request:new Request('https://stara.test/api/pro/config'),respondWith});
 expect(respondWith).not.toHaveBeenCalled();
});
it('serves an already cached hashed runtime without downloading it again',async()=>{
 const {listeners,fetch}=worker(new Response('cached wasm'));let result:Promise<Response>|undefined;
 listeners.fetch({request:new Request('https://stara.test/assets/wllama-abcd.wasm'),respondWith:(value:Promise<Response>)=>result=value,waitUntil:vi.fn()});
 expect(await (await result)!.text()).toBe('cached wasm');expect(fetch).not.toHaveBeenCalled();
});
it('opens the cached app shell when offline',async()=>{
 const {listeners,fetch}=worker(new Response('offline home'));fetch.mockRejectedValue(new Error('Offline'));let result:Promise<Response>|undefined;
 listeners.fetch({request:{method:'GET',url:'https://stara.test/?v=next',mode:'navigate'},respondWith:(value:Promise<Response>)=>result=value,waitUntil:vi.fn()});
 expect(await (await result)!.text()).toBe('offline home');
});
