// Pinned local chat models. Quote tools require an explicit separate selection.
export type LocalModel={id:string;label:string;bytes:number;url?:string;source:string;license:string;reasoning:boolean;custom?:boolean;architecture?:'qwen3'};
export const BUILTIN_MODELS:readonly LocalModel[]=[
 {id:'qwen25-15b',label:'Qwen 2.5 1.5B',bytes:1117320736,url:'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf',source:'Qwen · official Q4_K_M',license:'Apache 2.0',reasoning:false},
 {id:'deepseek-r1-15b',label:'DeepSeek R1 Distill Qwen 1.5B',bytes:1117320800,url:'https://huggingface.co/bartowski/DeepSeek-R1-Distill-Qwen-1.5B-GGUF/resolve/9cc28b17e86fa2415fcb070f8ee5ec27c965aa61/DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf',source:'DeepSeek model · bartowski Q4_K_M',license:'MIT / Qwen Apache 2.0',reasoning:true},
 {id:'qwen25-05b',label:'Qwen 2.5 0.5B · lighter',bytes:491400032,url:'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf',source:'Qwen · official Q4_K_M · smaller memory footprint',license:'Apache 2.0',reasoning:false},
 {id:'smollm2-135m',label:'SmolLM2 135M · optional voice',bytes:77571936,url:'https://huggingface.co/Mungert/SmolLM2-135M-Instruct-GGUF/resolve/980b4318b34b2f20e60c89d8f8a98283ec83cbd6/SmolLM2-135M-Instruct-q4_0.gguf',source:'HuggingFaceTB model · Mungert Q4_0',license:'Apache 2.0',reasoning:false},
 {id:'qwen3-06b',label:'Qwen3 0.6B',bytes:396705472,url:'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/50968a4468ef4233ed78cd7c3de230dd1d61a56b/Qwen3-0.6B-Q4_K_M.gguf',source:'Qwen model · Unsloth Q4_K_M · direct replies',license:'Apache 2.0',reasoning:false,architecture:'qwen3'},
];
export const VOICE_MODEL=BUILTIN_MODELS[3];
export const DEFAULT_MODEL=BUILTIN_MODELS[2];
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
export function localPromptBudget(){return activeModelId()==='qwen3-06b'?1536:(sessionModel?.reasoning??BUILTIN_MODELS.find(m=>m.id===selectedModelId())?.reasoning)?2400:3496;}
export const LOCAL_MODEL=DEFAULT_MODEL.label+' · on this device';
export const MODEL_BYTES=DEFAULT_MODEL.bytes;
export const MODEL_DOWNLOAD='492 MB';
export const MODEL_URL=DEFAULT_MODEL.url!;
export const formatModelSize=(bytes:number)=>bytes>=1e9?`${(bytes/1e9).toFixed(2)} GB`:`${Math.ceil(bytes/1e6)} MB`;
