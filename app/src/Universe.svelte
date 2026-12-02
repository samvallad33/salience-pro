<script lang="ts">
 // Your Universe — A Separate Celestial Dimension.
 // When entering Universe, MindEngine dissolves the Heart into deep-space stardust (heartPresence -> 0),
 // transforming the screen into an interactive astronomical Constellation Atlas (drag to pan, scroll to zoom,
 // hover to illuminate multi-star constellations and cross-constellation causal bridges).
 // Clicking any constellation opens a spacious, viewport-safe Constellation Deep-View where every word,
 // memory star, Counterfactual Ripple arc, Belief Tree, and Proof-of-Care control is 100% visible with
 // zero left/right clipping on any screen size. Switching back to Talk or Connections seamlessly coalesces
 // the Heart right back.
 import {untrack,type Snippet} from 'svelte';
 import type {OwnerMemory} from './lib/desktop/runtime';
 import type {Change} from './lib/rsb';
 import {identities} from './lib/rsb';
 import {tally,layout,events,sentence,learned,glow,chrono,memoryKind,month,moment,nameOf,kindOf,along,nearest,type SalienceEvent,type Xy} from './lib/universe';
 import {burst} from './lib/mind/flight';
 import {emit,mind,cache,memories as fetched} from './lib/mind/bus';
 import {owner} from './lib/desktop/runtime';
 import {persona} from './lib/persona.svelte';
 import {memoryVoice} from './lib/voice';
 import {motion as motionPrefs,saveMotion} from './lib/motion.svelte';
 import {identityGlyph} from './lib/identity-glyph';
 import {computeCounterfactualRipple,computeOrbitDrift} from './lib/causal-studio';
 import {deriveKerrSingularity} from './lib/mind/kerr-composite';

 let {
  all,changes,lookup,born=null,rail=true,counts=[],clearLeft=0,
  focus=$bindable(null),picked=$bindable(null),replay=$bindable(null),
  controls,
 }:{
  all:OwnerMemory[];changes:Change[];lookup:(id:string)=>OwnerMemory|undefined;born?:string|null;rail?:boolean;
  clearLeft?:number;
  counts?:{tag:string;count:number}[];
  focus?:string|null;picked?:string|null;replay?:string|null;
  controls?:Snippet<[OwnerMemory,Change|null]>;
 }=$props();

 const MOTION='vestige.motion.v1';
 let paused=$state(false);
 try{const v=JSON.parse(localStorage.getItem(MOTION)??'null');if(typeof v?.paused==='boolean')paused=v.paused;}catch{/* viewer convenience */}
 $effect(()=>{try{localStorage.setItem(MOTION,JSON.stringify({motion:motionPrefs.choice,paused}));}catch{/* viewer convenience */}});
 const still=$derived(motionPrefs.reduced);

 let loading=$state(false);
 $effect(()=>{
  const f=focus;if(!f)return;
  loading=true;
  void owner.tagged(f).then(r=>cache(r.memories)).catch(()=>{}).finally(()=>{if(focus===f)loading=false;});
 });
 // Keep MindEngine in 'universe' room for both overview and deep-view so the Heart stays 100% dissolved!
 $effect(()=>{void focus;untrack(()=>mind.engine?.setRoom('universe'));});

 let W=$state(1200),H=$state(800);
 let root:HTMLElement|undefined=$state();

 // Interactive Pan & Zoom across the Celestial Atlas
 let panX=$state(0),panY=$state(0),zoom=$state(1);
 let panning=$state(false);
 let panStart={x:0,y:0,px:0,py:0};
 let movedDuringPan=false;
 let hoveredTag=$state<string|null>(null);

 function resetCamera(){panX=0;panY=0;zoom=1;}
 function onSkyDown(e:PointerEvent){
  if(focus||(e.target as HTMLElement)?.closest('button,input,ol,nav,.bottom-dock'))return;
  panning=true;movedDuringPan=false;
  panStart={x:e.clientX,y:e.clientY,px:panX,py:panY};
  const move=(ev:PointerEvent)=>{
   const dx=ev.clientX-panStart.x,dy=ev.clientY-panStart.y;
   if(Math.hypot(dx,dy)>4)movedDuringPan=true;
   panX=Math.max(-W*0.42,Math.min(W*0.42,panStart.px+dx));
   panY=Math.max(-H*0.38,Math.min(H*0.38,panStart.py+dy));
  };
  const up=()=>{panning=false;removeEventListener('pointermove',move);removeEventListener('pointerup',up);};
  addEventListener('pointermove',move);addEventListener('pointerup',up);
 }
 function onSkyWheel(e:WheelEvent){
  if(focus||(e.target as HTMLElement)?.closest('.reader-panel,.bottom-dock'))return;
  e.preventDefault();
  const next=zoom*(e.deltaY<0?1.08:0.92);
  zoom=Math.max(0.65,Math.min(2.15,next));
 }

 // #10 Silent "Orbit Drift" Seismograph + #1 Kerr Singularity + #3 MLS-MPM Tension
 let driftDays=$state(0);
 const driftReport=$derived(computeOrbitDrift(all,changes,driftDays));

 // #4 Counterfactual "What If?" Ripple Map + #5 Physarum Starvation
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

 // ---------- Celestial Atlas Constellations (Overview) ----------
 // Safe viewport box: top >= 108px (never under top bars!), bottom <= H - 148px (never under bottom dock!),
 // left >= 96px, right <= W - 96px.
 function hashTag(s:string):number{
  let h=2166136261;
  for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}
  return h>>>0;
 }

 const constellations=$derived.by(()=>{
  const raw=layout(counts.length?counts:tally(all),14);
  const topPad=114,botPad=152,sidePad=Math.max(84,W*0.09);
  const usableW=Math.max(240,W-sidePad*2);
  const usableH=Math.max(200,H-topPad-botPad);
  const cx=W/2,cy=topPad+usableH*0.48;

  return raw.map(a=>{
   // Map 1000x600 layout cleanly into the unobstructed celestial stage (spanning center too since Heart is gone!)
   let x=sidePad+((a.x-70)/860)*usableW;
   let y=topPad+((a.y-60)/500)*usableH;
   const dr=driftReport.byAnchor.get(a.tag);
   const coldness=dr?.coldness??0;
   const drifting=Boolean(dr?.drifting);
   if(driftDays>0&&dr){
    const vx=x-cx,vy=y-cy;
    const len=Math.hypot(vx,vy)||1;
    const ux=vx/len,uy=vy/len;
    const push=coldness*Math.min(W,H)*0.16;
    x=Math.min(W-sidePad*0.7,Math.max(sidePad*0.7,x+ux*push));
    y=Math.min(H-botPad+18,Math.max(topPad-12,y+uy*push));
   }
   const mems=all.filter(m=>m.tags.includes(a.tag)).slice(0,6);
   const seed=hashTag(a.tag);
   // Build geometric astronomical sub-star vertices around the Alpha star!
   const subStars=mems.map((m,idx)=>{
    const ang=((seed%360)*Math.PI/180)+idx*1.18+((idx%2)*0.35);
    const dist=24+(idx%3)*15+((seed>>(idx*3))&7);
    return {
     id:m.id,
     sx:x+Math.cos(ang)*dist,
     sy:y+Math.sin(ang)*dist*0.78,
     gold:changes.some(c=>c.direction==='raise'&&c.memoryId===m.id),
    };
   });
   const glyph=identityGlyph(a.tag);
   return {
    ...a,x,y,aside:clearLeft>0&&x<clearLeft,
    coldness,drifting,
    daysSinceActive:dr?.daysSinceActive??0,
    retrievability:dr?.retrievability??1,
    accent:drifting&&driftDays>0?'#9278ff':glyph.accent,
    soft:drifting&&driftDays>0?'rgba(146,120,255,0.42)':glyph.soft,
    subStars,
    preview:mems[0]?memoryVoice(mems[0],persona.user):'',
    memIds:mems.map(m=>m.id),
   };
  });
 });

 // Cross-constellation bridges: connect two constellations ONLY when a real memory or RSB receipt links both!
 const skyBridges=$derived.by(()=>{
  const byTag=new Map(constellations.map(c=>[c.tag,c]));
  const seen=new Set<string>();
  const out:{key:string;x1:number;y1:number;x2:number;y2:number;tagA:string;tagB:string;gold:boolean}[]=[];
  for(const m of all){
   const ids=identities(m.tags).filter(tg=>byTag.has(tg));
   for(let i=0;i<ids.length;i++){
    for(let j=i+1;j<ids.length;j++){
     const [t1,t2]=ids[i]<ids[j]?[ids[i],ids[j]]:[ids[j],ids[i]];
     const key=`${t1}|${t2}`;
     if(seen.has(key))continue;
     seen.add(key);
     const a=byTag.get(t1)!,b=byTag.get(t2)!;
     if(a.aside||b.aside)continue;
     const isGold=changes.some(c=>c.direction==='raise'&&(c.memoryId===m.id||c.triggerId===m.id));
     out.push({key,x1:a.x,y1:a.y,x2:b.x,y2:b.y,tagA:t1,tagB:t2,gold:isGold});
    }
   }
  }
  return out.slice(0,28);
 });

 $effect(()=>{
  const d=driftDays;
  const driftingCount=driftReport.driftingAnchors.length;
  const reduced=still;
  const topDrift=driftReport.driftingAnchors[0];
  const anchorPos=topDrift?constellations.find(a=>a.tag===topDrift.tag):undefined;
  untrack(()=>{
   mind.engine?.setOrbitDriftDays(d);
   mind.engine?.setEmotionalPhase(d>=45&&driftingCount>0?'viscoelastic':'liquid');
   if(reduced){
    mind.engine?.setKerrState({mass:0,radiusUv:0});
   }else if(d>0&&driftingCount>0){
    const ux=anchorPos&&W>0?anchorPos.x/W:0.36;
    const uy=anchorPos&&H>0?anchorPos.y/H:0.46;
    mind.engine?.setKerrState(deriveKerrSingularity({
     unspokenCount:Math.max(5,driftingCount*2+3),
     conflictWeight:Math.min(1,d/90),
     anchorUv:[ux,uy],
    }));
   }else{
    mind.engine?.setKerrState({mass:0,radiusUv:0});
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

 const hoveredConstellation=$derived(hoveredTag?constellations.find(c=>c.tag===hoveredTag)??null:null);

 // ---------- Step 2: Spacious Constellation Deep-View (Zero Left/Right Cut-Off!) ----------
 const focused=$derived(focus?all.filter(m=>m.tags.includes(focus!)):[]);
 const time=(m:OwnerMemory)=>moment({createdAt:m.createdAt,validFrom:m.validFrom??fetched.get(m.id)?.validFrom});
 const ARC_Y=$derived(Math.max(150,Math.min(H*0.36,300)));

 const stations=$derived.by(()=>{
  const dated_=focused.filter(m=>time(m)!==null).sort((a,b)=>time(a)!-time(b)!||a.id.localeCompare(b.id));
  const rest=focused.filter(m=>time(m)===null).sort((a,b)=>a.id.localeCompare(b.id));
  const order=[...dated_.slice(-20),...rest.slice(0,Math.max(0,20-Math.min(20,dated_.length)))];
  const n=order.length;
  // Strict viewport-safe horizontal inset so labels NEVER clip on left or right!
  const padX=Math.max(64,Math.min(130,W*0.12));
  const left=padX,right=Math.max(left+40,W-padX);
  return order.map((m,i)=>{
   const u=n<=1?0.5:i/(n-1);
   const x=n===1?W/2:left+(right-left)*u;
   // Gentle celestial constellation arch + alternating subtle vertical offset so labels never collide!
   const arch=-Math.sin(u*Math.PI)*Math.min(52,H*0.07)+(i%2===0?-8:8);
   return {id:m.id,t:time(m),x,y:ARC_Y+arch,u};
  });
 });
 const at=$derived(new Map(stations.map(p=>[p.id,p])));
 const total=$derived(counts.find(c=>c.tag===focus)?.count??focused.length);
 const gap=$derived(stations.length>1?Math.max(24,(W-Math.max(128,W*0.24))/(stations.length-1)):W);
 const chr=$derived(chrono(stations.map(p=>p.t)));
 const evs=$derived(events(changes));
 const shown=$derived(focus?evs.filter(e=>e.entity===focus||e.changes.some(c=>at.has(c.memoryId))):evs);
 const current=$derived(replay?evs.find(e=>e.triggerId===replay)??null:null);
 const came=$derived(new Set(changes.filter(c=>c.direction==='raise').map(c=>c.memoryId)));
 const triggers=$derived(new Set(evs.map(e=>e.triggerId)));

 // Auto-select newest station when opening a constellation so the user immediately sees full context!
 $effect(()=>{
  if(focus&&!picked&&!replay&&stations.length>0){
   picked=stations[stations.length-1].id;
  }
 });

 const chosen=$derived(picked?lookup(picked)??null:null);
 const chosenChange=$derived(picked?changes.find(c=>c.memoryId===picked&&c.direction!=='undo')??changes.find(c=>c.memoryId===picked)??null:null);
 const first=$derived(stations.find(p=>p.t!==null)?.t??null);

 // Replay timeline
 const trig=$derived.by(():Xy|null=>{
  if(!current)return null;
  const on=at.get(current.triggerId);
  if(on)return {x:on.x,y:on.y};
  return {x:Math.min(W-64,W*0.86),y:ARC_Y};
 });
 const targets=$derived(current?current.changes.filter(c=>c.direction!=='undo'&&at.has(c.memoryId)):[]);
 const peak=$derived(Math.max(0,...targets.map(c=>Math.max(c.before??0,c.after??0))));
 const offPage=$derived(current?current.changes.filter(c=>c.direction!=='undo'&&!at.has(c.memoryId)).length:0);
 const track=$derived.by(():Xy[]=>{
  if(!current||!trig)return [];
  const xs=targets.map(c=>at.get(c.memoryId)!.x);
  const start=xs.length?Math.min(...xs,trig.x):Math.max(64,trig.x-140);
  const end=xs.length?Math.max(...xs,trig.x):trig.x;
  return [{x:start,y:ARC_Y+54},{x:end,y:ARC_Y+54}];
 });
 let t=$state(1);
 let reveal:number|undefined;
 let replaying=$state(false);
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
   for(const c of targets){const p=at.get(c.memoryId);if(p&&c.direction==='raise')burst({x:p.x,y:p.y,r:16},'gold','big');}
   if(current)mind.engine?.flare(current.raised);
  };
  reveal=requestAnimationFrame(step);
 }
 function set(v:number){cancelAnimationFrame(reveal??0);t=Math.min(1,Math.max(0,v));}
 const forward=$derived(!!trig&&track.length===2&&trig.x>=track[1].x-0.5);
 const line=$derived(forward?track:[...track].reverse());
 const handle=$derived(line.length?along(line,t):null);

 function replayEvent(e:SalienceEvent){
  if(e.entity&&focus!==e.entity){focus=e.entity;}
  replay=e.triggerId;receipts=false;picked=null;more=false;
  mind.engine?.flare([e.triggerId,...e.raised]);
 }
 $effect(()=>{if(replay)untrack(play);});
 $effect(()=>()=>cancelAnimationFrame(reveal??0));

 function choose(tag:string){
  if(movedDuringPan)return;
  focus=tag;picked=null;replay=null;more=false;counterfactualId=null;
  mind.engine?.flare(all.filter(m=>m.tags.includes(tag)).map(m=>m.id));
 }
 function open(id:string){picked=id;replay=null;more=false;}
 function home(){focus=null;picked=null;replay=null;more=false;counterfactualId=null;}

 const lit=$derived.by(()=>{
  if(current)return new Set([current.triggerId,...current.changes.map(c=>c.memoryId)]);
  if(picked){const e=evs.find(x=>x.triggerId===picked||x.changes.some(c=>c.memoryId===picked));if(e)return new Set([e.triggerId,...e.changes.map(c=>c.memoryId)]);}
  return null;
 });

 let receipts=$state(false);
 let more=$state(false);
 const pickedWhy=$derived(current&&picked?current.changes.find(c=>c.memoryId===picked)??null:null);

 const arc=(a:Xy,b:Xy)=>{
  const mx=(a.x+b.x)/2,lift=Math.min(90,34+Math.abs(a.x-b.x)*0.18);
  return `M${a.x} ${a.y} Q${mx} ${Math.max(90,a.y-lift)} ${b.x} ${b.y}`;
 };
 const said=(m:OwnerMemory)=>memoryVoice(m,persona.user);
 const excerpt=(m:OwnerMemory|undefined,n=64)=>{if(!m)return '';const s=said(m);return s.length>n?s.slice(0,n-1)+'…':s;};
 const who=(m:OwnerMemory)=>m.tags.includes('imported')?(m.source?.replace(/^Imported from /,'')??'an import'):m.tags.includes('companion')?'Talk':m.source||'another AI';
 const days=(n:number|null)=>n===null?'—':n>=100?n.toFixed(0):n.toFixed(2);
 function talkAbout(m:OwnerMemory){
  const ids=identities(m.tags).filter(tg=>kindOf(tg)==='person').map(nameOf);
  const q=ids.length?`Help me use this memory to do something thoughtful for ${ids[0]}: “${excerpt(m,160)}”`:`Help me use this memory: “${excerpt(m,160)}”`;
  emit('compose',q);
  emit('goto',{tab:'talk'});
 }
 function keys(ev:KeyboardEvent){
  if(ev.key!=='Escape'||ev.defaultPrevented||document.querySelector('.bringroom')||(ev.target as HTMLElement)?.closest?.('textarea,input'))return;
  if(counterfactualId)counterfactualId=null;else if(more)more=false;else if(replay)replay=null;else if(focus)home();
 }
</script>

<svelte:window onkeydown={keys}/>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class="cosmos" class:still class:paused class:panning bind:this={root} bind:clientWidth={W} bind:clientHeight={H}
 onpointerdown={onSkyDown} onwheel={onSkyWheel}
 aria-label={focus?`${nameOf(focus)} constellation`:'Celestial Atlas: your memory constellations'}>
 <div class="deep-aurora" aria-hidden="true"><i class="d1"></i><i class="d2"></i></div>

 {#if !focus}
  <!-- ==================== DIMENSION 1: INTERACTIVE CELESTIAL CONSTELLATION ATLAS ==================== -->
  <div class="sky-plane" style:transform={`translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`}>
   <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
    <defs>
     <linearGradient id="bridge-cyan" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#7cd4ff" stop-opacity=".08"/>
      <stop offset="50%" stop-color="#b8e6ff" stop-opacity=".34"/>
      <stop offset="100%" stop-color="#7cd4ff" stop-opacity=".08"/>
     </linearGradient>
     <linearGradient id="bridge-gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffd58a" stop-opacity=".14"/>
      <stop offset="50%" stop-color="#fff0c4" stop-opacity=".55"/>
      <stop offset="100%" stop-color="#ffd58a" stop-opacity=".14"/>
     </linearGradient>
    </defs>

    <!-- Cross-constellation bridges -->
    {#each skyBridges as br (br.key)}
     {@const hi=hoveredTag===br.tagA||hoveredTag===br.tagB}
     <line class="sky-bridge" class:gold={br.gold} class:hi x1={br.x1} y1={br.y1} x2={br.x2} y2={br.y2}
      stroke={br.gold?'url(#bridge-gold)':'url(#bridge-cyan)'}/>
    {/each}

    <!-- Per-constellation astronomical star patterns (Alpha star -> satellite memory sub-stars) -->
    {#each constellations as c (c.tag)}
     {#if !c.aside && c.subStars.length}
      {@const hi=hoveredTag===c.tag}
      <g class="constellation-lines" class:hi>
       {#each c.subStars as s,si (s.id)}
        <line x1={si===0?c.x:c.subStars[si-1].sx} y1={si===0?c.y:c.subStars[si-1].sy} x2={s.sx} y2={s.sy}/>
        {#if si===c.subStars.length-1 && c.subStars.length>=3}
         <line class="close-poly" x1={s.sx} y1={s.sy} x2={c.x} y2={c.y}/>
        {/if}
        <circle class="sub-star" class:gold={s.gold} cx={s.sx} cy={s.sy} r={hi?3.1:2.1}/>
       {/each}
      </g>
     {/if}
    {/each}
   </svg>

   {#each constellations as c (c.tag)}
    <button type="button" class="constellation-node {c.kind}" class:aside={c.aside} class:drifting={c.drifting&&driftDays>0} class:hi={hoveredTag===c.tag}
     tabindex={c.aside?-1:0} aria-hidden={c.aside}
     style:left={`${c.x}px`} style:top={`${c.y}px`}
     style:--c-accent={c.accent} style:--c-soft={c.soft}
     onpointerenter={()=>{hoveredTag=c.tag;if(c.memIds.length)mind.engine?.flare(c.memIds);}}
     onpointerleave={()=>{if(hoveredTag===c.tag)hoveredTag=null;}}
     onclick={()=>choose(c.tag)}
     aria-label={`${c.name}, ${c.count} ${c.count===1?'memory':'memories'}`}>
     <span class="alpha-star" aria-hidden="true"><i></i></span>
     <span class="c-label">
      <span class="c-name">{c.name}</span>
      <span class="c-count">{driftDays>0?`${Math.round(c.retrievability*100)}% · ${c.daysSinceActive}d`:`${c.count}★`}</span>
     </span>
    </button>
   {/each}
  </div>

  {#if !constellations.length && !clearLeft}
   <div class="empty-atlas">
    <p class="empty-eyebrow">✦ UNCHARTED DEEP SPACE</p>
    <h2>Your constellations form as you talk.</h2>
    <p>Every person, place, and passion you share with Stara ignites its own star cluster here—or step into a demo life in Talk to explore a full galaxy right now.</p>
    <button type="button" class="empty-cta" onclick={()=>emit('goto',{tab:'talk'})}>Return to Talk →</button>
   </div>
  {/if}

  {#if hoveredConstellation && hoveredConstellation.preview}
   <div class="hover-whisper" aria-live="polite">
    <span class="hw-tag">✦ {hoveredConstellation.name}</span>
    <span class="hw-text">“{hoveredConstellation.preview.length>110?hoveredConstellation.preview.slice(0,109)+'…':hoveredConstellation.preview}”</span>
   </div>
  {:else if rail && shown.length && !clearLeft}
   <div class="hover-whisper">
    <button type="button" class="hw-replay" onclick={()=>replayEvent(shown[0])}>
     <span class="hw-tag">✦ Latest salience arc</span>
     <span class="hw-text">{sentence(shown[0])} · Replay →</span>
    </button>
   </div>
  {/if}

  <!-- High-Contrast Velvet Horizon Bottom Dock (only in Constellation Atlas view, never under Explore/Activity) -->
  {#if !clearLeft}
  <footer class="bottom-dock" role="group" aria-label="Celestial Atlas controls">
   {#if driftDays>0 && driftReport.driftingAnchors.length}
    <p class="drift-alert">
     <span>✦ Drifting to outer rim (+{driftDays}d):</span>
     {#each driftReport.driftingAnchors.slice(0,4) as da,idx (da.tag)}
      {#if idx>0}<span class="sep">·</span>{/if}
      <button type="button" onclick={()=>choose(da.tag)}>{da.name} <em>{Math.round(da.retrievability*100)}%</em></button>
     {/each}
    </p>
   {/if}
   <div class="dock-controls">
    <div class="dock-group">
     <span class="dock-lbl">Orbit drift</span>
     <input type="range" min="0" max="180" step="5" bind:value={driftDays} aria-label="Scrub FSRS-7 orbit drift forward in days"/>
     <button type="button" class:on={driftDays===0} onclick={()=>driftDays=0}>Today</button>
     <button type="button" class:on={driftDays===45} onclick={()=>driftDays=45}>+45d</button>
     <button type="button" class:on={driftDays===90} onclick={()=>driftDays=90}>+90d</button>
    </div>
    <span class="dock-divider" aria-hidden="true"></span>
    <div class="dock-group">
     <button type="button" class="gold-act" onclick={()=>emit('beliefTree',null)}>✦ Belief tree</button>
     <button type="button" class="sapphire-act" onclick={()=>emit('capsules',true)}>✦ Seal a star</button>
     {#if panX!==0||panY!==0||Math.abs(zoom-1)>0.02}
      <button type="button" onclick={resetCamera}>Recenter sky</button>
     {/if}
     <button type="button" onclick={()=>saveMotion(motionPrefs.choice==='full'?'reduced':'full')}>Motion: {motionPrefs.choice}</button>
    </div>
   </div>
  </footer>
  {/if}

 {:else}
  <!-- ==================== STEP 2: SPACIOUS CONSTELLATION DEEP-VIEW (ZERO CLIPPING!) ==================== -->
  <div class="deep-view">
   <header class="deep-header">
    <button type="button" class="back-btn" onclick={home}>← Celestial Atlas</button>
    <div class="deep-title-row">
     <h2 class={kindOf(focus)}>{nameOf(focus)}</h2>
     <p class="deep-sub">
      {total.toLocaleString()} {total===1?'memory star':'memory stars'}
      {chr.caption?` · ${chr.caption}`:first?` · since ${month(first)}`:''}
      {shown.length?` · ${shown.length} salience ${shown.length===1?'arc':'arcs'}`:''}
      {loading?' · syncing…':''}
     </p>
    </div>
   </header>

   <div class="constellation-stage">
    <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
     <defs>
      <radialGradient id="u-gold"><stop offset="0" stop-color="#fff3d6" stop-opacity=".95"/><stop offset=".4" stop-color="#ffd58a" stop-opacity=".5"/><stop offset="1" stop-color="#ffb04a" stop-opacity="0"/></radialGradient>
      <linearGradient id="constellation-thread" x1="0" x2="1">
       <stop offset="0%" stop-color="#7ac8ff" stop-opacity=".15"/>
       <stop offset="50%" stop-color="#d5e9ff" stop-opacity=".52"/>
       <stop offset="100%" stop-color="#7ac8ff" stop-opacity=".15"/>
      </linearGradient>
     </defs>

     <!-- Connected astronomical constellation polyline across stations -->
     {#if stations.length>1}
      <polyline class="constellation-backbone" points={stations.map(p=>`${p.x},${p.y}`).join(' ')} stroke="url(#constellation-thread)"/>
     {/if}

     {#if current&&trig}
      {#each targets as c (c.memoryId)}
       {@const p=at.get(c.memoryId)!}
       {@const g=glow(c.before,c.after,t,peak)}
       <path class="arc" class:lower={c.direction==='lower'} d={arc(trig,p)} pathLength="1" style:stroke-dashoffset={1-t}/>
       <circle class="halo" cx={p.x} cy={p.y} r={g.r} opacity={g.o} fill="url(#u-gold)"/>
      {/each}
      <circle class="spark" cx={trig.x} cy={trig.y} r={10+12*t} opacity={0.35+0.65*t} fill="url(#u-gold)"/>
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
     {@const showDate=gap>=68||i===0||i===stations.length-1||picked===p.id||i%Math.max(1,Math.ceil(68/gap))===0}
     <button type="button" class="star-station {m?memoryKind(m):'neutral'}"
      class:gold={came.has(p.id)} class:trigger={triggers.has(p.id)} class:on={picked===p.id}
      class:dim={(!!lit&&!lit.has(p.id))||(!!ripple&&ripple.affectedIds.has(p.id))}
      class:cf-origin={ripple?.originId===p.id}
      style:left={`${p.x}px`} style:top={`${p.y}px`}
      onclick={()=>open(p.id)} aria-pressed={picked===p.id}
      aria-label={`${excerpt(m,80)}. ${chr.label(p.t,i)}`}>
      <span class="star-gem" aria-hidden="true"></span>
      {#if showDate}<span class="star-when">{chr.label(p.t,i)}</span>{/if}
     </button>
    {/each}
   </div>

   <!-- Spacious, Viewport-Safe Centered Reader Stage (100% visible, NEVER cut off left or right!) -->
   <div class="reader-stage">
    {#if chosen}
     <article class="reader-panel" aria-labelledby="read-text">
      <p class="eyebrow">
       {came.has(chosen.id)?'✦ CAME BACK · ':''}{who(chosen)} · {moment(chosen)!==null?new Date(moment(chosen)!).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}):'Undated'}
       {#if stations.length>1} · star {stations.findIndex(s=>s.id===chosen.id)+1} of {stations.length}{/if}
      </p>
      <p class="memory-body" id="read-text">{said(chosen)}</p>

      {#if pickedWhy&&current}
       <p class="why-line">Brought back by “{excerpt(lookup(current.triggerId),90)}” · {__WEB__?pickedWhy.reason:`both name ${nameOf(pickedWhy.entity)}`} · {days(pickedWhy.before)} → {days(pickedWhy.after)} {__WEB__?'importance':'days'}</p>
      {/if}
      {#if ripple&&ripple.originId===chosen.id}
       <p class="cf-note">✦ Counterfactual active: removing this moment dims <b>{ripple.downstreamCount}</b> downstream {ripple.downstreamCount===1?'memory':'memories'} across the 3D sky &amp; starves downstream Physarum veins{ripple.affectedEntities.length?` (${ripple.affectedEntities.join(', ')})`:''}.</p>
      {/if}

      <div class="tools" role="group" aria-label="This memory">
       <button type="button" class="talk" onclick={()=>talkAbout(chosen)}>Talk about this</button>
       <button type="button" class:on={counterfactualId===chosen.id} onclick={()=>toggleCounterfactual(chosen.id)}>{counterfactualId===chosen.id?'Restore timeline':'What if this never happened?'}</button>
       <button type="button" onclick={()=>emit('beliefTree',focus)} aria-label="Open 3D Belief Evolution Tree">Belief tree</button>
       <button type="button" onclick={()=>emit('proofOfCare',chosen)} aria-label="Create cryptographic Proof-of-Care card">Proof-of-care</button>
       {#each evs.filter(e=>(e.raised.includes(chosen.id)||e.lowered.includes(chosen.id))&&e.triggerId!==replay).slice(0,1) as e (e.triggerId)}
        <button type="button" onclick={()=>replayEvent(e)}>Why this resurfaced</button>
       {/each}
       {#if controls}<button type="button" aria-expanded={more} onclick={()=>more=!more}>{more?'Less':'More'}</button>{/if}
      </div>
      {#if more&&controls}<div class="more">{@render controls(chosen,chosenChange)}</div>{/if}
     </article>

    {:else if current}
     <article class="reader-panel" aria-live="polite">
      <p class="eyebrow">{born===current.triggerId?'✦ JUST CAME BACK':'✦ SALIENCE REPLAY'}{current.at?` · ${new Date(current.at).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})}`:''}</p>
      <p class="headline">{learned(current)}</p>
      {#if lookup(current.triggerId)}<p class="trigger-text">“{said(lookup(current.triggerId)!)}”</p>{/if}
      {#if offPage}<p class="fine">{offPage} more {offPage===1?'memory':'memories'} from this update {offPage===1?'is':'are'} in another constellation.</p>{/if}
      {#if handle}
       <div class="replay-scrub">
        <input type="range" min="0" max="100" value={Math.round(t*100)} oninput={(e)=>set(Number((e.currentTarget as HTMLInputElement).value)/100)} aria-label="Scrub replay from before to after"/>
       </div>
      {/if}
      <div class="tools" role="group" aria-label="Replay">
       <button type="button" class:on={t<0.02} onclick={()=>set(0)}>Before</button>
       <button type="button" class:on={t>0.98} onclick={()=>set(1)}>After</button>
       <button type="button" onclick={play}>Replay</button>
       <button type="button" aria-expanded={receipts} onclick={()=>receipts=!receipts}>Receipts</button>
       <button type="button" onclick={()=>{replay=null;if(stations.length)picked=stations[stations.length-1].id;}}>Close replay</button>
      </div>
      {#if receipts}
       <ul class="receipts">
        {#each current.changes as c (c.receiptId??c.memoryId)}
         <li><span class="dir {c.direction}">{c.direction==='raise'?'raised':c.direction==='lower'?'lowered':'undone'}</span>{excerpt(lookup(c.memoryId),48)||c.memoryId} · {days(c.before)} → {days(c.after)} · {c.receiptId??'no receipt'}{c.at?` · ${new Date(c.at).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})}`:''}</li>
        {/each}
       </ul>
      {/if}
     </article>
    {/if}
   </div>
  </div>
 {/if}
</section>

<style>
 .cosmos{position:fixed;inset:0;z-index:2;overflow:hidden;color:#eef3ff;font:15px/1.55 ui-sans-serif,system-ui,-apple-system,sans-serif;touch-action:none}
 .cosmos.panning{cursor:grabbing;user-select:none}
 .deep-aurora{position:absolute;inset:-12%;pointer-events:none;z-index:0;filter:blur(70px);opacity:.48;mix-blend-mode:screen}
 .deep-aurora i{position:absolute;border-radius:50%}
 .deep-aurora .d1{left:8%;top:12%;width:58%;height:50%;background:radial-gradient(closest-side,rgba(45,140,225,.38),transparent);animation:aurA 42s ease-in-out infinite alternate}
 .deep-aurora .d2{right:6%;bottom:14%;width:54%;height:48%;background:radial-gradient(closest-side,rgba(125,95,245,.32),transparent);animation:aurB 48s ease-in-out infinite alternate}
 @keyframes aurA{to{transform:translate(8%,6%) scale(1.12)}}
 @keyframes aurB{to{transform:translate(-8%,-6%) scale(1.14)}}
 .still .deep-aurora i,.paused .deep-aurora i{animation:none}

 /* Overview interactive sky plane */
 .sky-plane{position:absolute;inset:0;z-index:2;transform-origin:50% 50%;will-change:transform;cursor:grab}
 .cosmos.panning .sky-plane{cursor:grabbing}
 svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}

 .sky-bridge{stroke-width:1.1;opacity:.55;transition:opacity .28s,stroke-width .28s}
 .sky-bridge.hi{opacity:1;stroke-width:1.9;filter:drop-shadow(0 0 8px #8fd4ff)}
 .sky-bridge.gold.hi{filter:drop-shadow(0 0 10px #ffd58a)}

 .constellation-lines line{stroke:rgba(165,212,255,.26);stroke-width:1;stroke-dasharray:3 3;transition:stroke .25s,stroke-width .25s}
 .constellation-lines line.close-poly{stroke:rgba(165,212,255,.13)}
 .constellation-lines.hi line{stroke:rgba(215,240,255,.78);stroke-width:1.4;stroke-dasharray:none;filter:drop-shadow(0 0 6px #7ac8ff)}
 .sub-star{fill:#cde6ff;opacity:.72;transition:r .22s,opacity .22s}
 .sub-star.gold{fill:#ffe29a;filter:drop-shadow(0 0 6px #ffb04a)}
 .constellation-lines.hi .sub-star{opacity:1;fill:#fff}

 .constellation-node{position:absolute;transform:translate(-50%,-50%);background:none;border:0;padding:8px 10px;cursor:pointer;display:grid;justify-items:center;gap:6px;color:#f3f7ff;transition:opacity .35s,transform .25s}
 .constellation-node.aside{opacity:0;pointer-events:none}
 .constellation-node:hover,.constellation-node:focus-visible,.constellation-node.hi{outline:none;transform:translate(-50%,-50%) scale(1.1)}
 .alpha-star{position:relative;width:28px;height:28px;display:grid;place-items:center}
 .alpha-star::before,.alpha-star::after{content:'';position:absolute;background:linear-gradient(90deg,transparent,var(--c-accent,#9ad8ff),transparent);pointer-events:none;transition:transform .25s,opacity .25s}
 .alpha-star::before{width:28px;height:1.5px;opacity:.85}
 .alpha-star::after{width:1.5px;height:28px;background:linear-gradient(180deg,transparent,var(--c-accent,#9ad8ff),transparent);opacity:.85}
 .constellation-node:hover .alpha-star::before,.constellation-node.hi .alpha-star::before{transform:scaleX(1.38);opacity:1}
 .constellation-node:hover .alpha-star::after,.constellation-node.hi .alpha-star::after{transform:scaleY(1.38);opacity:1}
 .alpha-star i{width:9px;height:9px;border-radius:50%;background:#fff;box-shadow:0 0 12px #fff,0 0 24px var(--c-accent,#8fd4ff),0 0 42px var(--c-soft,rgba(143,212,255,.45))}
 .constellation-node.drifting .alpha-star i{background:#d8c8ff;box-shadow:0 0 14px #9278ff,0 0 28px rgba(146,120,255,.55)}

 .c-label{display:flex;align-items:baseline;gap:6px;padding:2px 8px;border-radius:999px;background:rgba(5,8,20,.62);backdrop-filter:blur(6px);white-space:nowrap}
 .c-name{font:600 13.5px/1.2 ui-sans-serif,system-ui;color:#fff;max-width:150px;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 8px #000}
 .c-count{font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;color:#9fd4ff}
 .constellation-node.drifting .c-count{color:#c9b6ff}

 .empty-atlas{position:absolute;left:50%;top:46%;transform:translate(-50%,-50%);z-index:3;width:min(480px,calc(100vw - 40px));text-align:center;display:grid;gap:10px;justify-items:center}
 .empty-eyebrow{margin:0;font:600 11px ui-monospace,Menlo,monospace;letter-spacing:.18em;color:#8fd4ff}
 .empty-atlas h2{margin:0;font:650 clamp(22px,3.2vw,30px)/1.18 ui-sans-serif,system-ui;color:#fff}
 .empty-atlas p{margin:0;color:#c2d0ec;font-size:14.5px}
 .empty-cta{all:unset;cursor:pointer;margin-top:4px;font:600 14.5px ui-sans-serif,system-ui;color:#ffd98a;border-bottom:1.5px solid #ffd58a;padding-bottom:2px}

 .hover-whisper{position:fixed;left:50%;bottom:92px;transform:translateX(-50%);z-index:5;width:min(680px,calc(100vw - 32px));text-align:center;display:flex;flex-wrap:wrap;justify-content:center;align-items:baseline;gap:8px;padding:6px 14px;background:rgba(5,8,20,.72);backdrop-filter:blur(10px);border-top:1px solid rgba(155,205,255,.22)}
 .hw-replay{all:unset;cursor:pointer;display:flex;flex-wrap:wrap;justify-content:center;gap:8px}
 .hw-tag{font:600 11px ui-monospace,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;color:#ffd98a}
 .hw-text{font:italic 400 14px/1.4 Georgia,serif;color:#f3f7ff}

 /* High-contrast Velvet Horizon Bottom Dock */
 .bottom-dock{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:6;width:min(920px,calc(100vw - 24px));padding:10px 18px;background:linear-gradient(90deg,rgba(6,9,24,.86),rgba(12,17,40,.92),rgba(6,9,24,.86));border:1px solid rgba(160,204,255,.24);border-radius:16px;backdrop-filter:blur(18px);box-shadow:0 12px 40px rgba(0,0,0,.65);display:grid;gap:8px}
 .drift-alert{margin:0;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 10px;font:500 12.5px ui-sans-serif,system-ui;color:#d8cbff}
 .drift-alert button{all:unset;cursor:pointer;font-weight:600;color:#fff;border-bottom:1px solid rgba(216,203,255,.45)}
 .drift-alert button:hover{color:#ffd98a;border-color:#ffd58a}
 .drift-alert em{font-style:normal;font:500 11px ui-monospace,Menlo,monospace;color:#b9a4ff}
 .dock-controls{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 16px}
 .dock-group{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font:600 12px ui-monospace,SFMono-Regular,Menlo,monospace;color:#dce6ff}
 .dock-lbl{letter-spacing:.12em;text-transform:uppercase;color:#8fd4ff}
 .dock-group input[type="range"]{width:120px;accent-color:#8fd4ff;cursor:pointer}
 .dock-group button{all:unset;cursor:pointer;color:#d6e2ff;padding:2px 0;border-bottom:1.5px solid transparent;transition:color .18s,border-color .18s}
 .dock-group button:hover{color:#fff}
 .dock-group button.on{color:#ffe29a;border-color:#ffd58a;text-shadow:0 0 10px rgba(255,213,138,.5)}
 .dock-group .gold-act{color:#ffe29a}
 .dock-group .sapphire-act{color:#8fd4ff}
 .dock-divider{width:1px;height:16px;background:rgba(255,255,255,.18)}

 /* ==================== STEP 2: SPACIOUS CONSTELLATION DEEP-VIEW ==================== */
 .deep-view{position:absolute;inset:0;z-index:3;display:grid;grid-template-rows:auto 1fr auto;padding:66px clamp(16px,4vw,48px) 18px;box-sizing:border-box;gap:8px;overflow:hidden}
 .deep-header{display:grid;gap:4px;max-width:100%;z-index:4}
 .back-btn{all:unset;cursor:pointer;justify-self:start;font:600 12.5px ui-monospace,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:#9fd4ff;padding:2px 0}
 .back-btn:hover{color:#fff}
 .deep-title-row{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px 18px;max-width:100%}
 .deep-title-row h2{margin:0;font:650 clamp(26px,4vw,44px)/1.08 ui-sans-serif,system-ui;letter-spacing:-.03em;color:#fff;text-shadow:0 0 34px rgba(122,200,255,.45);overflow-wrap:anywhere}
 .deep-sub{margin:0;color:#c5d4f2;font-size:13.5px}

 .constellation-stage{position:relative;min-height:140px}
 .constellation-stage svg{position:fixed;inset:0}
 .constellation-backbone{fill:none;stroke-width:1.4;stroke-dasharray:4 4}
 .arc{fill:none;stroke:#ffd58a;stroke-width:1.8;stroke-dasharray:1 1;filter:drop-shadow(0 0 6px #ffb04a)}
 .arc.lower{stroke:#8fd4ff}
 .cf-arc{fill:none;stroke:#ff799d;stroke-width:1.6;stroke-dasharray:5 5;opacity:.85;filter:drop-shadow(0 0 6px #ff5b8b)}

 .star-station{position:fixed;transform:translate(-50%,-50%);width:40px;height:40px;border:0;background:none;cursor:pointer;padding:0;display:grid;place-items:center;z-index:4;transition:opacity .35s,transform .22s}
 .star-station.dim{opacity:.22}
 .star-gem{width:14px;height:14px;background:radial-gradient(circle,#fff 0,#bfe3ff 45%,#4b90d6 100%);clip-path:polygon(50% 0%,62% 38%,100% 50%,62% 62%,50% 100%,38% 62%,0% 50%,38% 38%);filter:drop-shadow(0 0 8px #8fd4ff);transition:transform .22s,filter .22s}
 .star-station.preference .star-gem{background:radial-gradient(circle,#fff 0,#ffc4df 45%,#d65b98 100%);filter:drop-shadow(0 0 8px #ff9ec7)}
 .star-station.gold .star-gem{background:radial-gradient(circle,#fff 0,#ffe6a8 45%,#d89228 100%);filter:drop-shadow(0 0 12px #ffd58a)}
 .star-station:hover .star-gem{transform:scale(1.45)}
 .star-station.on .star-gem{transform:scale(1.85);filter:drop-shadow(0 0 16px #fff) drop-shadow(0 0 28px #ffd58a)}
 .star-station.cf-origin::after{content:'';position:absolute;width:28px;height:28px;border-radius:50%;border:1.5px solid #ff85a8;box-shadow:0 0 16px #ff5b8b}
 .star-when{position:absolute;top:32px;white-space:nowrap;font:600 10.5px ui-monospace,Menlo,monospace;color:#dce8ff;background:rgba(5,8,20,.65);padding:1px 5px;border-radius:4px;pointer-events:none}

 /* Centered, Scrollable, Unclamped Reader Panel */
 .reader-stage{position:relative;z-index:6;width:min(780px,100%);margin:0 auto;align-self:end}
 .reader-panel{box-sizing:border-box;width:100%;max-height:min(42vh,340px);overflow-y:auto;padding:16px 20px;background:linear-gradient(180deg,rgba(7,11,28,.86),rgba(5,7,18,.94));border-top:1.5px solid rgba(155,205,255,.32);backdrop-filter:blur(18px);box-shadow:0 16px 50px rgba(0,0,0,.7);display:grid;gap:8px;scrollbar-width:thin}
 .eyebrow{margin:0;font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.15em;text-transform:uppercase;color:#ffd98a;overflow-wrap:anywhere}
 .headline{margin:0;font:600 18px/1.35 ui-sans-serif,system-ui;color:#fff}
 .memory-body{margin:0;color:#f7f9ff;font-size:clamp(15px,1.8vw,17.5px);line-height:1.55;overflow-wrap:anywhere;white-space:pre-wrap;user-select:text}
 .trigger-text{margin:0;color:#dce8ff;font-style:italic;overflow-wrap:anywhere}
 .why-line{margin:0;font-size:13px;color:#ffe2a8;line-height:1.45;overflow-wrap:anywhere}
 .cf-note{margin:0;font-size:13px;color:#ffb8cb;line-height:1.45}
 .cf-note b{color:#fff}
 .fine{margin:0;font-size:12.5px;color:#a8b8dc}
 .replay-scrub input{width:100%;accent-color:#ffd58a}
 .tools{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:2px}
 .tools button{all:unset;cursor:pointer;font:600 13px ui-sans-serif,system-ui;color:#cfe0ff;padding:2px 0;border-bottom:1.5px solid transparent;transition:color .18s,border-color .18s}
 .tools button:hover,.tools button:focus-visible{color:#fff;border-color:#8fd4ff}
 .tools button.on{color:#ffe29a;border-color:#ffd58a}
 .tools .talk{color:#fff;border-color:#ffd58a}
 .receipts{list-style:none;margin:4px 0 0;padding:0;display:grid;gap:4px;font:11.5px/1.45 ui-monospace,Menlo,monospace;color:#d0dcf5}
 .dir{font-weight:700;margin-right:6px}.dir.raise{color:#ffd58a}.dir.lower{color:#8fd4ff}.dir.undo{color:#9aa8c8;text-decoration:line-through}
 .more{margin-top:4px}

 @media (max-width:768px){
  .deep-view{padding:98px 12px 12px}
  .reader-panel{max-height:44vh;padding:14px 14px}
  .dock-divider{display:none}
  .hover-whisper{bottom:124px}
 }
</style>
