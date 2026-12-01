import {VOICE_MODEL,activeModelId,saveSelectedModel} from './local-model';
import {isLocalModel} from './model';
import {loadQwen,cancelQwen} from './qwen';
const KEY='stara.web.auto-voice';
let attempted=false;
let enabledThisSession:boolean|undefined;
export function automaticVoiceEnabled(){if(enabledThisSession!==undefined)return enabledThisSession;try{return localStorage.getItem(KEY)!=='off';}catch{return true;}}
export function setAutomaticVoice(enabled:boolean,options?:{start?:boolean}){enabledThisSession=enabled;try{localStorage.setItem(KEY,enabled?'on':'off');}catch{/* Session controls still work. */}if(!enabled)cancelQwen();else{saveSelectedModel(VOICE_MODEL);attempted=false;if(options?.start!==false)startAutomaticVoice();}}
export function startAutomaticVoice(){
 const connection=(navigator as Navigator&{connection?:{saveData?:boolean}}).connection;
 if(attempted||!automaticVoiceEnabled()||!isLocalModel()||activeModelId()!==VOICE_MODEL.id||!VOICE_MODEL.url||VOICE_MODEL.bytes<=0||connection?.saveData)return;
 attempted=true;
 // No startup gate: quote mode is independent of this promise and remains usable
 // when the model download, GPU, CPU, or storage preparation fails.
 void loadQwen(VOICE_MODEL,{cpu:true}).catch(()=>{});
}
