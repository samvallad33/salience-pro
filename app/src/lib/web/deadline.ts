// A provider that never settles must not leave Talk permanently busy.
export async function withDeadline<T>(work:(signal:AbortSignal)=>Promise<T>,timeoutMs:number,message:string,onTimeout?:()=>void):Promise<T>{
 const controller=new AbortController();
 let timer:ReturnType<typeof setTimeout>|undefined;
 const deadline=new Promise<never>((_,reject)=>{
  timer=setTimeout(()=>{
   controller.abort();
   try{onTimeout?.();}finally{reject(new Error(message));}
  },timeoutMs);
 });
 try{return await Promise.race([work(controller.signal),deadline]);}
 finally{clearTimeout(timer);}
}

// Downloads and streamed inference may legitimately take longer on a phone.
// Stop a stalled operation, not one that is still receiving bytes/tokens.
export async function withActivityDeadline<T>(work:(signal:AbortSignal,progress:()=>void)=>Promise<T>,idleMs:number,message:string,onStop:()=>void,external?:AbortSignal):Promise<T>{
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
 let rejectStop:(error:Error)=>void=()=>{};let stopped=false;
 const stop=(error:Error)=>{if(stopped)return;stopped=true;controller.abort();try{onStop();}finally{rejectStop(error);}};
 const pending=new Promise<never>((_,reject)=>rejectStop=reject);
 const progress=()=>{if(stopped)return;clearTimeout(timer);timer=setTimeout(()=>stop(new Error(message)),idleMs);};
 const cancel=()=>stop(new Error('Cancelled. Your saved memories have not changed.'));
 external?.addEventListener('abort',cancel,{once:true});
 try{
  if(external?.aborted){cancel();return await pending;}
  progress();return await Promise.race([work(controller.signal,progress),pending]);
 }finally{clearTimeout(timer);external?.removeEventListener('abort',cancel);}
}
