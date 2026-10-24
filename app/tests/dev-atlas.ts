import type {Plugin} from 'vite';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const source=fileURLToPath(new URL('../../../vestige-release-v5.0.1/',import.meta.url));
const pin='ef95ca71da60fa8e9ddb93d6c580ade84d58274a';
// Exact two files, checked against Git blobs. No arbitrary-path endpoint, no
// copying, no build hook. This unresolved font is available only during serve.
export function developmentAtlas():Plugin {
 return {name:'local-only-pinned-font-atlas',apply:'serve',configureServer(server){
  const head=execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
  if(head!==pin)throw new Error('Local atlas source must remain at the approved pin');
  const files=new Map<string,Buffer>();
  for(const ext of ['json','png']){
   const rel=`apps/dashboard/static/msdf/jetbrains-mono.${ext}`;
   const original=execFileSync('git',['-C',source,'show',`${pin}:${rel}`],{maxBuffer:16*1024*1024});
   const local=readFileSync(source+rel);
   if(createHash('sha256').update(local).digest('hex')!==createHash('sha256').update(original).digest('hex'))throw new Error('Local atlas differs from pin');
   files.set(`/dashboard/msdf/jetbrains-mono.${ext}`,local);
  }
  server.middlewares.use((req,res,next)=>{
   const body=files.get(req.url??'');if(!body)return next();
   if(req.method!=='GET'){res.statusCode=405;res.end();return;}
   res.setHeader('Content-Type',req.url?.endsWith('.png')?'image/png':'application/json');
   res.setHeader('Cache-Control','no-store');res.end(body);
  });
 }};
}
