import type {Plugin} from 'vite';
import fixture from '../../fixtures/maya-dinner/recorded.json' with {type:'json'};
import {projectMemory} from '../src/lib/visual-projection.ts';
import type {MemoryDetail,Receipt} from '../src/lib/contract.ts';
export const overview={schema_version:1,source:'recorded_maya_fixture',memory_count:fixture.memory_count,average_retention:null};
export const memory={schema_version:1,source:'recorded_maya_fixture',id:fixture.backfill_receipt.memory_id,content:fixture.memory_content,salience:fixture.backfill_receipt.new_score};
export const receipt={schema_version:1,source:'recorded_maya_fixture',...fixture.backfill_receipt};
export const auditError={code:'unavailable',message:'Per-memory audit history is not present in this recorded fixture'};
export function fixtureRoutes():Plugin {
  return {name:'recorded-fixture-only',apply:'serve',configureServer(server){
    server.middlewares.use((req,res,next)=>{
      if(!req.url?.startsWith('/api/')) return next();
      const routes:Record<string,unknown>={'/api/spike/overview':overview,[`/api/memories/${memory.id}`]:memory,[`/api/spike/receipts/${receipt.receipt_id}`]:receipt};
      let body=routes[req.url];
      const url=new URL(req.url,'http://fixture.local');
      const projected=projectMemory(memory as MemoryDetail,receipt as Receipt);
      if(url.pathname==='/api/memories')body={total:1,memories:[projected]};
      if(url.pathname==='/api/search'){
        const query=url.searchParams.get('q')??'';
        const results=[projected.id,...projected.tags].includes(query)?[projected]:[];
        body={query,total:results.length,durationMs:0,results};
      }
      const audit=req.url===`/api/memories/${memory.id}/audit`;
      res.statusCode=req.method !=='GET'?405:body?200:audit?503:404;
      res.setHeader('Content-Type','application/json');
      res.end(JSON.stringify(res.statusCode===200?body:audit?auditError:{code:'not_found',message:'Fixture route unavailable'}));
    });
  }};
}
