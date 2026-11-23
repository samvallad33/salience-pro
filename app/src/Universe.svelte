<script lang="ts">
 // Your universe is the whole window. The WebGPU sky behind it holds the heart. In the overview the
 // heart is at the centre with people and places around it. Choosing someone is a journey: the view
 // zooms into them, the heart sinks to the bottom, and their own page opens: their memories as calm
 // stations through time, oldest to newest, with nothing joined that the log did not join. A recorded
 // Backfill update replays as gold arcs from the memory that caused it to the memories it reached, and
 // a gold handle on the time line scrubs from before to after. One block of words at a time, above
 // its orb. Browsing, replaying and scrubbing redraw what was recorded; nothing here writes.
 import {untrack,type Snippet} from 'svelte';
 import type {OwnerMemory} from './lib/desktop/runtime';
 import type {Change} from './lib/rsb';
 import {identities} from './lib/rsb';
 import {tally,layout,events,sentence,learned,glow,chrono,memoryKind,month,moment,nameOf,kindOf,along,nearest,within,type SalienceEvent,type Xy} from './lib/universe';
 import {burst} from './lib/mind/flight';
 import {emit,mind,cache,memories as fetched} from './lib/mind/bus';
 import {owner} from './lib/desktop/runtime';
 import {persona} from './lib/persona.svelte';
 import {memoryVoice} from './lib/voice';
 import {motion as motionPrefs,saveMotion} from './lib/motion.svelte';
 import IdentityGlyph from './IdentityGlyph.svelte';
 import {identityGlyph} from './lib/identity-glyph';
 import {computeCounterfactualRipple,computeOrbitDrift} from './lib/causal-studio';
 import {deriveKerrSingularity} from './lib/mind/kerr-composite';

 let {
  all,changes,lookup,born=null,rail=true,counts=[],clearLeft=0,
  focus=$bindable(null),picked=$bindable(null),replay=$bindable(null),
  controls,
 }:{
  all:OwnerMemory[];changes:Change[];lookup:(id:string)=>OwnerMemory|undefined;born?:string|null;rail?:boolean;
  /** How far a list floating down the left reaches (CSS px): islands under it step out of the way. */
  clearLeft?:number;
  /** Whole-store tag counts, most talked about first; without them, the loaded memories are counted. */
  counts?:{tag:string;count:number}[];
  focus?:string|null;picked?:string|null;replay?:string|null;
  controls?:Snippet<[OwnerMemory,Change|null]>;
 }=$props();

 // Motion: full or reduced, and the ambient breathing can be paused. Every action works either way.
 const MOTION='vestige.motion.v1';
 let paused=$state(false);
 try{const v=JSON.parse(localStorage.getItem(MOTION)??'null');if(typeof v?.paused==='boolean')paused=v.paused;}catch{/* per-viewer convenience only */}
 $effect(()=>{try{localStorage.setItem(MOTION,JSON.stringify({motion:motionPrefs.choice,paused}));}catch{/* per-viewer convenience only */}});
 const still=$derived(motionPrefs.reduced);

 // Opening someone or something loads its newest memories from the whole store, not just the recent ones.
 let loading=$state(false);
 $effect(()=>{
  const f=focus;if(!f)return;
  loading=true;
  void owner.tagged(f).then(r=>cache(r.memories)).catch(()=>{}).finally(()=>{if(focus===f)loading=false;});
 });
 // The camera: the overview holds the heart at the centre; a person's page sinks it to the bottom.
 $effect(()=>{const f=focus;untrack(()=>mind.engine?.setRoom(f?'person':'universe'));});
 $effect(()=>()=>mind.engine?.setRoom('universe'));

 // The window, in CSS pixels.
 let W=$state(1200),H=$state(800);
 let root:HTMLElement|undefined=$state();
 const HEART=$derived({x:W/2,y:H/2});

 // ---------- the overview ----------
 // The greeting holds the top-left corner: an anchor that would land under it moves just below.
 // The words under the heart are never covered either: an island on them moves just below them.
 // #10 Silent "Orbit Drift" Seismograph: FSRS-6 retrievability physically migrates anchors outward
 // toward the cold violet rim as time passes (or when scrubbed forward +45d..+180d).
 let driftDays=$state(0);
 const driftReport=$derived(computeOrbitDrift(all,changes,driftDays));
 $effect(()=>{
  const d=driftDays;
  const driftingCount=driftReport.driftingAnchors.length;
  const reduced=still;
  const topDrift=driftReport.driftingAnchors[0];
  const anchorPos=topDrift?anchors.find(a=>a.tag===topDrift.tag):undefined;
  untrack(()=>{
   mind.engine?.setOrbitDriftDays(d);
   // #3 MLS-MPM emotional phase: viscoelastic tension under heavy orbit drift, liquid at calm rest.
   mind.engine?.setEmotionalPhase(d>=45&&driftingCount>0?'viscoelastic':'liquid');
   // #1 Relativistic Kerr Event Horizon: bends stars & Physarum around drifted outer-rim voids (0 when reduced motion).
   if(reduced){
    mind.engine?.setKerrState({mass:0,radiusUv:0});
   }else if(d>0&&driftingCount>0){
    const ux=anchorPos&&W>0?anchorPos.x/W:0.32;
    const uy=anchorPos&&H>0?anchorPos.y/H:0.46;
    mind.engine?.setKerrState(deriveKerrSingularity({
     unspokenCount:Math.max(5,driftingCount*2+3),
     conflictWeight:Math.min(1,d/90),
     anchorUv:[ux,uy],
    }));
   }else{
    const unspoken=all.filter(m=>m.tags.some(tg=>/constraint|boundary|fear|unspoken/i.test(tg))).length;
    if(unspoken>=4){
     mind.engine?.setKerrState(deriveKerrSingularity({unspokenCount:unspoken,conflictWeight:Math.min(0.6,unspoken/12)}));
    }else{
     mind.engine?.setKerrState({mass:0,radiusUv:0});
    }
   }
  });
 });
 $effect(()=>()=>{
  mind.engine?.setOrbitDriftDays(0);
  mind.engine?.setCounterfactualDim(null,null);
  mind.engine?.setCounterfactualDisabled([]);
  mind.engine?.setEmotionalPhase('liquid');
  mind.engine?.setKerrState({mass:0,radiusUv:0});
 });

 // #4 Counterfactual "What If?" Ripple Map + #5 Physarum Causal Mycelium starvation/rerouting.
 let counterfactualId=$state<string|null>(null);
 const ripple=$derived(counterfactualId?computeCounterfactualRipple(counterfactualId,all,changes):null);
 $effect(()=>{
  const r=ripple;
  untrack(()=>{
   mind.engine?.setCounterfactualDim(r?r.affectedIds:null,r?r.originId:null);
   mind.engine?.setCounterfactualDisabled(r?[r.originId,...r.affectedIds]:[]);
  });
 });
 function toggleCounterfactual(id:string){
  counterfactualId=counterfactualId===id?null:id;
 }

 const GUIDE=$derived(H/2+Math.min(W,H)*0.12);
 const anchors=$derived(layout(counts.length?counts:tally(all),12).map(a=>{
  let x=a.x*W/1000;let y=a.y*H/600;
  const dr=driftReport.byAnchor.get(a.tag);
  const coldness=dr?.coldness??0;
  const drifting=Boolean(dr?.drifting);
  if(driftDays>0&&dr){
   const vx=x-HEART.x,vy=y-HEART.y;
   const push=1+coldness*0.36;
   x=Math.min(W-54,Math.max(54,HEART.x+vx*push));
   y=Math.min(H-150,Math.max(96,HEART.y+vy*push));
  }
  if(x<Math.min(520,W*0.4)&&y<230)y=230;
  if(Math.abs(x-W/2)<210&&y>GUIDE-40&&y<GUIDE+70)y=GUIDE+104;
  // Clear of the ribbon along the top and of the update lines and Motion along the bottom.
  y=Math.min(Math.max(y,110),H-170);
  return {...a,x,y,aside:clearLeft>0&&x<clearLeft,coldness,drifting,daysSinceActive:dr?.daysSinceActive??0,retrievability:dr?.retrievability??1};
 }));
 // Where the zoom starts: the person you chose, so the journey visibly goes into them.
 let origin=$state({x:0,y:0});

 // ---------- a person's page ----------
 const focused=$derived(focus?all.filter(m=>m.tags.includes(focus!)):[]);
 // An imported memory's original moment arrives on the copy read for this page (validFrom).
 const time=(m:OwnerMemory)=>moment({createdAt:m.createdAt,validFrom:m.validFrom??fetched.get(m.id)?.validFrom});
 // Stations through time: evenly spaced on one quiet line, oldest on the left, undated at the end.
 const ROW=$derived(H*0.56);
 const stations=$derived.by(()=>{
  const dated_=focused.filter(m=>time(m)!==null).sort((a,b)=>time(a)!-time(b)!||a.id.localeCompare(b.id));
  const rest=focused.filter(m=>time(m)===null).sort((a,b)=>a.id.localeCompare(b.id));
  // A page holds the newest 24; the count above says how many there are in all.
  const order=[...dated_.slice(-24),...rest.slice(0,Math.max(0,24-Math.min(24,dated_.length)))];
  const n=order.length,left=W*0.12,right=W*0.88;
  return order.map((m,i)=>({id:m.id,t:time(m),x:n===1?W/2:left+(right-left)*i/(n-1),y:ROW}));
 });
 const at=$derived(new Map(stations.map(p=>[p.id,p])));
 // How many memories carry this tag in the whole store (the owner's count), not just the ones loaded.
 const total=$derived(counts.find(c=>c.tag===focus)?.count??focused.length);
 const gap=$derived(stations.length>1?(W*0.76)/(stations.length-1):W);
 const chr=$derived(chrono(stations.map(p=>p.t)));
 const kinds=$derived(new Set(focused.map(m=>memoryKind(m))));
 const evs=$derived(events(changes));
 const shown=$derived(focus?evs.filter(e=>e.entity===focus||e.changes.some(c=>at.has(c.memoryId))):evs);
 const current=$derived(replay?evs.find(e=>e.triggerId===replay)??null:null);
 const came=$derived(new Set(changes.filter(c=>c.direction==='raise').map(c=>c.memoryId)));
 const triggers=$derived(new Set(evs.map(e=>e.triggerId)));
 const chosen=$derived(picked?lookup(picked)??null:null);
 const chosenChange=$derived(picked?changes.find(c=>c.memoryId===picked&&c.direction!=='undo')??changes.find(c=>c.memoryId===picked)??null:null);
 const first=$derived(stations.find(p=>p.t!==null)?.t??null);

 // ---------- the replay ----------
 // The memory that caused it, on this page when it names this person, otherwise just past the newest end.
 const trig=$derived.by(():Xy|null=>{
  if(!current)return null;
  const on=at.get(current.triggerId);
  if(on)return {x:on.x,y:on.y};
  return {x:Math.min(W-48,W*0.88+Math.min(90,gap*0.6)),y:ROW};
 });
 const targets=$derived(current?current.changes.filter(c=>c.direction!=='undo'&&at.has(c.memoryId)):[]);
 const peak=$derived(Math.max(0,...targets.map(c=>Math.max(c.before??0,c.after??0))));
 const offPage=$derived(current?current.changes.filter(c=>c.direction!=='undo'&&!at.has(c.memoryId)).length:0);
 // The handle travels the time line between the memories this update reached and the one that caused it.
 const track=$derived.by(():Xy[]=>{
  if(!current||!trig)return [];
  const xs=targets.map(c=>at.get(c.memoryId)!.x);
  const start=xs.length?Math.min(...xs,trig.x):trig.x-140;
  const end=xs.length?Math.max(...xs,trig.x):trig.x;
  return [{x:start,y:ROW},{x:end,y:ROW}];
 });
 let t=$state(1);
 let reveal:number|undefined;
 function play(){
  cancelAnimationFrame(reveal??0);
  if(still){t=1;return;}
  t=0;
  const t0=performance.now();
  replaying=true;
  const step=(now:number)=>{
   const k=Math.min(1,(now-t0)/1700);t=k<0.5?4*k*k*k:1-(-2*k+2)**3/2;
   if(k<1){reveal=requestAnimationFrame(step);return;}
   replaying=false;
   // The gold arrives: each memory the receipts name answers with a burst of light, and nothing else does.
   for(const c of targets){const p=at.get(c.memoryId);if(p&&c.direction==='raise')burst({x:p.x,y:p.y,r:16},'gold','big');}
   if(current)mind.engine?.flare(current.raised);
  };
  reveal=requestAnimationFrame(step);
 }
 let replaying=$state(false);
 function set(v:number){cancelAnimationFrame(reveal??0);t=Math.min(1,Math.max(0,v));}
 // Time runs toward the memory that caused the update: left to right when it is the newest.
 const forward=$derived(!!trig&&track.length===2&&trig.x>=track[1].x-0.5);
 const line=$derived(forward?track:[...track].reverse());
 const handle=$derived(line.length?along(line,t):null);
 let dragging=$state(false);
 function local(e:PointerEvent):Xy{const r=root!.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
 function grab(e:PointerEvent){
  e.preventDefault();dragging=true;cancelAnimationFrame(reveal??0);
  const move=(ev:PointerEvent)=>set(nearest(line,local(ev)));
  const up=()=>{dragging=false;removeEventListener('pointermove',move);removeEventListener('pointerup',up);};
  addEventListener('pointermove',move);addEventListener('pointerup',up);
  move(e);
 }
 function scrubKeys(e:KeyboardEvent){
  const step=(e.shiftKey?0.25:0.1)*(forward?1:-1);
  if(e.key==='ArrowRight'||e.key==='ArrowUp'){e.preventDefault();set(t+step);}
  else if(e.key==='ArrowLeft'||e.key==='ArrowDown'){e.preventDefault();set(t-step);}
  else if(e.key==='Home'){e.preventDefault();set(0);}
  else if(e.key==='End'){e.preventDefault();set(1);}
 }
 // The gold part of the time line: from where time started to the handle.
 const elapsed=$derived(line.length&&handle?{x1:line[0].x,x2:handle.x}:null);

 function replayEvent(e:SalienceEvent){
  if(e.entity&&focus!==e.entity){focus=e.entity;origin={x:W/2,y:H/2};}
  replay=e.triggerId;receipts=false;picked=null;more=false;
  mind.engine?.flare([e.triggerId,...e.raised]);
 }
 // Every replay plays from before to after, however it was opened (here, the activity list, or an arrival).
 $effect(()=>{if(replay)untrack(play);});
 $effect(()=>()=>cancelAnimationFrame(reveal??0));
 function choose(tag:string,from?:Xy){
  origin=from??{x:W/2,y:H/2};
  focus=tag;picked=null;replay=null;more=false;
  mind.engine?.flare(all.filter(m=>m.tags.includes(tag)).map(m=>m.id));
 }
 function open(id:string){picked=picked===id?null:id;more=false;}
 function home(){if(focus){const a=anchors.find(x=>x.tag===focus);if(a)origin={x:a.x,y:a.y};}focus=null;picked=null;replay=null;more=false;counterfactualId=null;}

 // While an update or a memory is open, the memories it connects to stay bright and the rest step back.
 const lit=$derived.by(()=>{
  if(current)return new Set([current.triggerId,...current.changes.map(c=>c.memoryId)]);
  if(picked){const e=evs.find(x=>x.triggerId===picked||x.changes.some(c=>c.memoryId===picked));if(e)return new Set([e.triggerId,...e.changes.map(c=>c.memoryId)]);}
  return null;
 });

 // ---------- one block of words, above its orb ----------
 let receipts=$state(false);
 let more=$state(false);
 const TEXT_W=420;
 // A chosen memory speaks; otherwise the replay speaks above the memory that caused it.
 const speaker=$derived.by(():Xy|null=>{
  if(chosen)return at.get(chosen.id)??{x:W/2,y:ROW};
  if(current&&trig)return trig;
  return null;
 });
 const block=$derived(speaker?{left:within(speaker.x,TEXT_W,W),bottom:H-ROW+46}:null);
 // The words never climb past the header: long memories scroll inside the space above the time line.
 const textMax=$derived(Math.max(120,ROW-46-190-130));
 const pickedWhy=$derived(current&&picked?current.changes.find(c=>c.memoryId===picked)??null:null);
 // The Narrative Clearing: the measured box of the words on screen, so gold can never cross them.
 let wordsEl:HTMLElement|undefined=$state();
 let clear=$state<{x:number;y:number;w:number;h:number}|null>(null);
 $effect(()=>{
  const el=wordsEl;void W;void H;void receipts;void more;void picked;void replay;
  if(!el||!root){clear=null;return;}
  const measure=()=>{if(!el.isConnected||!root){clear=null;return;}const r=el.getBoundingClientRect(),o=root.getBoundingClientRect();clear={x:r.left-o.left-28,y:r.top-o.top-22,w:r.width+56,h:r.height+44};};
  const ro=new ResizeObserver(measure);ro.observe(el);requestAnimationFrame(measure);
  return()=>ro.disconnect();
 });
 // A soft light follows the cursor through the sky.
 let pointer=$state({x:-999,y:-999});
 let pending=false;
 function track_(e:PointerEvent){
  if(pending||!root)return;pending=true;
  const x=e.clientX,y=e.clientY;
  requestAnimationFrame(()=>{pending=false;const o=root!.getBoundingClientRect();pointer={x:x-o.left,y:y-o.top};});
 }
 const tone=$derived(focus?(kindOf(focus)==='place'?'mint':'lavender'):'violet');
 const showTitles=$derived(!chosen&&!current&&gap>=96);

 const arc=(a:Xy,b:Xy)=>{
  const mx=(a.x+b.x)/2,lift=Math.min(H*0.24,50+Math.abs(a.x-b.x)*0.3);
  // Below the time line: the words live above it, so gold never crosses them.
  return `M${a.x} ${a.y} Q${mx} ${a.y+lift*1.7} ${b.x} ${b.y}`;
 };
 const said=(m:OwnerMemory)=>memoryVoice(m,persona.user);
 const excerpt=(m:OwnerMemory|undefined,n=64)=>{if(!m)return '';const t=said(m);return t.length>n?t.slice(0,n-1)+'…':t;};
 const headline=(m:OwnerMemory|undefined)=>{if(!m)return '';const s=said(m).split(/(?<=[.!?])\s/)[0];return s.length>70?s.slice(0,69)+'…':s;};
 const who=(m:OwnerMemory)=>m.tags.includes('imported')?(m.source?.replace(/^Imported from /,'')??'an import'):m.tags.includes('companion')?'Talk':m.source||'another AI';
 const days=(n:number|null)=>n===null?'—':n>=100?n.toFixed(0):n.toFixed(2);
 function talkAbout(m:OwnerMemory){
  const ids=identities(m.tags).filter(tg=>kindOf(tg)==='person').map(nameOf);
  const q=ids.length?`Help me use this memory to do something thoughtful for ${ids[0]}: “${excerpt(m,160)}”`:`Help me use this memory: “${excerpt(m,160)}”`;
  emit('compose',q);
  emit('goto',{tab:'talk'});
 }
 function keys(ev:KeyboardEvent){
  // Escape closes an open Settings, Pro or Bring room first; the universe waits for the next one.
  if(ev.key!=='Escape'||ev.defaultPrevented||document.querySelector('.bringroom')||(ev.target as HTMLElement)?.closest?.('textarea,input'))return;
  if(counterfactualId)counterfactualId=null;else if(more)more=false;else if(picked)picked=null;else if(replay)replay=null;else if(focus)home();
 }

 // The journey: the overview zooms into the person you chose while their page grows out of that spot.
 const into=(_:Element)=>({duration:still?0:520,css:(k:number)=>`opacity:${k};transform:scale(${1+(1-k)*1.6})`});
 const arrive=(_:Element)=>({delay:still?0:180,duration:still?0:620,css:(k:number)=>`opacity:${k};transform:scale(${0.55+0.45*(1-(1-k)**3)})`});
</script>

<svelte:window onkeydown={keys}/>

<section class="world {tone}" class:still class:paused class:dragging class:replaying bind:this={root} bind:clientWidth={W} bind:clientHeight={H} onpointermove={track_}
 aria-label={focus?`${nameOf(focus)}’s memories through time`:'Your universe: people and places in your memory'}>
 <!-- A living sky: slow aurora that takes on the colour of who you are with, and turns gold while a replay travels. -->
 <div class="aurora" aria-hidden="true"><i class="a1"></i><i class="a2"></i><i class="a3"></i></div>
 <div class="cursorlight" aria-hidden="true" style:transform={`translate(${pointer.x}px, ${pointer.y}px)`}></div>
 {#if !focus}
  <div class="layer" style:transform-origin={`${origin.x}px ${origin.y}px`} out:into>
   <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
    {#each anchors as a (a.tag)}<line class="tether" class:aside={a.aside} x1={HEART.x} y1={HEART.y} x2={a.x} y2={a.y}/>{/each}
   </svg>
   {#each anchors as a,i (a.tag)}
    {@const glyph=identityGlyph(a.tag)}
    <button class="anchor {a.kind}" class:aside={a.aside} class:drifting={a.drifting&&driftDays>0} tabindex={a.aside?-1:0} aria-hidden={a.aside} style:left={`${a.x}px`} style:top={`${a.y}px`} style:--d={`${(i%6)*0.7}s`}
     style:--identity-accent={a.drifting&&driftDays>0?'#926bff':glyph.accent} style:--identity-soft={a.drifting&&driftDays>0?'rgba(146,107,255,0.45)':glyph.soft} style:--identity-duration={`${glyph.duration}s`} style:--identity-delay={`${glyph.delay}s`}
     onclick={()=>choose(a.tag,{x:a.x,y:a.y})} aria-label={`${a.name}, ${a.count} ${a.count===1?'memory':'memories'}`}>
     <span class="mark" aria-hidden="true"><IdentityGlyph tag={a.tag} size={26}/></span><span class="name">{a.name}</span><span class="n">{driftDays>0?`${Math.round(a.retrievability*100)}% · ${a.daysSinceActive}d`:a.count}</span>
    </button>
   {/each}
   {#if !anchors.length}<p class="guide" style:top={`${HEART.y+Math.min(W,H)*0.12}px`}>When you mention people and places, they gather here around your heart.</p>{/if}
   {#if anchors.length}
    <p class="guide okey" style:top={`${HEART.y+Math.min(W,H)*0.12+28}px`} aria-hidden="true">
     {#if anchors.some(a=>a.kind==='person')}<span class="k person"><i></i>people</span>{/if}{#if anchors.some(a=>a.kind==='place')}<span class="k place"><i></i>places</span>{/if}{#if anchors.some(a=>a.kind==='thing')}<span class="k thing"><i></i>things</span>{/if}{#if anchors.some(a=>a.kind==='topic')}<span class="k topic"><i></i>topics</span>{/if}
    </p>
   {/if}
   {#if rail&&shown.length}
    <ol class="rail" aria-label="Recent updates">
     {#each shown.slice(0,3) as e (e.triggerId)}
      <li><button onclick={()=>replayEvent(e)}><span class="g" aria-hidden="true">✦</span>{sentence(e)}<span class="d">{e.at?new Date(e.at).toLocaleDateString(undefined,{month:'short',day:'numeric'}):''}</span></button></li>
     {/each}
    </ol>
   {/if}
  </div>
 {:else}
  <div class="layer" style:transform-origin={`${origin.x}px ${origin.y}px`} in:arrive>
   <header class="who">
    <button class="back" onclick={home} aria-label="Return to your universe">← Your universe</button>
    <h2 class={kindOf(focus)}>{nameOf(focus)}</h2>
    <p class="sub">{total.toLocaleString()} {total===1?'memory':'memories'}{total>stations.length?` · showing the newest ${stations.length}`:''}{loading?' · loading':''}{chr.caption?` · ${chr.caption}`:first?` · since ${month(first)}`:''}{shown.length?` · ${shown.length} ${shown.length===1?'time something came back':'times something came back'}`:''}</p>
    {#if kinds.size>1}<p class="key" aria-hidden="true">{#if kinds.has('event')}<span class="k event"><i></i>moments</span>{/if}{#if kinds.has('preference')}<span class="k preference"><i></i>preferences</span>{/if}{#if kinds.has('fact')}<span class="k fact"><i></i>facts</span>{/if}{#if came.size}<span class="k gold"><i></i>came back</span>{/if}</p>{/if}
   </header>

   <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
    <defs>
     <radialGradient id="u-gold"><stop offset="0" stop-color="#fff3d6" stop-opacity=".95"/><stop offset=".4" stop-color="#ffd58a" stop-opacity=".5"/><stop offset="1" stop-color="#ffb04a" stop-opacity="0"/></radialGradient>
     <filter id="u-feather" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="16"/></filter>
     <mask id="u-clear" maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
      <rect x="0" y="0" width={W} height={H} fill="white"/>
      {#if clear}<rect x={clear.x} y={clear.y} width={clear.w} height={clear.h} rx="36" fill="black" filter="url(#u-feather)"/>{/if}
     </mask>
     <linearGradient id="u-line" x1="0" x2="1"><stop offset="0" stop-color="#b9a3ff" stop-opacity="0"/><stop offset=".12" stop-color="#b9a3ff" stop-opacity=".22"/><stop offset=".88" stop-color="#b9a3ff" stop-opacity=".22"/><stop offset="1" stop-color="#b9a3ff" stop-opacity="0"/></linearGradient>
    </defs>
    <!-- Time, one quiet line: the stations sit on it; nothing else is joined unless a receipt joins it. -->
    {#if stations.length>1}<line class="timeline" x1={W*0.06} y1={ROW} x2={W*0.94} y2={ROW} stroke="url(#u-line)"/>{/if}
    {#if current&&trig}
     <g mask="url(#u-clear)">
     {#if elapsed}<line class="track" x1={elapsed.x1} y1={ROW} x2={elapsed.x2} y2={ROW}/>{/if}
     <!-- svelte-ignore a11y_no_static_element_interactions -->
     <line class="trackhit" x1={line[0].x} y1={ROW} x2={line[1].x} y2={ROW} onpointerdown={grab}/>
     {#each targets as c (c.memoryId)}
      {@const p=at.get(c.memoryId)!}
      {@const g=glow(c.before,c.after,t,peak)}
      <path class="arc" class:lower={c.direction==='lower'} d={arc(trig,p)} pathLength="1" style:stroke-dashoffset={1-t}/>
      <circle class="halo" class:lower={c.direction==='lower'} cx={p.x} cy={p.y} r={g.r} opacity={g.o} fill="url(#u-gold)"/>
     {/each}
     <circle class="spark" cx={trig.x} cy={trig.y} r={10+12*t} opacity={0.35+0.65*t} fill="url(#u-gold)"/>
     </g>
    {/if}
    {#if ripple}
     {#each ripple.edges as edge (edge.from+':'+edge.to+':'+edge.kind)}
      {@const pf=at.get(edge.from)}
      {@const pt=at.get(edge.to)}
      {#if pf&&pt}
       <path class="cf-arc" d={arc(pf,pt)}/>
      {/if}
     {/each}
    {/if}
   </svg>

   {#each stations as p,i (p.id)}
    {@const m=lookup(p.id)}
    {@const isTarget=targets.some(c=>c.memoryId===p.id)}
    <button class="station {m?memoryKind(m):'neutral'}" class:gold={came.has(p.id)} class:trigger={triggers.has(p.id)} class:on={picked===p.id}
     class:dim={(!!lit&&!lit.has(p.id))||(!!ripple&&ripple.affectedIds.has(p.id))} class:cf-origin={ripple?.originId===p.id} class:horb={!!born&&isTarget}
     style:left={`${p.x}px`} style:top={`${p.y}px`}
     style:--orb-delay={`${-(i%8)*.85}s`} style:--orb-duration={`${6.5+(i%5)*.7}s`}
     onclick={()=>open(p.id)} aria-pressed={picked===p.id}
     aria-label={`${excerpt(m,80)}. ${chr.label(p.t,i)}${came.has(p.id)?'. Came back':''}${triggers.has(p.id)?'. Brought memories back':''}`}>
     {#if showTitles}<span class="title" style:width={`${Math.min(200,gap-14)}px`}>{headline(m)}</span>{/if}
     <span class="dot" aria-hidden="true"></span>
     {#if gap>=72||i%Math.ceil(72/gap)===0||picked===p.id}<span class="when">{chr.label(p.t,i)}</span>{/if}
    </button>
   {/each}
   {#if current&&trig&&!at.has(current.triggerId)}
    <span class="newmark" style:left={`${trig.x}px`} style:top={`${ROW}px`} aria-hidden="true"></span>
   {/if}
   {#if !stations.length}<p class="guide" style:top={`${H*0.45}px`}>No memories about {nameOf(focus)} are loaded yet.</p>{/if}

   {#if handle}
    <button class="handle" style:left={`${handle.x}px`} style:top={`${handle.y}px`} onpointerdown={grab} onkeydown={scrubKeys}
     role="slider" aria-label="Before this update to after this update" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(t*100)}
     aria-valuetext={t<0.02?'Before this update':t>0.98?'After this update':`${Math.round(t*100)} percent of the way to after`}></button>
   {/if}

   {#if block&&chosen}
    <!-- The memory you opened, above its orb: still while you read it. -->
    <article class="words" bind:this={wordsEl} style:left={`${block.left}px`} style:bottom={`${block.bottom}px`} style:width={`${TEXT_W}px`} style:--textmax={`${textMax}px`} aria-labelledby="read-text">
     <p class="eyebrow">{came.has(chosen.id)?'✦ Came back · ':''}{who(chosen)} · {month(moment(chosen))}</p>
     <p class="text" id="read-text">{said(chosen)}</p>
     {#if pickedWhy&&current}
      <p class="why">Brought back by “{excerpt(lookup(current.triggerId),90)}” · {__WEB__?pickedWhy.reason:`both name ${nameOf(pickedWhy.entity)}`} · {days(pickedWhy.before)} → {days(pickedWhy.after)} {__WEB__?'importance':'days of stability'}</p>
     {/if}
     {#if ripple&&ripple.originId===chosen.id}
      <p class="cf-note">✦ Counterfactual active: removing this moment dims <b>{ripple.downstreamCount}</b> downstream {ripple.downstreamCount===1?'memory':'memories'} across the 3D sky{ripple.affectedEntities.length?` (${ripple.affectedEntities.join(', ')})`:''}.</p>
     {/if}
     <div class="tools" role="group" aria-label="This memory">
      <button class="talk" onclick={()=>talkAbout(chosen)}>Talk about this</button>
      <button class:on={counterfactualId===chosen.id} onclick={()=>toggleCounterfactual(chosen.id)}>{counterfactualId===chosen.id?'Restore timeline':'What if this never happened?'}</button>
      <button onclick={()=>emit('beliefTree',focus)} aria-label="Open 3D Belief Evolution Tree">Belief tree</button>
      <button onclick={()=>emit('proofOfCare',chosen)} aria-label="Create cryptographic Proof-of-Care card">Proof-of-care</button>
      {#each evs.filter(e=>(e.raised.includes(chosen.id)||e.lowered.includes(chosen.id))&&e.triggerId!==replay).slice(0,1) as e (e.triggerId)}
       <button onclick={()=>replayEvent(e)}>Why this resurfaced</button>
      {/each}
      {#each evs.filter(e=>e.triggerId===chosen.id&&e.triggerId!==replay).slice(0,1) as e (e.triggerId)}
       <button onclick={()=>replayEvent(e)}>What it brought back</button>
      {/each}
      {#if current}<button class:on={t<0.02} onclick={()=>set(0)}>Before</button><button class:on={t>0.98} onclick={()=>set(1)}>After</button><button onclick={play}>Replay</button><button onclick={()=>picked=null}>Back to the replay</button>{/if}
      {#if controls}<button aria-expanded={more} onclick={()=>more=!more}>More</button>{/if}
     </div>
     {#if more&&controls}<div class="more">{@render controls(chosen,chosenChange)}</div>{/if}
    </article>
   {:else if block&&current}
    <!-- What the update did, above the memory that caused it. -->
    <div class="words" bind:this={wordsEl} style:left={`${block.left}px`} style:bottom={`${block.bottom}px`} style:width={`${TEXT_W}px`} style:--textmax={`${textMax}px`} aria-live="polite">
     <p class="eyebrow">{born===current.triggerId?'✦ Just came back':'✦ Replay'}{current.at?` · ${new Date(current.at).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}`:''}</p>
     <p class="headline">{learned(current)}</p>
     {#if lookup(current.triggerId)}<p class="trigger-text">“{said(lookup(current.triggerId)!)}”</p>{/if}
     {#if offPage}<p class="fine">{offPage} more {offPage===1?'memory':'memories'} from this update {offPage===1?'is':'are'} about someone else.</p>{/if}
     <div class="tools" role="group" aria-label="Replay">
      <button class:on={t<0.02} onclick={()=>set(0)}>Before</button>
      <button class:on={t>0.98} onclick={()=>set(1)}>After</button>
      <button onclick={play}>Replay</button>
      <button aria-expanded={receipts} onclick={()=>receipts=!receipts}>Receipts</button>
      <button onclick={()=>replay=null}>Close</button>
     </div>
     {#if receipts}
      <ul class="receipts">
       {#each current.changes as c (c.receiptId??c.memoryId)}
        <li><span class="dir {c.direction}">{c.direction==='raise'?'raised':c.direction==='lower'?'lowered':'undone'}</span>{excerpt(lookup(c.memoryId),48)||c.memoryId} · {days(c.before)} → {days(c.after)} {__WEB__?'importance':'days'} · {c.entity||'—'} · {c.receiptId??'no receipt'}</li>
       {/each}
       <li class="fine">Replay redraws what was recorded. Watching it changes nothing. A shared name shows why an earlier moment matters again, not that one caused the other.</li>
      </ul>
     {/if}
    </div>
   {/if}

   {#if !current&&!chosen&&shown.length}
    <ol class="rail" aria-label={`When something came back for ${nameOf(focus)}`}>
     {#each shown.slice(0,3) as e (e.triggerId)}
      <li><button onclick={()=>replayEvent(e)}><span class="g" aria-hidden="true">✦</span>{learned(e)}<span class="d">Replay</span></button></li>
     {/each}
    </ol>
   {/if}
  </div>
 {/if}

 {#if !focus}
  <div class="seismograph" role="group" aria-label="Orbit Drift Seismograph and Causal Studio">
   {#if driftDays>0&&driftReport.driftingAnchors.length}
    <p class="drift-whisper">
     ✦ Orbit drift (+{driftDays}d):
     {#each driftReport.driftingAnchors.slice(0,3) as da,idx (da.tag)}
      {#if idx>0} · {/if}<button type="button" onclick={()=>choose(da.tag)}>{da.name} ({Math.round(da.retrievability*100)}%)</button>
     {/each}
    </p>
   {/if}
   <div class="drift-row">
    <span class="drift-lbl">Orbit drift</span>
    <input type="range" min="0" max="180" step="5" bind:value={driftDays} aria-label="Scrub FSRS-6 orbit drift forward in days"/>
    <button type="button" class:on={driftDays===0} onclick={()=>driftDays=0}>Today</button>
    <button type="button" class:on={driftDays===45} onclick={()=>driftDays=45}>+45d</button>
    <button type="button" class:on={driftDays===90} onclick={()=>driftDays=90}>+90d</button>
    <span class="sep" aria-hidden="true">·</span>
    <button type="button" onclick={()=>emit('beliefTree',null)}>✦ Belief tree</button>
    <button type="button" onclick={()=>emit('capsules',true)}>✦ Time capsules</button>
   </div>
  </div>
 {/if}

 <div class="motion" role="group" aria-label="Motion">
  <button onclick={()=>saveMotion(motionPrefs.choice==='full'?'reduced':'full')} aria-pressed={motionPrefs.reduced}>Motion {motionPrefs.choice}</button>
  <button onclick={()=>paused=!paused} aria-pressed={paused}>{paused?'Resume':'Pause'} breathing</button>
 </div>
</section>

<style>
 /* The whole window is the place. No frame, no cards: the sky behind shows through everywhere. */
 .world{position:fixed;inset:0;z-index:2;overflow:hidden;color:#ece8fa;font:15px/1.55 ui-sans-serif,system-ui,-apple-system,sans-serif}
 .world.dragging{cursor:grabbing;user-select:none}
 .layer{position:absolute;inset:0;z-index:2;will-change:transform,opacity}
 svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
 .tether{stroke:#b9a3ff;stroke-opacity:.07;stroke-width:1;transition:stroke-opacity .4s}
 .tether.aside{stroke-opacity:0}
 /* An island under a list steps out of the way while the list is open: words never sit on lights. */
 .anchor{transition:opacity .4s,filter .4s}
 .anchor.aside{opacity:0;pointer-events:none;filter:blur(4px)}

 /* The overview: people and places around the heart. */
 .anchor{position:absolute;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:3px;background:none;border:0;color:#efe9ff;cursor:pointer;padding:10px 14px;border-radius:24px;font:600 14px ui-sans-serif,system-ui}
 .anchor:hover .mark,.anchor:focus-visible .mark{scale:1.13;box-shadow:0 0 0 1px color-mix(in srgb,var(--identity-accent) 55%,transparent),0 0 28px var(--identity-soft),0 0 54px var(--identity-soft)}
 .anchor:focus-visible{outline:none}
 .anchor:focus-visible .name{text-decoration:underline;text-underline-offset:4px}
 .anchor .mark{position:relative;isolation:isolate;display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:radial-gradient(circle at 35% 26%,color-mix(in srgb,var(--identity-accent) 22%,#fff) 0%,color-mix(in srgb,var(--identity-accent) 13%,#18102d) 32%,#100b22 76%);box-shadow:0 0 0 1px color-mix(in srgb,var(--identity-accent) 35%,transparent),0 0 22px var(--identity-soft),0 0 44px color-mix(in srgb,var(--identity-soft) 65%,transparent);transition:scale .25s,box-shadow .25s;animation:identity-float var(--identity-duration,10s) ease-in-out var(--identity-delay,0s) infinite;will-change:transform}
 .anchor .mark::before{content:'';position:absolute;inset:-15px;z-index:-2;border-radius:50%;pointer-events:none;background:radial-gradient(closest-side,var(--identity-soft),transparent);opacity:.65;animation:identity-aura 6.5s ease-in-out var(--identity-delay,0s) infinite;will-change:transform,opacity}
 .anchor .mark::after{content:'';position:absolute;inset:4px;border:1px solid color-mix(in srgb,var(--identity-accent) 22%,transparent);border-radius:50%;pointer-events:none;opacity:.65;z-index:-1}
 .anchor .name{max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;letter-spacing:.01em;text-shadow:0 0 14px #000,0 0 4px #000}
 .anchor .n{font:500 11px ui-monospace,Menlo,monospace;color:#a9a3c8;text-shadow:0 0 8px #000}
 @keyframes identity-float{0%,100%{transform:translate3d(-1px,1px,0) rotate(-1deg)}50%{transform:translate3d(1px,-4px,0) rotate(2deg)}}
 @keyframes identity-aura{0%,100%{opacity:.4;transform:scale(.94)}50%{opacity:.85;transform:scale(1.13)}}
 .paused .anchor .mark,.paused .anchor .mark::before,.paused .station .dot,.paused .who h2::before{animation-play-state:paused}
 .still .anchor .mark,.still .anchor .mark::before,.still .station .dot{animation:none;transform:none;translate:none}
 .guide{position:absolute;left:50%;transform:translateX(-50%);margin:0;color:#cfc8ea;font-size:14px;text-align:center;text-shadow:0 0 14px #000;pointer-events:none;white-space:nowrap}

 /* A person's page. */
 .who{position:absolute;left:56px;top:40px;display:grid;gap:6px;max-width:min(640px,60vw)}
 .back{all:unset;cursor:pointer;justify-self:start;font:600 12.5px ui-sans-serif,system-ui;color:#a9a3c8;letter-spacing:.02em}
 .back:hover,.back:focus-visible{color:#fff}
 .who h2{margin:6px 0 0;font:650 clamp(44px,6vw,76px)/1 ui-sans-serif,system-ui;letter-spacing:-.04em;color:#fff;text-shadow:0 0 50px #8a5cff99}
 .who h2.place{text-shadow:0 0 50px #6ff3d677}
 .sub{margin:0;color:#bdb5dc;font-size:14.5px}
 .timeline{stroke-width:1.2}
 .track{stroke:#ffd58a;stroke-width:3;stroke-linecap:round;filter:drop-shadow(0 0 6px #ffb04a)}
 .trackhit{stroke:transparent;stroke-width:30;pointer-events:stroke;cursor:ew-resize}
 .arc{fill:none;stroke:#ffd58a;stroke-width:1.6;stroke-dasharray:1 1;filter:drop-shadow(0 0 5px #ffb04a)}
 .arc.lower{stroke:#9fb4ff;filter:drop-shadow(0 0 5px #6f8cff)}
 .halo,.spark{mix-blend-mode:screen}
 .halo.lower{filter:hue-rotate(190deg) saturate(.6)}
 .station{position:absolute;transform:translate(-50%,-50%);width:44px;height:44px;border:0;background:none;cursor:pointer;padding:0;display:grid;place-items:center;transition:opacity .4s}
 .station .dot{width:14px;height:14px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#e9e2ff 45%,#9d8ad8);box-shadow:0 0 14px #d9c6ffaa,0 0 34px #8a5cff55;transition:transform .25s,box-shadow .25s;animation:memory-light var(--orb-duration,8s) ease-in-out var(--orb-delay,0s) infinite;will-change:translate,opacity}
 @keyframes memory-light{0%,100%{translate:0 1px;opacity:.84}50%{translate:0 -2px;opacity:1}}
 .station.gold .dot{background:radial-gradient(circle at 35% 30%,#fff,#ffe2a8 45%,#c98a2a);box-shadow:0 0 16px #ffd58a,0 0 38px #ffb04a55}
 .station.trigger .dot{box-shadow:0 0 0 2px #ffd58a99,0 0 18px #ffd58a}
 .station:hover .dot{transform:scale(1.45);box-shadow:0 0 22px #e2d6ff,0 0 46px #8a5cff99}
 .station.on .dot{transform:scale(1.8);box-shadow:0 0 24px #fff3d6,0 0 56px #ffd58a99}
 .station.dim{opacity:.3}
 .station:focus-visible{outline:none}
 .station:focus-visible .dot{box-shadow:0 0 0 3px #d9c6ff,0 0 18px #b48cff}
 .station .when{position:absolute;top:40px;white-space:nowrap;font:500 11.5px ui-monospace,Menlo,monospace;color:#cfc8ea;text-shadow:0 0 8px #000,0 0 3px #000;pointer-events:none}
 .station .title{position:absolute;bottom:46px;text-align:center;font-size:12.5px;line-height:1.38;color:#ddd5f5;text-shadow:0 0 12px #000,0 0 3px #000;pointer-events:none;display:-webkit-box;-webkit-line-clamp:3;line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
 .newmark{position:absolute;transform:translate(-50%,-50%);width:12px;height:12px;border-radius:50%;background:#ffe2a8;box-shadow:0 0 18px #ffb04a}
 .handle{position:absolute;transform:translate(-50%,-50%);width:22px;height:22px;border-radius:50%;border:1.5px solid #ffe2a8;background:radial-gradient(circle,#fff3d6 0,#ffd58a 35%,#ffb04a00 72%);box-shadow:0 0 18px #ffb04a,0 0 40px #ffb04a66;cursor:grab;padding:0;z-index:3}
 .handle:active{cursor:grabbing}
 .handle:focus-visible{outline:none;box-shadow:0 0 0 3px #fff3d6aa,0 0 26px #ffb04a}

 /* One block of words at a time, above its orb, on soft shade with no edge. */
 .words{position:absolute;z-index:4;display:grid;gap:8px;isolation:isolate}
 .words::before{content:'';position:absolute;inset:-46px -64px;z-index:-1;pointer-events:none;background:radial-gradient(closest-side,#05040bd9 0%,#05040bb0 48%,#05040b00 100%)}
 .eyebrow{margin:0;font:600 11px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;color:#ffd58a}
 .headline{margin:0;font:600 21px/1.32 ui-sans-serif,system-ui;letter-spacing:-.01em;color:#fff;text-wrap:balance}
 .trigger-text{margin:0;color:#e9e1ff;font-size:15px;line-height:1.55;font-style:italic;user-select:text}
 .words .text{margin:0;color:#f4f0ff;font-size:17px;line-height:1.55;user-select:text;text-wrap:pretty}
 .why{margin:0;font-size:13px;color:#ffe2a8;line-height:1.5}
 .fine{margin:0;font-size:12.5px;color:#a9a3c8}
 .tools,.minitools{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:2px}
 .minitools{position:absolute;z-index:4;width:240px;justify-content:center}
 .tools button,.minitools button{all:unset;cursor:pointer;font:600 13px ui-sans-serif,system-ui;color:#cfc3f0;padding:3px 0;border-bottom:1px solid transparent;transition:color .2s,border-color .2s}
 .tools button:hover,.tools button:focus-visible,.minitools button:hover,.minitools button:focus-visible{color:#fff;border-color:#b9a3ff}
 .tools button.on,.minitools button.on{color:#ffe2a8;border-color:#ffd58a}
 .tools .talk{color:#fff;border-color:#b48cff}
 .receipts{list-style:none;margin:2px 0 0;padding:0;display:grid;gap:4px;font:11.5px/1.5 ui-monospace,Menlo,monospace;color:#cfc8ea}
 .dir{font-weight:700;margin-right:6px}.dir.raise{color:#ffd58a}.dir.lower{color:#9fb4ff}.dir.undo{color:#a9a3c8;text-decoration:line-through}
 .more{margin-top:4px}

 /* Updates waiting to be replayed, as quiet lines low in the sky. */
 .rail{position:absolute;left:56px;bottom:34px;z-index:3;list-style:none;margin:0;padding:0;display:grid;gap:2px;max-width:min(560px,44vw)}
 .rail button{all:unset;box-sizing:border-box;display:flex;gap:10px;align-items:baseline;padding:5px 0;cursor:pointer;color:#d9d0f5;font-size:14px;text-shadow:0 0 12px #000}
 .rail button:hover,.rail button:focus-visible{color:#fff}
 .rail .g{color:#ffd58a}
 .rail .d{font:11px ui-monospace,Menlo,monospace;color:#8e8aa8;white-space:nowrap}
 .motion{position:absolute;right:28px;bottom:24px;z-index:3;display:flex;gap:16px}
 .motion button{all:unset;cursor:pointer;font:500 11.5px ui-sans-serif,system-ui;color:#8e8aa8}
 .motion button:hover,.motion button:focus-visible{color:#e6dbff}
 @media (max-width:900px){.anchor .n{display:none}.who{left:20px;top:70px}.rail{left:20px;max-width:calc(100vw - 40px)}}

 /* ---------- The living sky ---------- */
 .world{--tint:#8a5cff;--tint2:#c69aff}
 .world.lavender{--tint:#9d6bff;--tint2:#c69aff}
 .world.mint{--tint:#2fbf9f;--tint2:#65eacd}
 .world.replaying{--tint:#ffb04a;--tint2:#ffd58a}
 .aurora{position:absolute;inset:-10%;pointer-events:none;z-index:0;filter:blur(60px) saturate(1.15);opacity:.55;mix-blend-mode:screen;transition:opacity .8s}
 .aurora i{position:absolute;border-radius:50%;opacity:.5;transition:background 1.4s ease}
 .aurora .a1{left:-5%;top:-20%;width:70%;height:60%;background:radial-gradient(closest-side,var(--tint),transparent);animation:drift1 38s ease-in-out infinite alternate}
 .aurora .a2{right:-10%;top:-10%;width:60%;height:55%;background:radial-gradient(closest-side,var(--tint2),transparent);opacity:.32;animation:drift2 46s ease-in-out infinite alternate}
 .aurora .a3{left:25%;top:5%;width:55%;height:35%;background:radial-gradient(closest-side,#4b3bbf,transparent);opacity:.45;animation:drift3 54s ease-in-out infinite alternate}
 .world.replaying .aurora{opacity:.75}
 @keyframes drift1{to{transform:translate(12%,8%) scale(1.15) rotate(8deg)}}
 @keyframes drift2{to{transform:translate(-14%,10%) scale(1.2) rotate(-6deg)}}
 @keyframes drift3{to{transform:translate(8%,-6%) scale(.9) rotate(12deg)}}
 .paused .aurora i{animation-play-state:paused}
 .still .aurora i{animation:none}
 .cursorlight{position:absolute;left:0;top:0;width:520px;height:520px;margin:-260px 0 0 -260px;border-radius:50%;pointer-events:none;z-index:1;background:radial-gradient(closest-side,color-mix(in srgb,var(--tint2) 22%,transparent),transparent);mix-blend-mode:screen;will-change:transform}
 .who h2{position:relative}
 .who h2::before{content:'';position:absolute;left:-40px;top:-30px;width:calc(100% + 120px);height:calc(100% + 60px);z-index:-1;border-radius:50%;background:radial-gradient(closest-side,color-mix(in srgb,var(--tint2) 30%,transparent),transparent);animation:halo 5s ease-in-out infinite}
 @keyframes halo{50%{opacity:.6;transform:scale(1.06)}}
 .still .who h2::before{animation:none}

 /* ---------- What a memory is: colour and shape. Gold is only what happened to it. ---------- */
 .station.event .dot{background:radial-gradient(circle at 35% 30%,#fff,#85bfff 45%,#2f6fc0);box-shadow:0 0 14px #85bfffaa,0 0 34px #85bfff44}
 .station.preference .dot{border-radius:0;clip-path:polygon(50% 0,63% 37%,100% 50%,63% 63%,50% 100%,37% 63%,0 50%,37% 37%);width:20px;height:20px;background:radial-gradient(circle,#fff,#f6a4d2 45%,#c2508f);box-shadow:none;filter:drop-shadow(0 0 8px #f6a4d2)}
 .station.fact .dot{background:transparent;border:2.5px solid #d5d9ee;box-shadow:0 0 12px #d5d9ee88;width:12px;height:12px}
 .station.neutral .dot{background:#9a97b0;box-shadow:0 0 8px #9a97b066;width:10px;height:10px}
 /* Came back: a gold ring around whatever it is, never a gold body. */
 .station.gold::after{content:'';position:absolute;width:30px;height:30px;border-radius:50%;border:1.5px solid #ffd58acc;box-shadow:0 0 16px #ffb04a88,inset 0 0 10px #ffd58a44;pointer-events:none}
 .station.preference.gold::after{width:34px;height:34px}
 .key{margin:4px 0 0;display:flex;flex-wrap:wrap;gap:4px 16px;font-size:12px;color:#a9a3c8}
 .k{display:inline-flex;align-items:center;gap:6px}
 .k i{display:inline-block;width:9px;height:9px;border-radius:50%}
 .k.event i{background:#85bfff;box-shadow:0 0 8px #85bfff}
 .k.preference i{border-radius:0;clip-path:polygon(50% 0,63% 37%,100% 50%,63% 63%,50% 100%,37% 63%,0 50%,37% 37%);width:12px;height:12px;background:#f6a4d2}
 .k.fact i{border:2px solid #d5d9ee;width:7px;height:7px}
 .k.gold i{border:1.5px solid #ffd58a;width:9px;height:9px;box-shadow:0 0 8px #ffb04a}
 .okey{display:flex;gap:18px;font-size:12px;color:#a9a3c8}
 .k.person i{background:#c69aff;box-shadow:0 0 8px #c69aff}
 .k.place i{border-radius:2px;rotate:45deg;width:8px;height:8px;background:#65eacd;box-shadow:0 0 8px #65eacd}
 .k.thing i{border-radius:2px;background:#d5d9ee;box-shadow:0 0 8px #d5d9ee}

 .anchor.topic .name{font-weight:600}
 .k.topic i{background:#9fd0ff;box-shadow:0 0 8px #85bfff}
 .words .text,.trigger-text{max-height:var(--textmax,320px);overflow-y:auto;scrollbar-width:thin;-webkit-mask-image:linear-gradient(180deg,#000 calc(100% - 28px),transparent);mask-image:linear-gradient(180deg,#000 calc(100% - 28px),transparent);padding-bottom:14px}
 .anchor.drifting .name{color:#bfa8ff}
 .anchor.drifting .mark{filter:saturate(.85) hue-rotate(-14deg)}
 .cf-arc{fill:none;stroke:#ff799d;stroke-width:1.4;stroke-dasharray:5 5;opacity:.75;filter:drop-shadow(0 0 6px #ff5b8b)}
 .station.cf-origin .dot{box-shadow:0 0 0 2px #ff85a8,0 0 22px #ff5b8b}
 .cf-note{margin:0;font-size:13px;color:#ffb4c8;line-height:1.45}
 .cf-note b{color:#fff}
 .seismograph{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);z-index:4;display:grid;justify-items:center;gap:6px;max-width:calc(100vw - 32px)}
 .drift-whisper{margin:0;font:500 12px/1.4 ui-sans-serif,system-ui;color:#c7b4ff;text-shadow:0 0 12px #000}
 .drift-whisper button{all:unset;cursor:pointer;color:#efe5ff;border-bottom:1px solid rgba(199,180,255,.4)}
 .drift-whisper button:hover{color:#fff;border-color:#ffd58a}
 .drift-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 12px;font:500 11.5px ui-monospace,SFMono-Regular,Menlo,monospace;color:#a9a1c8;text-shadow:0 1px 10px #000}
 .drift-lbl{letter-spacing:.1em;text-transform:uppercase;color:#c8beeb}
 .drift-row input[type="range"]{width:128px;accent-color:#b48cff;cursor:pointer}
 .drift-row button{all:unset;cursor:pointer;color:#b8afd8;padding-bottom:1px;border-bottom:1px solid transparent;transition:color .2s,border-color .2s}
 .drift-row button:hover{color:#fff}
 .drift-row button.on{color:#ffe2a8;border-color:#ffd58a}
 .drift-row .sep{opacity:.4}
 @media (max-width:900px){.seismograph{bottom:52px}}
 @media(prefers-reduced-motion:reduce){.anchor .mark,.anchor .mark::before,.station .dot{animation:none;transform:none;translate:none;transition:none}}
</style>
