import {isLocalModel,isQuoteMode} from './model';
import {automaticVoiceEnabled,startAutomaticVoice} from './automatic-voice';
import {phoneRuntime} from './device';
import {withDeadline} from './deadline';
let attempted=false,ollama:string|undefined;
export function localOllamaVoice(){return ollama;}
export function startVoiceCascade(){
 if(!isLocalModel()||!isQuoteMode()||!automaticVoiceEnabled())return;
 if(attempted){if(!ollama)startAutomaticVoice();return;}
 attempted=true;
 void(async()=>{
  let probe=!phoneRuntime();
  if(probe&&navigator.permissions?.query)try{const access=await navigator.permissions.query({name:'local-network-access' as PermissionName});probe=access.state==='granted';}catch{/* Browser has no LNA permission API. */}
  if(probe){
   try{
    const result=await withDeadline(async signal=>{
     const response=await fetch('http://127.0.0.1:11434/api/tags',{signal,credentials:'omit',cache:'no-store',redirect:'error'});
     if(!response.ok)return undefined;
     const body=await response.json();const models=(Array.isArray(body.models)?body.models:[]).map((m:{name?:unknown})=>m.name).filter((name:unknown):name is string=>typeof name==='string'&&/^[a-zA-Z0-9_./:-]{1,120}$/.test(name));
     return models.find((name:string)=>/^(qwen2\.5:1\.5b|qwen3:0\.6b|deepseek-r1:1\.5b)$/.test(name));
    },800,'Local AI unavailable');
    if(result){ollama=result;return;}
   }catch{/* CORS, browser permission or absent service never gates Talk. */}
  }
  startAutomaticVoice();
 })();
}
