import {invoke} from './owner';
import type {OwnerMemory} from '../desktop/runtime';
export type ReflexMatch={
 id:string;
 content:string;
 entity:string;
 reason:string;
 rsbTrigger?:'OutcomeResolution'|'AffectSpikeOrDrop'|'BeliefSupersession'|'GhostLinkBridge';
 stabilityBefore?:number;
 stabilityAfter?:number;
 superseded?:boolean;
};
let worker:Worker|undefined,version:string|undefined,sequence=0;
const pending=new Map<number,{resolve:(matches:ReflexMatch[])=>void;timer:ReturnType<typeof setTimeout>}>();
function instance(){
 if(worker)return worker;
 worker=new Worker(new URL('./reflex-worker.ts',import.meta.url),{type:'module'});
 worker.onmessage=(event:MessageEvent<{id:number;matches:ReflexMatch[]}>)=>{const p=pending.get(event.data.id);if(p){clearTimeout(p.timer);pending.delete(event.data.id);p.resolve(event.data.matches);}};
 worker.onerror=()=>{worker?.terminate();worker=undefined;version=undefined;for(const p of pending.values()){clearTimeout(p.timer);p.resolve([]);}pending.clear();};
 return worker;
}
export async function previewDraft(message:string):Promise<ReflexMatch[]>{
 if(message.trim().length<3||message.length>4000)return[];
 const target=instance();
 let reqRecords: OwnerMemory[] | null = null;
 let reqVersion = version ?? '';
 if (__WEB__) {
  const index=await invoke<{version:string;records:OwnerMemory[]|null}>('reflex_index',{request:{version}});
  reqRecords = index.records;
  reqVersion = index.version;
 } else {
  try {
   const {owner} = await import('../desktop/runtime');
   const res = await owner.field();
   if (res && Array.isArray(res.memories)) {
    const nextVer = 'native-' + res.memories.length + '-' + (res.memories[0]?.id ?? '');
    if (nextVer !== version) {
     reqRecords = res.memories;
     reqVersion = nextVer;
    }
   }
  } catch {}
 }
 const request={id:++sequence,version:reqVersion,records:reqRecords,message};
 version=reqVersion;
 return new Promise(resolve=>{const timer=setTimeout(()=>{pending.delete(request.id);resolve([]);},3000);pending.set(request.id,{resolve,timer});target.postMessage(request);});
}
