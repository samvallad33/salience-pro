import type {Page} from '@playwright/test';

/**
 * A stand-in for the app's Rust side, behind the same `invoke` boundary the real app uses: an
 * in-memory Vestige (memories, Backfill receipts, a seal), a local AI, and the person's other AIs.
 * A Talk save that names a person together with a health fact raises that person's older
 * memories, as Backfill does, so every screen can be driven end to end in a browser.
 */
export type Fake = {connected?:boolean;ai?:boolean;models?:string[];thread?:unknown[]};
export type Call = {command:string;args:Record<string,unknown>};

export async function companionHarness(page:Page,fake:Fake={}){
 await page.addInitScript((fake:Fake)=>{
  const now=Date.parse('2026-10-25T16:00:00Z');
  const iso=(min:number)=>new Date(now-min*60000).toISOString();
  const calls:{command:string;args:Record<string,unknown>}[]=[];
  let seq=0x200;
  const nextId=()=>`mem-${(seq++).toString(16).padStart(16,'0')}`;
  type M={id:string;content:string;nodeType:string;tags:string[];createdAt:string;retentionStrength:number;source?:string;reviewCount?:number};
  const memories:M[]=[
   {id:'mem-0000000000000101',content:'Dinner with Maya at Bangkok Garden last Friday; she loved the pad thai.',nodeType:'event',tags:['person:Maya','place:Bangkok Garden','companion'],createdAt:iso(600),retentionStrength:0.9,source:'talk',reviewCount:3},
   {id:'mem-0000000000000102',content:'Leo has been exhausted and thirsty lately.',nodeType:'fact',tags:['person:Leo','health:thirst'],createdAt:iso(300),retentionStrength:0.8,source:'Claude Code',reviewCount:1},
   {id:'mem-0000000000000103',content:'The user prefers quiet restaurants.',nodeType:'preference',tags:['preference:ambience=quiet','companion'],createdAt:iso(100),retentionStrength:0.7,source:'talk'},
  ];
  const receipts:Record<string,unknown>[]=[];
  let ai=fake.ai!==false;
  let provider={kind:'ollama',model:ai?'qwen3.6:35b-a3b-q4_K_M':'',url:'http://127.0.0.1:11434',hasKey:false};
  const store='/Users/sam/Library/Application Support/com.vestige.core';
  const server='/Applications/Vestige Companion.app/Contents/MacOS/vestige-mcp';
  const agents=[
   {id:'claude_desktop',name:'Claude Desktop',config:'/Users/sam/Library/Application Support/Claude/claude_desktop_config.json',installed:true,connected:false,entry:{command:server,args:['--data-dir',store]},how:'write'},
   {id:'cursor',name:'Cursor',config:'/Users/sam/.cursor/mcp.json',installed:false,connected:false,entry:{command:server,args:['--data-dir',store]},how:'write'},
   {id:'claude_code',name:'Claude Code',config:'/Users/sam/.claude.json',installed:true,connected:false,entry:{command:server,args:['--data-dir',store]},how:`claude mcp add --scope user vestige -- '${server}' --data-dir '${store}'`},
  ];
  const status=()=>({
   connected:fake.connected!==false,ai,name:'Sam',provider:ai?provider:null,
   health:fake.connected===false?null:{status:'healthy',version:'5.0.1',totalMemories:memories.length,averageRetention:0.9},
   error:fake.connected===false?{code:'offline',message:'Vestige is not answering on port 3939'}:null,
   port:3939,dashboard:'http://127.0.0.1:3939/dashboard',store,install:'owner_ready',
  });
  const tagsOf=(said:string)=>{
   const tags:string[]=[];
   for(const name of ['Maya','Leo','Clara','Noah'])if(said.includes(name))tags.push(`person:${name}`);
   if(/peanut/i.test(said))tags.push('allergy:peanut');
   if(/diabetes/i.test(said))tags.push('condition:diabetes');
   return tags;
  };
  const fail=(code:string,message:string)=>Promise.reject({code,message});
  async function invoke(command:string,args?:{request?:Record<string,unknown>}){
   calls.push({command,args:JSON.parse(JSON.stringify(args??{}))});
   const req=(args?.request??{}) as Record<string,string>;
   switch(command){
    case 'owner_status':return status();
    case 'memories_recent':case 'memories_field':return {memories:[...memories].reverse(),total:memories.length};
    case 'owner_memory':{const m=memories.find(x=>x.id===req.id);return m??fail('not_found','No such memory');}
    case 'rsb_receipts':return {receipts};
    case 'rsb_preview':return {trigger_id:req.id,changes:[],would_change:0,scanned:2};
    case 'dashboard_open':return null;
    case 'local_ai_status':return {running:true,models:fake.models??['qwen3.6:35b-a3b-q4_K_M','gemma4:26b']};
    case 'local_ai_progress':return null;
    case 'local_ai_pull':return true;
    case 'ai_provider_set':
     provider={kind:req.kind,model:req.model??(req.kind==='anthropic'?'claude-haiku-5-5':'qwen3.6:35b-a3b-q4_K_M'),url:req.url??(req.kind==='anthropic'?'https://api.anthropic.com':'http://127.0.0.1:11434'),hasKey:provider.hasKey&&req.kind==='anthropic'};
     ai=true;return true;
    case 'ai_key_set':provider={...provider,hasKey:true};return true;
    case 'ai_key_clear':provider={...provider,hasKey:false};return false;
    case 'agents_status':return agents;
    case 'agents_connect':{const a=agents.find(x=>x.id===req.id);if(!a)return fail('refused','Unknown AI');a.connected=true;return true;}
    case 'memory_seal':return {memoryId:memories[memories.length-1].id,receiptId:'eff-000000000000015e',chainValid:true,framesVerified:472,segmentsVerified:1,sealedSegmentsVerified:0,gateAllowed:true,locallyVerified:true,payloadDigest:'7d0808f5f3958df440d5b8d20a10b182e06921f8c6a490c354eb0862aa0ae72f'};
    case 'companion_turn':{
     const said=String(req.message);
     if(/^fail:/.test(said))return fail('ai_offline','Your free AI on this Mac isn\'t running. Open Ollama, then try again.');
     const tags=tagsOf(said);
     let saved:{id:string;memory:string;tags:string[]}|null=null;
     const came_back:Record<string,unknown>[]=[];
     if((req as Record<string,unknown>).remember!==false){
      const m:M={id:nextId(),content:`The user said: ${said}`,nodeType:'note',tags:[...tags,'companion'],createdAt:new Date(now+calls.length*1000).toISOString(),retentionStrength:1,source:'talk'};
      memories.push(m);saved={id:m.id,memory:m.content,tags};
      const person=tags.find(t=>t.startsWith('person:'));
      if(person&&tags.some(t=>/^(allergy|condition|health):/.test(t))){
       for(const old of memories){
        if(old===m||!old.tags.includes(person))continue;
        const receipt=`eff-${(0x900+receipts.length).toString(16).padStart(12,'0')}`;
        const reason=`A new health fact about ${person.slice(7)} makes this older memory about the same person relevant.`;
        receipts.push({memory_id:old.id,trigger_id:m.id,shared_entity:person,reason,old_score:2.4,new_score:3.6,receipt_id:receipt,timestamp_ms:now+receipts.length});
        came_back.push({memory_id:old.id,content:old.content,shared_entity:person,reason,old_score:2.4,new_score:3.6,receipt_id:receipt});
       }
      }
     }
     const reply=came_back.length?'That might connect to the night at Bangkok Garden: pad thai is often made with peanuts.':'Got it.';
     return {model:provider.model,reply,saved,save_error:null,came_back,used:came_back.map(c=>c.memory_id)};
    }
   }
   return fail('refused',`Unregistered command ${command}`);
  }
  if(fake.thread)localStorage.setItem('vestige.talk.v1',JSON.stringify(fake.thread));
  Object.assign(window,{companionCalls:calls,__TAURI_INTERNALS__:{invoke,transformCallback:()=>0}});
 },fake);
}

/** Every call the page made to the Rust side so far. */
export const callsOf=(page:Page)=>page.evaluate(()=>(window as unknown as {companionCalls:Call[]}).companionCalls);
