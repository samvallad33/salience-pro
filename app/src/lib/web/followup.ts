import {isLocalModel,isQuoteMode,generate} from './model';
import {activeModelId,VOICE_MODEL} from './local-model';
import {qwenReady,cancelQwen,watchQwen} from './qwen';
import {localOllamaVoice} from './voice-cascade';
import {withDeadline} from './deadline';
import {automaticVoiceEnabled} from './automatic-voice';
let busy=false;
export function checkedFollowup(raw:string,source:string){
 if(/[{}<>#]|https?:|\b(?:assistant|system):/i.test(raw))return;
 // hardcode-scan: closed-class (English modal, auxiliary, and wh-interrogative question openers)
 const text=raw.match(/\b(?:Would|Could|Can|How|What|When|Where|Is|Are|Shall|Will|Should|Who|Which|Have|Has|May|Might|Do|Does)\b[^\n?]*\?/i)?.[0].trim();
 if(!text)return;
 if(text.length<12||text.length>180||!text.endsWith('?')||(text.match(/\?/g)||[]).length!==1||/[\n{}<>#]|https?:|\b(?:assistant|system):/i.test(text))return;
 // hardcode-scan: closed-class (English modal, auxiliary, and wh-interrogative question openers)
 if(!/^(?:Would|Could|Can|How|What|When|Where|Is|Are|Shall|Will|Should|Who|Which|Have|Has|May|Might|Do|Does)\b/i.test(text))return;
 const words=new Set(source.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)??[]);
 const capitals=text.match(/\p{Lu}[\p{L}\p{M}]+/gu)??[];
 if(capitals.slice(1).some(name=>!words.has(name.toLocaleLowerCase())))return;
 if((text.match(/\d+/g)??[]).some(n=>!words.has(n)))return;
 if(/\b(?:medication|diagnos\w*|phobia|trauma|treatment|pregnan\w*)\b/i.test(text))return;
 if(/\b(?:scare|frighten|terrify)\s+(?:her|him|them|you)\b/i.test(text))return;
 return text;
}
async function voiceReady(){
 if(qwenReady())return true;
 return new Promise<boolean>(resolve=>{
  let stop:(()=>void)|undefined,finished=false;const finish=(ready:boolean)=>{finished=true;clearTimeout(timer);stop?.();resolve(ready);};
  const timer=setTimeout(()=>finish(false),30000);
  stop=watchQwen(p=>{if(p.phase==='ready'||p.phase==='error')finish(p.phase==='ready');});if(finished)stop();
 });
}
export async function generateFollowup(message:string,quotes:string[]){
 if(busy||!isLocalModel()||!isQuoteMode()||!automaticVoiceEnabled())return;
 busy=true;
 try{
  const local=localOllamaVoice();
  if(!local&&(activeModelId()!==VOICE_MODEL.id||!await voiceReady()))return;
  const evidence=quotes.slice(0,2).map(q=>q.slice(0,120)).join('\n');
  const messages=[{role:'system',content:'Ask one short, kind follow-up question about this plan. Do not add facts, names or advice. Return only the question.'},{role:'user',content:`Remember: ${evidence}\nThe user says: ${message.slice(0,200)}`}];
  let raw:string;
  if(local)raw=await withDeadline(async signal=>{const r=await fetch('http://127.0.0.1:11434/api/chat',{method:'POST',signal,credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:local,messages,stream:false,options:{num_predict:64,num_ctx:1024,temperature:.3}})});if(!r.ok)throw new Error('Local voice unavailable');return String((await r.json()).message?.content??'');},10000,'Local voice timeout');
  else raw=await withDeadline(()=>generate(messages,undefined,{stop:['?'],maxTokens:64}),10000,'Optional voice timeout',cancelQwen);
  if(!raw.includes('?'))raw+='?';
  return checkedFollowup(raw,message+' '+evidence);
 }catch{return;}finally{busy=false;}
}
