const CACHE='stara-shell-v30-recent-slate-and-grounding';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(Promise.all([
 self.clients.claim(),
 caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('stara-shell-')&&key!==CACHE).map(key=>caches.delete(key)))),
])));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return;
 const asset=/^\/assets\/[^/]+-[\w-]+\.(?:js|css|wasm)$/.test(url.pathname);
 const lexicon=/^\/data\/(?:stara-lexicon-v2\.bin(?:\.gz)?|lexicons\/[^/]+\.gz)$/.test(url.pathname);
 const shell=['/stara-heart-icon.png','/manifest.webmanifest'].includes(url.pathname);
 const navigation=event.request.mode==='navigate';
 if(!asset&&!lexicon&&!shell&&!navigation)return;
 const network=async()=>{
  const response=await fetch(event.request);
  if(response.ok){
   const copy=response.clone();
   event.waitUntil(caches.open(CACHE).then(cache=>cache.put(navigation?'/':event.request,copy)).catch(()=>{}));
  }
  return response;
 };
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  if(asset||lexicon||shell){
   const saved=await cache.match(event.request);
   if(saved)return saved;
  }
  try{return await network();}
  catch{return (await cache.match(navigation?'/':event.request))??Response.error();}
 })());
});
