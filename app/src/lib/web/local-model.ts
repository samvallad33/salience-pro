// Built-in third-party local models removed; users run Hosted Gemma 4 26B, BYOK, Ollama, or Bring-Your-Own GGUF.
export type LocalModel={id:string;label:string;bytes:number;url?:string;source:string;license:string;reasoning:boolean;custom?:boolean;architecture?:'qwen3'};
export const BUILTIN_MODELS:readonly LocalModel[]=[];
const FALLBACK_LOCAL:LocalModel={id:'custom-gguf',label:'Your GGUF model',bytes:0,url:'',source:'Local file',license:'User-provided',reasoning:false,custom:true};
export const VOICE_MODEL=FALLBACK_LOCAL;
export const DEFAULT_MODEL=FALLBACK_LOCAL;
const KEY='stara.web.local-model';
export function selectedModelId(){try{return localStorage.getItem(KEY)||DEFAULT_MODEL.id;}catch{return DEFAULT_MODEL.id;}}
export function selectedModelLabel(){
 const known=BUILTIN_MODELS.find(m=>m.id===selectedModelId());if(known)return known.label;
 try{return localStorage.getItem(KEY+'.label')?.slice(0,100)||'Your GGUF model';}catch{return 'Your GGUF model';}
}
export function saveSelectedModel(model:LocalModel){try{localStorage.setItem(KEY,model.id);localStorage.setItem(KEY+'.label',model.label);}catch{/* The running session still works. */}sessionModel=model;}
let sessionModel:LocalModel|undefined;
export function activeModelId(){return sessionModel?.id??selectedModelId();}
export function localModelLabel(){return sessionModel?.label??selectedModelLabel();}
export function localPromptBudget(){return (sessionModel?.reasoning??BUILTIN_MODELS.find(m=>m.id===selectedModelId())?.reasoning)?2400:3496;}
export const LOCAL_MODEL=DEFAULT_MODEL.label+' · on this device';
export const MODEL_BYTES=DEFAULT_MODEL.bytes;
export const MODEL_DOWNLOAD='0 MB';
export const MODEL_URL=DEFAULT_MODEL.url!;
export const formatModelSize=(bytes:number)=>bytes>=1e9?`${(bytes/1e9).toFixed(2)} GB`:`${Math.ceil(bytes/1e6)} MB`;
