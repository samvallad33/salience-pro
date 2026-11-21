import {matchDraft} from './reflex-match';
import type {OwnerMemory} from '../desktop/runtime';
let records:OwnerMemory[]=[],version='';
self.onmessage=async(event:MessageEvent<{id:number;version:string;records:OwnerMemory[]|null;message:string}>)=>{
 const request=event.data;
 try{
  if(request.records){records=request.records;version=request.version;}
  if(version!==request.version)throw new Error('Index changed');
  const started=performance.now(),matches=await matchDraft(records,request.message);
  self.postMessage({id:request.id,matches,ms:performance.now()-started});
 }catch{self.postMessage({id:request.id,matches:[],error:true});}
};
