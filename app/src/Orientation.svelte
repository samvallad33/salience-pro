<script lang="ts">
 // The first time Talk opens: four notes on the sky, each joined by a thread of light to what it
 // explains (the heart, Your universe, the place to talk, and what Backfill does when something
 // comes back). Words on the sky beside the chat, never over it; the app underneath stays usable;
 // shown once, and skippable. The last note plays a labelled example in the chat and in the sky
 // together; nothing is saved and the example's light leaves no trace.
 import {onMount} from 'svelte';
 import {fade} from 'svelte/transition';
 import {mind,panelLeft,emit,tabAnchor} from './lib/mind/bus';
 import {fly} from './lib/mind/flight';
 import {persona,savePersona} from './lib/persona.svelte';
 import {motion} from './lib/motion.svelte';

 type Spot={x:number;y:number};
 type Note={kind:'heart'|'universe'|'talk'|'backfill';title:string;text:string;target:Spot;at:Spot;align:'center'|'right'};
 let notes=$state<Note[]>([]);
 let step=$state(0);
 let W=$state(1200),H=$state(800);
 let playing=$state(false);
 const still=$derived(motion.reduced);
 const note=$derived(notes[step]??null);
 const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
 /** The example's light: a memory that only ever exists in this orientation, forgotten when it lands. */
 const EXAMPLE='example:orientation';

 /** Where each note sits and what its thread reaches, read from the live layout. */
 function measure(){
  W=innerWidth;H=innerHeight;
  const left=panelLeft();
  const h=mind.engine?.heart()??{x:left/2,y:H/2,r:90};
  const tab=document.querySelector('.tab-came')?.getBoundingClientRect();
  const talk=document.querySelector('.talk .composer')?.getBoundingClientRect();
  const gold=document.querySelector('.talk .example .cameback')?.getBoundingClientRect();
  const sky=Math.max(316,Math.min(W-24,left-56));
  const centerX=Math.max(180,Math.min(W-180,h.x));
  const back=gold??talk;
  // hardcode-scan: protocol (orientation UI callout anchors)
  notes=[
   {kind:'heart',title:'Your heart',text:`Every memory you share becomes a light around it. It beats as you type, and pulses in gold when a forgotten piece of your past wakes up.`,
    target:{x:h.x,y:h.y+h.r*0.55},at:{x:centerX,y:Math.min(H-150,h.y+h.r+96)},align:'center'},
   ...(tab?[{kind:'universe' as const,title:'Your universe',text:'The people, places, and boundaries you care about—and every moment that woke up in hindsight, with why.',
    target:{x:tab.left+14,y:tab.top+tab.height/2},at:{x:sky,y:tab.top+tab.height/2+64},align:'right' as const}]:[]),
   ...(talk?[{kind:'talk' as const,title:`Talk with ${persona.companion}`,text:`Say anything. No folders, no tags. Stara acts as your external working memory so you never have to predict what will matter.`,
    target:{x:talk.left,y:talk.top+talk.height/2},at:{x:sky,y:talk.top+talk.height/2-44},align:'right' as const}]:[]),
   ...(back?[{kind:'backfill' as const,title:'When something comes back',
    text:`When a casual detail from years ago suddenly collides with today, Retroactive Salience wakes it up before you make a mistake. In the chat it arrives in gold with an exact receipt. In the sky its light rises and lands in Your universe.`,
    // Under the heart, on open sky: the light rises above it and flies to the top, so the words stay clear of both.
    // The beacon sits on the gold thread just left of the words, so it never covers them.
    target:{x:back.left-(gold?16:0),y:back.top+back.height/2},at:{x:centerX,y:Math.min(H-230,h.y+h.r+80)},align:'center' as const}]:[]),
  ];
 }
 /**
  * Backfill, shown both ways at once: the example lines in the chat, and in the sky the heart's gold
  * beat, the example memory rising over it on a gold thread to its line in the chat, then its light
  * flying to Your universe and landing. Nothing is saved; the example light is forgotten after.
  */
 async function demo(){
  if(playing)return;
  playing=true;
  emit('example',true);
  await sleep(450);
  measure();
  const e=mind.engine;
  if(e&&!still&&panelLeft()>0){
   e.place({id:EXAMPLE,createdAt:new Date(Date.now()-90*86_400_000).toISOString(),retention:0.6,tags:['person:Maya'],nodeType:'event'});
   await sleep(300);
   e.swell(EXAMPLE,'person:Maya');
   const gold=document.querySelector('.talk .example .cameback')?.getBoundingClientRect();
   const link=gold?e.link(EXAMPLE,gold.top+gold.height/2,'gold'):null;
   await sleep(2100);
   if(link!==null)e.unthread(link);
   const from=e.release(EXAMPLE);
   if(from)await fly({from,to:()=>tabAnchor(),tone:'gold',duration:1100,impact:'big',label:'✦ Maya came back',
    via:(f,t)=>[{x:f.x,y:Math.max(4,t.y-32)},{x:t.x-70,y:Math.max(4,t.y-32)}]});
   e.forget(EXAMPLE);
  }
  playing=false;
 }
 function leave(){emit('example',false);mind.engine?.forget(EXAMPLE);}
 function next(){
  if(step<notes.length-1){
   step++;
   if(notes[step]?.kind==='backfill')void demo();
   else mind.engine?.takeIn();
  }
  else done();
 }
 function done(){leave();savePersona({oriented:true});}
 /** The thread: a soft curve from the note's edge to its target. */
 const path=(n:Note)=>{
  const from={x:n.align==='right'?n.at.x+18:n.at.x,y:n.align==='right'?n.at.y:n.at.y-14};
  const mx=(from.x+n.target.x)/2;
  return `M${from.x} ${from.y} C${mx} ${from.y} ${mx} ${n.target.y} ${n.target.x} ${n.target.y}`;
 };

 onMount(()=>{
  // The welcome fades out first; the layout is read once it has settled.
  const t=setTimeout(()=>{measure();mind.engine?.takeIn();},still?0:700);
  addEventListener('resize',measure);
  return()=>{clearTimeout(t);removeEventListener('resize',measure);leave();};
 });
</script>

{#if note}
 <div class="orient" class:gold={note.kind==='backfill'} transition:fade={{duration:still?0:300}}>
  <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
   <defs>
    <linearGradient id="o-thread" x1="0" x2="1"><stop offset="0" stop-color="#e6dbff" stop-opacity=".1"/><stop offset="1" stop-color="#e6dbff" stop-opacity=".9"/></linearGradient>
    <linearGradient id="o-gold" x1="0" x2="1"><stop offset="0" stop-color="#ffe2a8" stop-opacity=".1"/><stop offset="1" stop-color="#ffe2a8" stop-opacity=".95"/></linearGradient>
   </defs>
   {#key `${step}:${note.target.y}`}
    <path class="thread" d={path(note)} pathLength="1"/>
    <circle class="beacon" cx={note.target.x} cy={note.target.y} r="7"/>
    <circle class="ring" cx={note.target.x} cy={note.target.y} r="7"/>
   {/key}
  </svg>
  {#key step}
   <div class="note {note.align}" style:left={`${note.at.x}px`} style:top={`${note.at.y}px`} role="dialog" aria-label={note.title} aria-live="polite">
    <p class="eyebrow">✦ {note.title.toUpperCase()} · {step+1} OF {notes.length}</p>
    <p class="text">{note.text}</p>
    <p class="acts">
     {#if note.kind==='backfill'}<button class="ghost" disabled={playing} onclick={()=>void demo()}>{playing?'Watch the sky…':'Show me again'}</button>{/if}
     <button class="primary" onclick={next}>{step<notes.length-1?'Next':'Begin'}</button>
     {#if step<notes.length-1}<button class="ghost" onclick={done}>Skip</button>{/if}
    </p>
   </div>
  {/key}
 </div>
{/if}

<style>
 /* Above the field and Talk, under the welcome and any dialog. Only the words take the pointer. */
 .orient{position:fixed;inset:0;z-index:15;pointer-events:none}
 svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
 .thread{fill:none;stroke:url(#o-thread);stroke-width:1.4;stroke-dasharray:1 1;stroke-dashoffset:1;filter:drop-shadow(0 0 6px #b48cff);animation:draw .9s cubic-bezier(.2,.7,.2,1) .15s forwards}
 .gold .thread{stroke:url(#o-gold);filter:drop-shadow(0 0 6px #ffb04a)}
 @keyframes draw{to{stroke-dashoffset:0}}
 .beacon{fill:#fff;filter:drop-shadow(0 0 8px #d9c6ff) drop-shadow(0 0 18px #8a5cff)}
 .gold .beacon{filter:drop-shadow(0 0 8px #ffe2a8) drop-shadow(0 0 18px #ffb04a)}
 .ring{fill:none;stroke:#e6dbff;stroke-width:1.5;transform-box:fill-box;transform-origin:center;animation:ring 1.8s ease-out infinite}
 .gold .ring{stroke:#ffd58a}
 @keyframes ring{from{opacity:.9;transform:scale(1)}to{opacity:0;transform:scale(4)}}

 /* The note: words on the sky, on a soft shade with no edge. */
 .note{position:absolute;width:min(300px,calc(100vw - 32px));display:grid;gap:8px;pointer-events:auto;isolation:isolate;animation:rise .5s cubic-bezier(.2,.7,.1,1) both}
 .gold .note{width:min(360px,calc(100vw - 32px))}
 .note.center{transform:translateX(-50%);text-align:center}
 .note.right{transform:translateX(-100%) translateY(-50%);text-align:right}
 .note::before{content:'';position:absolute;inset:-36px -54px;z-index:-1;pointer-events:none;background:radial-gradient(closest-side,#05040bd9 0%,#05040b99 55%,#05040b00 100%)}
 @keyframes rise{from{opacity:0;translate:0 10px}}
 .eyebrow{margin:0;font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#cdb8ff}
 .gold .eyebrow{color:#ffd58a;text-shadow:0 0 10px #ffb04a88}
 .text{margin:0;font-size:16px;line-height:1.5;color:#f1ecff;text-shadow:0 0 14px #05040b}
 .acts{display:flex;gap:20px;align-items:baseline;margin:2px 0 0}
 .note.center .acts{justify-content:center}
 .note.right .acts{justify-content:flex-end}
 .primary{all:unset;position:relative;cursor:pointer;padding:4px 1px;color:#fff;font:600 14px ui-sans-serif,system-ui;text-shadow:0 0 16px #b48cffaa}
 .primary::after{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;border-radius:2px;background:linear-gradient(90deg,#b48cff,#efe4ff 55%,#b48cff00);box-shadow:0 0 10px #b48cff}
 .primary:hover,.primary:focus-visible{text-shadow:0 0 22px #d9c6ff}
 .gold .primary{text-shadow:0 0 16px #ffc95aaa}
 .gold .primary::after{background:linear-gradient(90deg,#ffd98a,#fff3d6 55%,#ffd98a00);box-shadow:0 0 10px #ffc95a}
 .ghost{all:unset;cursor:pointer;color:#a9a3c8;font:500 12.5px ui-sans-serif,system-ui;text-decoration:underline;text-decoration-color:#a9a3c844;text-underline-offset:3px}
 .ghost:hover:not(:disabled),.ghost:focus-visible{color:#fff}
 .ghost:disabled{cursor:default;text-decoration:none;color:#ffd58a}
 @media (prefers-reduced-motion:reduce){.thread{animation:none;stroke-dashoffset:0}.ring,.note{animation:none}}
</style>
