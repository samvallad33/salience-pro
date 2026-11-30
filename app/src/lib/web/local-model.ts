// Pinned local chat models. Quote tools require an explicit separate selection.
export type LocalModel={id:string;label:string;bytes:number;url?:string;source:string;license:string;reasoning:boolean;custom?:boolean;architecture?:string};
export const BUILTIN_MODELS:readonly LocalModel[]=[
 {id:'stara-350m',label:'Stara 350M · Sovereign Neural Engine',bytes:219902208,url:'/models/stara-350m-Q4_0.gguf',source:'Stara · proprietary 4-stage LFM2.5 RSB companion',license:'CC-BY-4.0 clean-room',reasoning:false},
];
export const VOICE_MODEL=BUILTIN_MODELS[0];
export const DEFAULT_MODEL=BUILTIN_MODELS[0];
const KEY='stara.web.local-model';
export function selectedModelId(){try{return localStorage.getItem(KEY)||DEFAULT_MODEL.id;}catch{return DEFAULT_MODEL.id;}}
export function selectedModelLabel(){
 const known=BUILTIN_MODELS.find(m=>m.id===selectedModelId());if(known)return known.label;
 try{return localStorage.getItem(KEY+'.label')?.slice(0,100)||'Stara 350M';}catch{return 'Stara 350M';}
}
export function saveSelectedModel(model:LocalModel){try{localStorage.setItem(KEY,model.id);localStorage.setItem(KEY+'.label',model.label);}catch{/* The running session still works. */}sessionModel=model;}
let sessionModel:LocalModel|undefined;
export function activeModelId(){return sessionModel?.id??selectedModelId();}
export function localModelLabel(){return sessionModel?.label??selectedModelLabel();}
export function localPromptBudget(){return 2048;}
export const LOCAL_MODEL=DEFAULT_MODEL.label+' · on this device';
export const MODEL_BYTES=DEFAULT_MODEL.bytes;
export const MODEL_DOWNLOAD='210 MB';
export const MODEL_URL=DEFAULT_MODEL.url!;
export const formatModelSize=(bytes:number)=>bytes>=1e9?`${(bytes/1e9).toFixed(2)} GB`:`${Math.ceil(bytes/1e6)} MB`;
