<script lang="ts">
 // The Vestige menu: the usual (a new chat, talking off the record) and what only Vestige does:
 // memories that come back, a preview of what one would bring back, a seal the person's own
 // Vestige recomputes from its signed log, any AI, and one memory shared by all of their AIs.
 // Every item is real; only Bring your memories home writes, after the person reviews.
 import {tick} from 'svelte';
 import {owner,type Seal} from './lib/desktop/runtime';
 import {emit} from './lib/mind/bus';
 import {isGuardianOrbSupported} from './lib/mind/guardian-orb';

 let {offRecord=$bindable(false)}:{offRecord?:boolean}=$props();
 let open=$state(false);
 let button:HTMLButtonElement|undefined=$state();
 let panel:HTMLDivElement|undefined=$state();
 let sealing=$state(false);
 let seal=$state<Seal|null>(null);
 let sealError=$state('');

 type Item={id:string;label:string;hint:string;run:()=>void|Promise<void>;keep?:boolean};
 const close=()=>{open=false;button?.focus();};
 // hardcode-scan: protocol (menu navigation routes and event bus actions)
 const groups:{title:string;items:Item[]}[]=[
  {title:'Conversation',items:[
   {id:'new',label:'New chat',hint:'A fresh conversation. Your memory stays.',run:()=>{emit('goto',{tab:'talk'});emit('newChat',true);}},
   {id:'chats',label:'Your chats',hint:'Every conversation you’ve had, kept on this device.',run:()=>{emit('goto',{tab:'talk'});emit('chats',true);}},
   {id:'record',label:'Off the record',hint:'Talk without saving anything, so nothing can come back from it.',run:()=>{offRecord=!offRecord;emit('offRecord',offRecord);emit('goto',{tab:'talk'});}},
  ]},
  {title:'Your memory',items:[
   {id:'came',label:'What came back',hint:'Old moments that matter again, and why.',run:()=>{emit('goto',{tab:'came'});emit('section','came');}},
   {id:'who',label:'People and places',hint:'Everyone and everywhere in your mind.',run:()=>{emit('goto',{tab:'came'});emit('section','who');}},
   {id:'tree',label:'Belief evolution tree',hint:'Watch how your beliefs evolved across immutable Strata versions.',run:()=>emit('beliefTree',null)},
   {id:'capsules',label:'Time capsule stars',hint:'AES-GCM sealed letters orbiting your sky until a causal trigger fires.',run:()=>emit('capsules',true)},
   ...(isGuardianOrbSupported()?[{id:'guardian',label:'Floating Guardian orb',hint:'Pop a 220px living Heart above Slack, Mail, or VS Code for live RSB checks.',run:()=>emit('guardianOrb',true)}]:[]),
   {id:'bring',label:'Bring your memories home',hint:'From ChatGPT, Claude or another AI, with their original dates.',run:()=>emit('bring',true)},
   {id:'try',label:'What would it bring back?',hint:'Pick any memory and preview it. Nothing is written.',run:()=>{emit('goto',{tab:'came'});emit('section','try');}},
   {id:'seal',label:'Check my memory’s seal',hint:'Your Vestige recomputes its signed chain right now.',keep:true,run:checkSeal},
  ]},
  {title:'Your AIs',items:[
   {id:'choose',label:'Choose your AI',hint:__WEB__?'Hosted Gemma 4, BYOK key, local Ollama, or offline WebGPU.':'Free on this device, Claude, or any other service.',run:()=>{emit('goto',{tab:'talk'});emit('choose',true);}},
   {id:'connect',label:'Connections',hint:'Your companion, AI services and memory connections.',run:()=>emit('goto',{tab:'connections'})},
   {id:'dash',label:'Open your dashboard',hint:'The full Vestige dashboard for this memory.',run:()=>void owner.openDashboard()},
  ]},
  {title:'You',items:[
   {id:'settings',label:'Settings',hint:'Your name, how Stara talks, your AI, privacy and more.',run:()=>emit('settings',true)},
   {id:'pro',label:'Salience Pro',hint:'Unlimited external working memory. $20/month.',run:()=>emit('pro',true)},
  ]},
 ];
 if(__WEB__)for(const group of groups)group.items=group.items.filter(item=>!['seal','dash','try'].includes(item.id));
 const all=groups.flatMap(g=>g.items);

 async function checkSeal(){
  sealing=true;seal=null;sealError='';
  try{seal=await owner.seal();}
  catch(e){sealError=e instanceof Error?e.message:String(e);}
  finally{sealing=false;}
 }
 async function choose(item:Item){
  await item.run();
  if(!item.keep)close();
 }
 async function toggle(){
  open=!open;
  if(open){seal=null;sealError='';await tick();panel?.querySelector<HTMLButtonElement>('[role="menuitem"],[role="menuitemcheckbox"]')?.focus();}
 }
 function keys(ev:KeyboardEvent){
  const items=[...(panel?.querySelectorAll<HTMLButtonElement>('[role="menuitem"],[role="menuitemcheckbox"]')??[])];
  const at=items.indexOf(document.activeElement as HTMLButtonElement);
  if(ev.key==='Escape'){ev.preventDefault();close();}
  else if(ev.key==='ArrowDown'){ev.preventDefault();items[(at+1)%items.length]?.focus();}
  else if(ev.key==='ArrowUp'){ev.preventDefault();items[(at-1+items.length)%items.length]?.focus();}
  else if(ev.key==='Home'){ev.preventDefault();items[0]?.focus();}
  else if(ev.key==='End'){ev.preventDefault();items[items.length-1]?.focus();}
 }
 function outside(ev:PointerEvent){
  if(open&&!panel?.contains(ev.target as Node)&&!button?.contains(ev.target as Node))open=false;
 }
 const short=(s:string|null|undefined)=>s?`${s.slice(0,10)}…`:'';
</script>

{#snippet glyph(id:string)}
 <!-- One family of line icons, drawn in the field's light: a 24 grid, one stroke weight. -->
 <svg viewBox="0 0 24 24">
  {#if id==='new'}<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4H6.5A2.5 2.5 0 0 1 4 13.5z"/><path d="M12 6.5v6M9 9.5h6"/>
  {:else if id==='chats'}<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/><path d="M3.5 12H2M22 12h-1.5"/>
  {:else if id==='record'}<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c5 0 8.5 4.5 9.5 7a13 13 0 0 1-2.4 3.4M6.6 6.6C4.4 8 3 10.2 2.5 12c1 2.5 4.5 7 9.5 7 1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>
  {:else if id==='came'}<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 17.5a3.5 3.5 0 0 1-6 2.4"/><path d="M19.4 21v-3.4H16"/>
  {:else if id==='who'}<circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.7-3.4 3-5.3 6-5.3s5.3 1.9 6 5.3"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14.4c2.3.3 3.9 1.9 4.5 4.6"/>
  {:else if id==='tree'}<circle cx="6" cy="18" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M7.6 16.4l2.8-2.8M13.6 10.4l2.8-2.8"/><circle cx="18" cy="15" r="1.8"/><path d="M13.9 13.1l2.4 1.2"/>
  {:else if id==='capsules'}<path d="M12 3l2.2 6.2L20.5 12l-6.3 2.8L12 21l-2.2-6.2L3.5 12l6.3-2.8z"/><circle cx="12" cy="12" r="1.8"/>
  {:else if id==='guardian'}<rect x="3" y="4" width="18" height="14" rx="2"/><circle cx="15.5" cy="12.5" r="3.2"/><path d="M15.5 11v3M14 12.5h3"/>
  {:else if id==='bring'}<path d="M4 11.5 12 5l8 6.5V20H4z"/><path d="M12 9v7.5M9 13.5l3 3 3-3"/>
  {:else if id==='try'}<path d="M2.5 12C3.5 9.5 7 5 12 5s8.5 4.5 9.5 7c-1 2.5-4.5 7-9.5 7s-8.5-4.5-9.5-7z"/><circle cx="12" cy="12" r="3"/><path d="M12 1.5v1.5M20 4l-1 1M4 4l1 1"/>
  {:else if id==='seal'}<path d="M12 2.5 19.5 5.5v6c0 4.6-3.2 8.6-7.5 10-4.3-1.4-7.5-5.4-7.5-10v-6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>
  {:else if id==='choose'}<rect x="6" y="6" width="12" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.4"/><path d="M9.5 2.5V6M14.5 2.5V6M9.5 18v3.5M14.5 18v3.5M2.5 9.5H6M2.5 14.5H6M18 9.5h3.5M18 14.5h3.5"/>
  {:else if id==='connect'}<circle cx="5.5" cy="12" r="2.5"/><circle cx="18.5" cy="5.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/><path d="M7.8 10.9l8.4-4.2M7.8 13.1l8.4 4.2"/>
  {:else if id==='dash'}<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>
  {:else if id==='settings'}<path d="M4 7h9M17 7h3M4 17h3M11 17h9M4 12h3M11 12h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/><circle cx="9" cy="12" r="2"/>
  {:else if id==='pro'}<path d="M7 3.5h10l4 5.5-9 11.5L3 9z"/><path d="M3 9h18M12 20.5 8.5 9 12 3.5 15.5 9z"/>
  {:else}<circle cx="12" cy="12" r="3"/>{/if}
 </svg>
{/snippet}

<svelte:window onpointerdown={outside} onkeydown={(e)=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='n'&&!e.shiftKey){e.preventDefault();void choose(all[0]);}}}/>

<div class="menu">
 <button bind:this={button} class="trigger" class:open aria-haspopup="menu" aria-expanded={open} aria-controls="vestige-menu" onclick={()=>void toggle()}>
  <span class="dot" class:off={offRecord} aria-hidden="true"></span>Vestige<span class="caret" aria-hidden="true">▾</span>
 </button>
 {#if open}
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="panel" id="vestige-menu" role="menu" aria-label="Vestige" tabindex="-1" bind:this={panel} onkeydown={keys}>
   {#each groups as g (g.title)}
    <p class="group">{g.title}</p>
    {#each g.items as item (item.id)}
     {#if item.id==='record'}
      <button role="menuitemcheckbox" aria-checked={offRecord} class="item" class:on={offRecord} onclick={()=>void choose(item)}>
       <span class="icon" aria-hidden="true">{@render glyph(item.id)}</span>
       <span class="words"><b>{item.label}</b><span>{offRecord?'On: nothing you say now is saved.':item.hint}</span></span>
       <span class="switch" aria-hidden="true"><i></i></span>
      </button>
     {:else}
      <button role="menuitem" class="item" onclick={()=>void choose(item)} disabled={item.id==='seal'&&sealing}>
       <span class="icon" aria-hidden="true">{@render glyph(item.id)}</span>
       <span class="words"><b>{item.label}</b>
        {#if item.id==='seal'&&sealing}<span>Checking the chain…</span>
        {:else if item.id==='seal'&&seal}
         <span class="sealed" class:bad={!seal.chainValid}>{seal.chainValid&&seal.locallyVerified?'Sealed':'The chain did not verify'} · {seal.framesVerified.toLocaleString()} entries rechecked · receipt {short(seal.receiptId)}</span>
        {:else if item.id==='seal'&&sealError}<span class="sealed bad">{sealError}</span>
        {:else}<span>{item.hint}</span>{/if}
       </span>
       {#if item.id==='new'}<kbd>⌘N</kbd>{/if}
      </button>
     {/if}
    {/each}
   {/each}
  </div>
 {/if}
</div>

<style>
 .menu{position:relative}
 /* Matches the nav's own buttons, which it sits beside. */
 .trigger{all:unset;cursor:pointer;display:flex;align-items:center;gap:7px;padding:8px 14px;border-radius:999px;font:600 12.5px ui-sans-serif,system-ui;color:#d9d0f5;white-space:nowrap}
 .trigger:hover,.trigger:focus-visible,.trigger.open{color:#fff;text-shadow:0 0 14px #d9c6ff}
 .dot{width:7px;height:7px;border-radius:50%;background:#b48cff;box-shadow:0 0 8px #b48cff}
 .dot.off{background:#8e8aa8;box-shadow:none}
 .caret{font-size:9px;opacity:.7;transition:transform .2s}
 .trigger.open .caret{transform:rotate(180deg)}
 /* A pool of night under the ribbon: solid behind every word, feathered at its edges, no outline. */
 .panel{position:absolute;top:calc(100% + 10px);left:0;width:min(330px,calc(100vw - 24px));box-sizing:border-box;max-height:min(78vh,640px);overflow:auto;padding:14px 10px 18px;background:#07051af7;box-shadow:0 0 50px 34px #07051aee;backdrop-filter:blur(14px);animation:drop .18s cubic-bezier(.2,.7,.2,1);z-index:30}
 @keyframes drop{from{opacity:0;transform:translateY(-6px)}}
 .group{margin:10px 10px 4px;font:600 10px ui-monospace,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;color:#8e8aa8}
 .group:first-child{margin-top:4px}
 .item{all:unset;position:relative;box-sizing:border-box;display:grid;grid-template-columns:22px 1fr auto;gap:10px;align-items:center;width:100%;padding:9px 10px;cursor:pointer;color:#ece8fa}
 .item::before{content:'';position:absolute;left:0;top:10px;bottom:10px;width:2px;border-radius:2px;background:#b48cff00;transition:background .2s,box-shadow .2s}
 .item:hover::before,.item:focus-visible::before{background:#d9c6ff;box-shadow:0 0 10px #b48cff}
 .item:hover .words b,.item:focus-visible .words b{color:#fff;text-shadow:0 0 14px #b48cffcc}
 .item:disabled{cursor:progress;opacity:.8}
 .icon{display:grid;place-items:center;color:#cdb8ff}
 .icon svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 4px #b48cff66);transition:filter .2s,color .2s}
 .item:hover .icon,.item:focus-visible .icon{color:#fff}
 .item:hover .icon svg,.item:focus-visible .icon svg{filter:drop-shadow(0 0 7px #d9c6ff)}
 .item.on .icon{color:#ffd58a}
 .words{display:grid;gap:1px}.words b{font:600 13.5px ui-sans-serif,system-ui}.words span{font-size:11.5px;color:#9d98b8;line-height:1.35}
 .sealed{color:#6ff3d6!important}.sealed.bad{color:#ff9b8a!important}
 kbd{font:10.5px ui-monospace,Menlo,monospace;color:#8e8aa8}
 .switch{width:30px;height:17px;border-radius:999px;background:#2a2346;position:relative;transition:background .2s}
 .switch i{position:absolute;top:2px;left:2px;width:13px;height:13px;border-radius:50%;background:#cfc8e8;transition:transform .2s}
 .item.on .switch{background:#6e5aa8}.item.on .switch i{transform:translateX(13px);background:#fff}
 @media (prefers-reduced-motion:reduce){.panel{animation:none}}

</style>
