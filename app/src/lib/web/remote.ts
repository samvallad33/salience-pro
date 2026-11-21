// The hosted edition talks to the original Rust companion, never to a phone-size model.
export async function invoke<T>(command:string,args?:{request?:unknown}):Promise<T>{
 const start=performance.now();
 const response=await fetch('/api/turn',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({command,request:args?.request??{}})});
 const result=await response.json().catch(()=>({error:{code:'owner_unavailable',message:'Stara’s memory service is not connected yet.'}}));
 performance.measure(`stara:${command}`,{start,duration:performance.now()-start});
 if(!response.ok||result.error){const error=new Error(result.error?.message??'Stara could not connect. Please try again.') as Error&{code?:string};error.code=result.error?.code;throw error;}
 return result.result as T;
}
