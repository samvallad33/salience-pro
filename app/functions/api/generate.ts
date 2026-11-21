// Hosted inference only. Model weights never download to visitors' devices.
interface DB{prepare(query:string):{bind(...args:unknown[]):{first<T>():Promise<T|null>}}}
interface Env{AI:{run(model:string,input:unknown):Promise<{response?:unknown}>};LIMITS:DB;AI_FREE_CONFIRMED?:string}
type Context={request:Request;env:Env};
const headers={'Content-Type':'application/json','Cache-Control':'no-store'};
const error=(message:string,status:number,code?:string)=>Response.json({error:message,...(code?{code}:{})},{status,headers});

export async function onRequestPost({request,env}:Context){
 if(env.AI_FREE_CONFIRMED!=='true')return error('Stara’s free AI service is being activated. Please try again shortly.',503);
 if(request.headers.get('sec-fetch-site')==='cross-site')return error('Please open Stara directly to continue.',403);
 const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return error('Open Stara directly to continue.',403);
 let raw:string;try{raw=await request.text();}catch{return error('That message could not be read.',400);}if(raw.length>32000)return error('Please send a shorter message.',413);
 let body:{messages?:{role:string;content:string}[];schema?:unknown;temperature?:number;model?:string;max_tokens?:number;thinking?:boolean};
 try{body=JSON.parse(raw);}catch{return error('That message could not be read.',400);}
 if(!body||typeof body!=='object'||!Array.isArray(body.messages)||!body.messages.length||body.messages.length>12||body.messages.some(m=>!m||!['system','user','assistant'].includes(m.role)||typeof m.content!=='string'))return error('That message could not be read.',400);
 const day=new Date().toISOString().slice(0,10);
 const ip=request.headers.get('CF-Connecting-IP')??'local';
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(day+':'+ip))),b=>b.toString(16).padStart(2,'0')).join('');
 async function reserve(key:string,limit:number){return env.LIMITS.prepare('INSERT INTO request_limits (key, count) VALUES (?1, 1) ON CONFLICT(key) DO UPDATE SET count = count + 1 WHERE count < ?2 RETURNING count').bind(key,limit).first<{count:number}>();}
 try{
  // Fail closed before inference if quota storage is unavailable.
  if(!await reserve('person:'+day+':'+hash,5000))return error('Hosted AI’s free allowance for this connection is used. Your selected on-device model can still run without a daily chat limit.',429,'hosted_quota');
  if(!await reserve('global:'+day,100000))return error('Hosted AI’s shared free allowance is used. Your selected on-device model can still run without a daily chat limit.',429,'hosted_quota');
  const start=Date.now();
  const temp=typeof body.temperature==='number'&&Number.isFinite(body.temperature)?Math.max(0.05,Math.min(0.9,body.temperature)):0.72;
  const enableThinking=body.thinking===true;
  const baseMaxTokens=typeof body.max_tokens==='number'&&Number.isFinite(body.max_tokens)?Math.max(256,Math.min(800,Math.round(body.max_tokens))):600;
  // 90% OFF (fast ~1-3s), 10% ON with strict +200 thought-token ceiling when Vestige's deterministic gate triggers.
  const maxTokens=enableThinking?Math.min(1000,baseMaxTokens+200):baseMaxTokens;

  const primaryModel='@cf/google/gemma-4-26b-a4b-it';

  const extractText=(res:any):string|undefined=>{
   if(!res)return undefined;
   if(typeof res.response==='string')return res.response;
   if(res.response&&typeof res.response==='object')return JSON.stringify(res.response);
   const choiceContent=res.choices?.[0]?.message?.content;
   if(typeof choiceContent==='string'&&choiceContent.trim())return choiceContent;
   return undefined;
  };

  const stripThink=(s:string)=>s.replace(/<think>[\s\S]*?<\/think>\s*/gi,'').trim();

  const runWithTimeout=(modelId:string,input:Record<string,unknown>,ms:number)=>
   Promise.race([
    env.AI.run(modelId,input),
    new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error(`Timeout after ${ms}ms`)),ms))
   ]);

  let rawText:string|undefined;
  let usedModel=primaryModel;
  let lastError:unknown;

  const hasSchema=Boolean(body.schema&&typeof body.schema==='object');
  const attempts=hasSchema?[true,false]:[false];

  for(const useSchema of attempts){
   try{
    const input:Record<string,unknown>={
     messages:body.messages,
     max_tokens:maxTokens,
     temperature:temp,
     chat_template_kwargs:{enable_thinking:enableThinking},
     ...(useSchema?{response_format:{type:'json_schema',json_schema:body.schema}}:{})
    };
    const output=await runWithTimeout(primaryModel,input,22000);
    const extracted=extractText(output);
    if(extracted!==undefined){
     const cleaned=stripThink(extracted);
     if(cleaned){
      rawText=cleaned;
      usedModel=primaryModel;
      break;
     }
    }
   }catch(err){
    lastError=err;
   }
  }

  if(rawText===undefined){
   console.warn('All Cloudflare Workers AI candidate models failed. Last error:',String(lastError));
   return error('Stara could not finish that thought. Please try again.',502);
  }

  return Response.json({
   text:rawText,
   model:usedModel,
   max_tokens:maxTokens,
   ms:Date.now()-start
  },{headers});
 }catch(cause){
  // Never log messages, memories or request bodies.
  const code=String(cause).match(/\b5\d{3}\b/)?.[0]??'unknown';
  console.warn('AI infrastructure failure code:',code);
  return error('The free AI service is busy or today’s allowance is used. Your memories have not changed. Please try again later.',503);
 }
}
