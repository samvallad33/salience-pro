<script lang="ts">
 // Your Universe — Calm Spatial Constellation Atlas & Deep-View Inspector.
 // In Atlas mode, constellations settle organically across four semantic sky sectors
 // (People top-left, Places top-right, Topics bottom-left, Things bottom-right) with
 // cursor-anchored zoom, two-finger touch pinch, whisper-quiet bridges, and a compact
 // 3-slot floating pill. Focusing any constellation enters a hushed 'person' sky with an
 // unbounded local-coordinate chronological ribbon and a 3-tier right-side Glass Inspector.
 import {untrack,tick,type Snippet} from 'svelte';
 import type {OwnerMemory} from './lib/desktop/runtime';
 import {identities,isHandle,type Change} from './lib/rsb';
 import {
  tally,layout,relaxPositions,events,sentence,learned,glow,chrono,memoryKind,
  month,moment,nameOf,kindOf,along,nearest,machine,balanced,topics,
  type SalienceEvent,type Xy,type Kind,
 } from './lib/universe';
 import {burst} from './lib/mind/flight';
 import {emit,mind,cache,memories as fetched} from './lib/mind/bus';
 import {owner} from './lib/desktop/runtime';
 import {persona} from './lib/persona.svelte';
 import {memoryVoice} from './lib/voice';
 import {motion as motionPrefs} from './lib/motion.svelte';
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

 // Activate 'person' when focused to hush unrelated sky noise; 'universe' in Atlas overview.
 $effect(()=>{
  const roomMode=focus?'person':'universe';
  untrack(()=>mind.engine?.setRoom(roomMode));
 });

 let W=$state(1200),H=$state(800);
 let stageW=$state(820),stageH=$state(360);
 let root:HTMLElement|undefined=$state();
 let timelineScroller:HTMLElement|undefined=$state();

 // ---------- Quiet Top Bar & Progressive Disclosure UI State ----------
 type KindFilter='all'|Kind;
 const KIND_PILLS:{id:KindFilter;label:string}[]=[
  {id:'all',label:'All'},
  {id:'person',label:'People'},
  {id:'place',label:'Places'},
  {id:'topic',label:'Topics'},
  {id:'thing',label:'Things'},
 ];
 let kindFilter=$state<KindFilter>('all');
 let searchQuery=$state('');
 let dismissedArcId=$state<string|null>(null);

 type DockMode='explore'|'drift'|'studio';
 let dockMode=$state<DockMode>('explore');
 let driftListOpen=$state(false);

 type InspectorTab='memory'|'why'|'whatif';
 let inspectorTab=$state<InspectorTab>('memory');
 let moreMenuOpen=$state(false);
 let receipts=$state(false);

 // ---------- Camera Pan / Cursor-Anchored Wheel Zoom / 2-Pointer Pinch ----------
 const MIN_ZOOM=0.65;
 const MAX_ZOOM=2.25;
 let panX=$state(0),panY=$state(0),zoom=$state(1);
 let panning=$state(false);
 let movedDuringPan=false;
 let clearMovedTimer:ReturnType<typeof setTimeout>|undefined;
 let hoveredTag=$state<string|null>(null);

 const isCameraMoved=$derived(Math.abs(panX)>1||Math.abs(panY)>1||Math.abs(zoom-1)>0.02);

 function clampPan(px:number,py:number,z:number):{x:number;y:number}{
  const maxX=W*0.45*z;
  const maxY=H*0.42*z;
  return {
   x:Math.max(-maxX,Math.min(maxX,px)),
   y:Math.max(-maxY,Math.min(maxY,py)),
  };
 }

 function resetCamera(){
  panX=0;panY=0;zoom=1;
 }

 // Sync camera state to the WebGPU engine and reset cleanly on unmount.
 $effect(()=>{
  void panX;void panY;void zoom;
  mind.engine?.setCamera?.(panX,panY,zoom);
 });

 const activePointers=new Map<number,{x:number;y:number;startX:number;startY:number}>();
 let panOrigin={x:0,y:0,px:0,py:0};
 let pinchPrev={midX:0,midY:0,dist:1};

 function measurePinch(){
  const pts=[...activePointers.values()];
  const rect=root?.getBoundingClientRect();
  const ox=rect?.left??0,oy=rect?.top??0;
  const midX=(pts[0].x+pts[1].x)*0.5-ox;
  const midY=(pts[0].y+pts[1].y)*0.5-oy;
  const dist=Math.max(12,Math.hypot(pts[1].x-pts[0].x,pts[1].y-pts[0].y));
  return {midX,midY,dist};
 }

 function onSkyDown(e:PointerEvent){
  // Always clear stale drag state on a fresh single-pointer gesture so clicks are never swallowed!
  if(activePointers.size===0){
   clearTimeout(clearMovedTimer);
   movedDuringPan=false;
  }
  const target=e.target as HTMLElement|null;
  if(moreMenuOpen&&!target?.closest('.more-wrap'))moreMenuOpen=false;
  if(focus)return;
  if(target?.closest('.universe-topbar,.atlas-dock-wrap,.empty-atlas,.filter-empty'))return;
  if(e.button!==0&&e.pointerType==='mouse')return;

  if(dockMode!=='explore'&&!target?.closest('.constellation-node')){
   dockMode='explore';
   driftListOpen=false;
  }

  activePointers.set(e.pointerId,{x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY});

  if(activePointers.size===1){
   panOrigin={x:e.clientX,y:e.clientY,px:panX,py:panY};
  }else if(activePointers.size===2){
   movedDuringPan=true;
   panning=true;
   pinchPrev=measurePinch();
  }

  const onMove=(ev:PointerEvent)=>{
   const rec=activePointers.get(ev.pointerId);
   if(!rec)return;
   rec.x=ev.clientX;rec.y=ev.clientY;

   if(activePointers.size>=2){
    movedDuringPan=true;
    panning=true;
    const cur=measurePinch();
    const nextZoom=Math.max(MIN_ZOOM,Math.min(MAX_ZOOM,zoom*(cur.dist/pinchPrev.dist)));
    const ratio=nextZoom/zoom;
    const cx=W*0.5,cy=H*0.5;
    const rawX=(cur.midX-cx)*(1-ratio)+panX*ratio+(cur.midX-pinchPrev.midX);
    const rawY=(cur.midY-cy)*(1-ratio)+panY*ratio+(cur.midY-pinchPrev.midY);
    const clamped=clampPan(rawX,rawY,nextZoom);
    zoom=nextZoom;panX=clamped.x;panY=clamped.y;
    pinchPrev=cur;
    return;
   }

   const dx=ev.clientX-panOrigin.x;
   const dy=ev.clientY-panOrigin.y;
   if(!movedDuringPan&&Math.hypot(ev.clientX-rec.startX,ev.clientY-rec.startY)>5){
    movedDuringPan=true;
    panning=true;
   }
   if(movedDuringPan){
    const clamped=clampPan(panOrigin.px+dx,panOrigin.py+dy,zoom);
    panX=clamped.x;panY=clamped.y;
   }
  };

  const onEnd=(ev:PointerEvent)=>{
   if(!activePointers.has(ev.pointerId))return;
   activePointers.delete(ev.pointerId);
   if(activePointers.size===1){
    const rem=[...activePointers.values()][0];
    panOrigin={x:rem.x,y:rem.y,px:panX,py:panY};
   }else if(activePointers.size===0){
    panning=false;
    removeEventListener('pointermove',onMove);
    removeEventListener('pointerup',onEnd);
    removeEventListener('pointercancel',onEnd);
    // Reset cleanly right after the current event turn so drag-end suppresses only its own synthetic click,
    // and never swallows the next constellation click!
    clearTimeout(clearMovedTimer);
    clearMovedTimer=setTimeout(()=>{movedDuringPan=false;},0);
   }
  };

  if(activePointers.size===1){
   addEventListener('pointermove',onMove);
   addEventListener('pointerup',onEnd);
   addEventListener('pointercancel',onEnd);
  }
 }

 function onSkyWheel(e:WheelEvent){
  if(focus||(e.target as HTMLElement)?.closest('.universe-topbar,.atlas-dock-wrap,.inspector-sheet'))return;
  e.preventDefault();
  const rect=root?.getBoundingClientRect();
  const mx=rect?e.clientX-rect.left:W*0.5;
  const my=rect?e.clientY-rect.top:H*0.5;
  const factor=Math.max(0.80,Math.min(1.25,Math.exp(-e.deltaY*(e.ctrlKey?0.0085:0.0018))));
  const nextZoom=Math.max(MIN_ZOOM,Math.min(MAX_ZOOM,zoom*factor));
  if(Math.abs(nextZoom-zoom)<1e-4)return;
  const ratio=nextZoom/zoom;
  const cx=W*0.5,cy=H*0.5;
  const rawX=(mx-cx)*(1-ratio)+panX*ratio;
  const rawY=(my-cy)*(1-ratio)+panY*ratio;
  const clamped=clampPan(rawX,rawY,nextZoom);
  zoom=nextZoom;panX=clamped.x;panY=clamped.y;
 }

 // ---------- #10 Orbit Drift Seismograph + #1 Kerr Singularity + #4 Counterfactual ----------
 let driftDays=$state(0);
 const driftReport=$derived(computeOrbitDrift(all,changes,driftDays));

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

 // ---------- Semantic 4-Sector Atlas + Drift Re-Relaxation ----------
 function hashTag(s:string):number{
  let h=2166136261;
  for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}
  return h>>>0;
 }

 // Combine explicit counts or derive full tag tally (identities + clean topics) from live memories.
 const allTagCounts=$derived.by(()=>{
  if(counts.length)return counts;
  const idCounts=tally(all);
  const seen=new Set(idCounts.map(t=>t.tag));
  const rawMap:Record<string,number>={};
  for(const m of all){
   if(machine(m))continue;
   for(const tg of new Set(m.tags)){
    if(!seen.has(tg))rawMap[tg]=(rawMap[tg]??0)+1;
   }
  }
  const extra=topics(rawMap);
  return [...idCounts,...extra].sort((a,b)=>b.count-a.count||a.tag.localeCompare(b.tag));
 });

 const searchNorm=$derived(searchQuery.trim().toLocaleLowerCase());
 const isFiltering=$derived(kindFilter!=='all'||searchNorm.length>0);

 const candidateTags=$derived.by(()=>{
  let pool=allTagCounts;
  if(kindFilter!=='all'){
   pool=pool.filter(t=>kindOf(t.tag)===kindFilter);
  }
  if(searchNorm){
   pool=pool.filter(t=>{
    if(nameOf(t.tag).toLocaleLowerCase().includes(searchNorm)||t.tag.toLocaleLowerCase().includes(searchNorm))return true;
    return all.some(m=>m.tags.includes(t.tag)&&m.content.toLocaleLowerCase().includes(searchNorm));
   });
  }
  if(!isFiltering&&pool.length>16){
   // Preserve balanced representation across People, Places, Topics, and Things in default Atlas view.
   const base=balanced(pool,{person:6,place:4,thing:3});
   const topTopics=pool.filter(t=>kindOf(t.tag)==='topic'&&!base.includes(t)).slice(0,3);
   const merged=[...base,...topTopics];
   for(const t of pool){
    if(merged.length>=16)break;
    if(!merged.includes(t))merged.push(t);
   }
   return merged;
  }
  return pool.slice(0,isFiltering?22:16);
 });

 const constellations=$derived.by(()=>{
  if(!candidateTags.length)return [];
  const raw=layout(candidateTags,candidateTags.length);
  const topPad=126;
  const botPad=96;
  const leftPad=Math.max(76,clearLeft>0?clearLeft+54:W*0.08);
  const rightPad=Math.max(76,W*0.08);
  const usableW=Math.max(200,W-leftPad-rightPad);
  const usableH=Math.max(180,H-topPad-botPad);
  const cx=leftPad+usableW*0.5;
  const cy=topPad+usableH*0.5;

  const mapped=raw.map(a=>{
   let x=leftPad+((a.x-56)/888)*usableW;
   let y=topPad+((a.y-52)/496)*usableH;
   const dr=driftReport.byAnchor.get(a.tag);
   const coldness=dr?.coldness??0;
   const drifting=Boolean(dr?.drifting);
   if(driftDays>0&&dr){
    const vx=x-cx,vy=y-cy;
    const len=Math.hypot(vx,vy)||1;
    const push=coldness*Math.min(usableW,usableH)*0.22;
    x+=vx/len*push;
    y+=vy/len*push;
   }
   return {
    ...a,
    x,
    y,
    aside:clearLeft>0&&x<clearLeft+16,
    coldness,
    drifting,
    daysSinceActive:dr?.daysSinceActive??0,
    retrievability:dr?.retrievability??1,
   };
  });

  // Re-relax in viewport pixel space (especially vital when driftDays > 0 pushes cold stars toward screen edges!).
  const relaxed=relaxPositions(mapped,{
   minX:Math.max(20,leftPad-36),
   maxX:Math.min(W-20,W-rightPad+36),
   minY:topPad-10,
   maxY:H-botPad+12,
   passes:driftDays>0?30:18,
   badgeChars:driftDays>0?9:undefined,
  });

  return relaxed.map(a=>{
   const mems=all.filter(m=>m.tags.includes(a.tag)).slice(0,6);
   const seed=hashTag(a.tag);
   const subStars=mems.map((m,idx)=>{
    const ang=((seed%360)*Math.PI/180)+idx*1.18+((idx%2)*0.35);
    const dist=22+(idx%3)*13+((seed>>(idx*3))&5);
    return {
     id:m.id,
     sx:a.x+Math.cos(ang)*dist,
     sy:a.y+Math.sin(ang)*dist*0.76,
     gold:changes.some(c=>c.direction==='raise'&&c.memoryId===m.id),
    };
   });
   const glyph=identityGlyph(a.tag);
   return {
    ...a,
    accent:a.drifting&&driftDays>0?'#9278ff':glyph.accent,
    soft:a.drifting&&driftDays>0?'rgba(146,120,255,0.42)':glyph.soft,
    subStars,
    preview:mems[0]?memoryVoice(mems[0],persona.user):'',
    memIds:mems.map(m=>m.id),
   };
  });
 });

 // Whisper-quiet cross-constellation bridges: top 16 strongest, 0.05 opacity at rest, illuminated ONLY on hover/focus!
 const skyBridges=$derived.by(()=>{
  const byTag=new Map(constellations.map(c=>[c.tag,c]));
  const pairMap=new Map<string,{key:string;x1:number;y1:number;x2:number;y2:number;tagA:string;tagB:string;gold:boolean;weight:number}>();
  for(const m of all){
   const ids=[...new Set(identities(m.tags).filter(tg=>byTag.has(tg)))];
   if(ids.length<2)continue;
   const memGold=changes.some(c=>c.direction==='raise'&&(c.memoryId===m.id||c.triggerId===m.id));
   for(let i=0;i<ids.length;i++){
    for(let j=i+1;j<ids.length;j++){
     const [t1,t2]=ids[i]<ids[j]?[ids[i],ids[j]]:[ids[j],ids[i]];
     const a=byTag.get(t1)!,b=byTag.get(t2)!;
     if(a.aside||b.aside)continue;
     const key=`${t1}|${t2}`;
     const prev=pairMap.get(key);
     if(prev){
      prev.weight+=1+(memGold?2:0);
      if(memGold)prev.gold=true;
     }else{
      pairMap.set(key,{
       key,x1:a.x,y1:a.y,x2:b.x,y2:b.y,
       tagA:t1,tagB:t2,gold:memGold,weight:1+(memGold?3:0),
      });
     }
    }
   }
  }
  return [...pairMap.values()]
   .sort((a,b)=>b.weight-a.weight||a.key.localeCompare(b.key))
   .slice(0,16);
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
  clearTimeout(clearMovedTimer);
  mind.engine?.setCamera?.(0,0,1);
  mind.engine?.setOrbitDriftDays(0);
  mind.engine?.setCounterfactualDim(null,null);
  mind.engine?.setCounterfactualDisabled([]);
  mind.engine?.setEmotionalPhase('liquid');
  mind.engine?.setKerrState({mass:0,radiusUv:0});
 });

 const hoveredConstellation=$derived(hoveredTag?constellations.find(c=>c.tag===hoveredTag)??null:null);
 const atlasControlMemory=$derived.by(()=>{
  const tag=hoveredTag;
  if(tag){
   const hit=all.find(m=>m.tags.includes(tag));
   if(hit)return hit;
  }
  return all[0]??null;
 });
 const atlasControlChange=$derived(
  atlasControlMemory
   ?changes.find(c=>c.memoryId===atlasControlMemory.id&&c.direction!=='undo')??changes.find(c=>c.memoryId===atlasControlMemory.id)??null
   :null
 );

 // ---------- Deep-View Unbounded Local Timeline & Greedy Label De-Collision ----------
 const focused=$derived(focus?all.filter(m=>m.tags.includes(focus!)):[]);
 const time=(m:OwnerMemory)=>moment({createdAt:m.createdAt,validFrom:m.validFrom??fetched.get(m.id)?.validFrom,importSource:m.importSource});

 const timelineLayout=$derived.by(()=>{
  const effW=Math.max(260,stageW);
  const effH=Math.max(150,stageH);
  const dated_=focused.filter(m=>time(m)!==null).sort((a,b)=>time(a)!-time(b)!||a.id.localeCompare(b.id));
  const rest=focused.filter(m=>time(m)===null).sort((a,b)=>a.id.localeCompare(b.id));
  const order=[...dated_,...rest]; // Unbounded: zero .slice(-20) truncation!
  const n=order.length;
  if(n===0){
   return {stations:[] as {id:string;t:number|null;x:number;y:number;u:number}[],canvasW:effW,canvasH:effH,midY:effH*0.52};
  }

  const padX=Math.max(52,Math.min(88,effW*0.09));
  const undatedReserve=rest.length>0?(dated_.length>0?64:0)+Math.max(0,rest.length-1)*60:0;
  const availDatedSpan=Math.max(120,effW-padX*2-undatedReserve);

  // Honest compressed temporal spacing: minimum readable star step + log-scaled day gap.
  const stepWeights:number[]=[0];
  for(let i=1;i<dated_.length;i++){
   const dtDays=Math.max(0,(time(dated_[i])!-time(dated_[i-1])!)/86_400_000);
   stepWeights.push(1+0.72*Math.min(5.5,Math.log1p(dtDays)));
  }
  const totalWeight=stepWeights.reduce((a,b)=>a+b,0);
  const minStepPx=58;
  const naturalDatedSpan=totalWeight*minStepPx;
  const datedSpan=dated_.length<=1?0:Math.max(availDatedSpan,naturalDatedSpan);

  const xs:number[]=[];
  let accWeight=0;
  for(let i=0;i<dated_.length;i++){
   accWeight+=stepWeights[i];
   if(dated_.length===1&&rest.length===0){
    xs.push(effW*0.5);
   }else if(dated_.length===1){
    xs.push(padX);
   }else{
    xs.push(padX+(accWeight/(totalWeight||1))*datedSpan);
   }
  }
  const lastDatedX=xs.length?xs[xs.length-1]:padX;
  for(let i=0;i<rest.length;i++){
   if(dated_.length===0&&rest.length===1){
    xs.push(effW*0.5);
   }else{
    xs.push((dated_.length>0?lastDatedX+72:padX)+i*60);
   }
  }

  const canvasW=Math.max(effW,Math.ceil((xs[xs.length-1]??effW*0.5)+padX));
  const midY=Math.max(66,Math.min(effH-58,effH*0.54));
  const archAmp=Math.min(38,Math.max(10,effH*0.16));
  const waves=canvasW>effW*1.25?Math.max(1,canvasW/Math.max(380,effW)):1;

  const stations=order.map((m,i)=>{
   const u=n<=1?0.5:i/(n-1);
   const x=xs[i];
   const wave=-Math.sin(u*Math.PI*waves)*(waves>1?archAmp*0.55:archAmp);
   const stagger=n>2?(i%2===0?-7:7):0;
   const y=Math.max(46,Math.min(effH-48,midY+wave+stagger));
   return {id:m.id,t:time(m),x,y,u};
  });

  return {stations,canvasW,canvasH:effH,midY};
 });

 const stations=$derived(timelineLayout.stations);
 const canvasW=$derived(timelineLayout.canvasW);
 const canvasH=$derived(timelineLayout.canvasH);
 const ARC_Y=$derived(timelineLayout.midY);

 const at=$derived(new Map(stations.map(p=>[p.id,p])));
 const total=$derived(allTagCounts.find(c=>c.tag===focus)?.count??focused.length);
 const chr=$derived(chrono(stations.map(p=>p.t)));
 const evs=$derived(events(changes));
 const shown=$derived(focus?evs.filter(e=>e.entity===focus||e.changes.some(c=>at.has(c.memoryId))):evs);
 const latestTopArc=$derived(shown.length&&shown[0].triggerId!==dismissedArcId?shown[0]:null);
 const current=$derived(replay?evs.find(e=>e.triggerId===replay)??null:null);
 const came=$derived(new Set(changes.filter(c=>c.direction==='raise').map(c=>c.memoryId)));
 const triggers=$derived(new Set(evs.map(e=>e.triggerId)));

 // Greedy interval de-collision so timeline date pills never overlap!
 const visibleDateIds=$derived.by(()=>{
  const visible=new Set<string>();
  if(!stations.length)return visible;
  const labels=stations.map((p,i)=>chr.label(p.t,i));
  const priorityOrder=stations.map((_,i)=>i).sort((a,b)=>{
   const rankOf=(idx:number)=>{
    const id=stations[idx].id;
    if(picked===id)return 0;
    if(idx===0||idx===stations.length-1)return 1;
    if(came.has(id)||triggers.has(id))return 2;
    return 3;
   };
   return rankOf(a)-rankOf(b)||a-b;
  });
  const occupied:[number,number][]=[];
  for(const idx of priorityOrder){
   const p=stations[idx];
   const halfW=Math.max(24,labels[idx].length*3.5+9);
   const lo=p.x-halfW-6;
   const hi=p.x+halfW+6;
   if(occupied.some(([a,b])=>lo<b&&hi>a))continue;
   occupied.push([lo,hi]);
   visible.add(p.id);
  }
  return visible;
 });

 function scrollStationIntoView(id:string,smooth=true){
  const scroller=timelineScroller;
  const pt=at.get(id);
  if(!scroller||!pt)return;
  const viewLeft=scroller.scrollLeft;
  const viewW=scroller.clientWidth||stageW;
  if(pt.x<viewLeft+72||pt.x>viewLeft+viewW-72){
   scroller.scrollTo({
    left:Math.max(0,pt.x-viewW*0.5),
    behavior:smooth&&!still?'smooth':'auto',
   });
  }
 }

 // Auto-select newest station when opening a constellation and center it in the scrollable ribbon.
 $effect(()=>{
  if(focus&&!picked&&stations.length>0){
   const targetId=current?(current.raised.find(id=>at.has(id))?? (at.has(current.triggerId)?current.triggerId:null)):null;
   const nextId=targetId??stations[stations.length-1].id;
   picked=nextId;
   void tick().then(()=>scrollStationIntoView(nextId,false));
  }
 });

 // If external `replay` prop arrives, surface the 'why' tab in the inspector cleanly.
 $effect(()=>{
  if(replay){
   untrack(()=>{inspectorTab='why';});
  }
 });

 const chosen=$derived(picked?lookup(picked)??null:null);
 const chosenIdx=$derived(picked?stations.findIndex(s=>s.id===picked):-1);
 const chosenChange=$derived(picked?changes.find(c=>c.memoryId===picked&&c.direction!=='undo')??changes.find(c=>c.memoryId===picked)??null:null);
 const first=$derived(stations.find(p=>p.t!==null)?.t??null);

 // Active salience event for the Inspector's "Why it came back" tab (either active replay, event touching chosen, or latest constellation arc).
 const inspectorEvent=$derived.by(():SalienceEvent|null=>{
  if(current)return current;
  if(chosen){
   const match=evs.find(e=>e.raised.includes(chosen.id)||e.lowered.includes(chosen.id)||e.triggerId===chosen.id);
   if(match)return match;
  }
  return shown[0]??null;
 });

 // Preview counterfactual impact for chosen memory so the "What if?" tab shows exact downstream counts immediately.
 const chosenRipplePreview=$derived(
  chosen
   ?(ripple&&ripple.originId===chosen.id?ripple:computeCounterfactualRipple(chosen.id,all,changes))
   :null
 );

 // ---------- Local-Coordinate Salience Replay Arc & Scrubber ----------
 const trig=$derived.by(():Xy|null=>{
  const ev=current;
  if(!ev)return null;
  const on=at.get(ev.triggerId);
  if(on)return {x:on.x,y:on.y};
  return {x:Math.min(canvasW-48,canvasW*0.88),y:ARC_Y};
 });
 const targets=$derived(current?current.changes.filter(c=>c.direction!=='undo'&&at.has(c.memoryId)):[]);
 const peak=$derived(Math.max(0,...targets.map(c=>Math.max(c.before??0,c.after??0))));
 const offPage=$derived(current?current.changes.filter(c=>c.direction!=='undo'&&!at.has(c.memoryId)).length:0);
 const track=$derived.by(():Xy[]=>{
  if(!current||!trig)return [];
  const xs=targets.map(c=>at.get(c.memoryId)!.x);
  const start=xs.length?Math.min(...xs,trig.x):Math.max(48,trig.x-140);
  const end=xs.length?Math.max(...xs,trig.x):trig.x;
  const trackY=Math.min(canvasH-20,ARC_Y+46);
  return [{x:start,y:trackY},{x:end,y:trackY}];
 });

 let t=$state(1);
 let reveal:number|undefined;
 function play(){
  cancelAnimationFrame(reveal??0);
  if(still){t=1;return;}
  t=0;
  const t0=performance.now();
  const step=(now:number)=>{
   const k=Math.min(1,(now-t0)/1700);
   t=k<0.5?4*k*k*k:1-(-2*k+2)**3/2;
   if(k<1){reveal=requestAnimationFrame(step);return;}
   const scrollerRect=timelineScroller?.getBoundingClientRect();
   const scrollLeft=timelineScroller?.scrollLeft??0;
   for(const c of targets){
    const p=at.get(c.memoryId);
    if(p&&c.direction==='raise'&&scrollerRect){
     const vx=scrollerRect.left+(p.x-scrollLeft);
     const vy=scrollerRect.top+p.y;
     if(vx>=scrollerRect.left&&vx<=scrollerRect.right){
      burst({x:vx,y:vy,r:16},'gold','big');
     }
    }
   }
   if(current)mind.engine?.flare(current.raised);
  };
  reveal=requestAnimationFrame(step);
 }
 function set(v:number){
  cancelAnimationFrame(reveal??0);
  t=Math.min(1,Math.max(0,v));
 }
 const forward=$derived(!!trig&&track.length===2&&trig.x>=track[1].x-0.5);
 const line=$derived(forward?track:[...track].reverse());
 const handle=$derived(line.length?along(line,t):null);

 function onStageTrackClick(ev:MouseEvent){
  if(!current||line.length<2||!timelineScroller)return;
  if((ev.target as HTMLElement)?.closest('button'))return;
  const rect=timelineScroller.getBoundingClientRect();
  const lx=ev.clientX-rect.left+timelineScroller.scrollLeft;
  const ly=ev.clientY-rect.top;
  if(Math.abs(ly-line[0].y)<=26){
   set(nearest(line,{x:lx,y:ly}));
  }
 }

 function resolveEventConstellation(e:SalienceEvent):string|null{
  if(e.entity&&!isHandle(e.entity))return e.entity;
  const mem=lookup(e.raised[0]??e.triggerId)??all.find(m=>e.raised.includes(m.id)||m.id===e.triggerId);
  if(!mem)return constellations[0]?.tag??null;
  const idTag=identities(mem.tags)[0]??mem.tags.find(tg=>!machine({tags:[tg]}));
  return idTag??constellations[0]?.tag??null;
 }

 function replayEvent(e:SalienceEvent){
  const targetFocus=focus&&(e.entity===focus||e.changes.some(c=>at.has(c.memoryId)))?focus:resolveEventConstellation(e);
  if(targetFocus&&focus!==targetFocus)focus=targetFocus;
  replay=e.triggerId;
  inspectorTab='why';
  receipts=false;
  moreMenuOpen=false;
  const focusMemId=e.raised[0]??e.lowered[0]??e.triggerId;
  if(focusMemId)picked=focusMemId;
  mind.engine?.flare([e.triggerId,...e.raised]);
  void tick().then(()=>{if(picked)scrollStationIntoView(picked,true);});
 }

 $effect(()=>{if(replay)untrack(play);});
 $effect(()=>()=>cancelAnimationFrame(reveal??0));

 function choose(tag:string){
  if(movedDuringPan)return;
  focus=tag;
  picked=null;
  replay=null;
  inspectorTab='memory';
  moreMenuOpen=false;
  receipts=false;
  counterfactualId=null;
  dockMode='explore';
  driftListOpen=false;
  mind.engine?.flare(all.filter(m=>m.tags.includes(tag)).map(m=>m.id));
 }

 function open(id:string){
  picked=id;
  moreMenuOpen=false;
  // If replay was open for an unrelated event, clear it; keep replay if this station belongs to it.
  if(current&&current.triggerId!==id&&!current.changes.some(c=>c.memoryId===id)){
   replay=null;
  }
  scrollStationIntoView(id,true);
 }

 function jumpEarliest(){
  if(!stations.length)return;
  const id=stations[0].id;
  picked=id;
  timelineScroller?.scrollTo({left:0,behavior:still?'auto':'smooth'});
 }

 function jumpLatest(){
  if(!stations.length)return;
  const id=stations[stations.length-1].id;
  picked=id;
  timelineScroller?.scrollTo({left:timelineScroller.scrollWidth,behavior:still?'auto':'smooth'});
 }

 function home(){
  focus=null;
  picked=null;
  replay=null;
  moreMenuOpen=false;
  receipts=false;
  counterfactualId=null;
 }

 function selectKindFilter(k:KindFilter){
  kindFilter=k;
  if(focus)home();
 }

 const lit=$derived.by(()=>{
  if(current)return new Set([current.triggerId,...current.changes.map(c=>c.memoryId)]);
  if(picked){
   const e=evs.find(x=>x.triggerId===picked||x.changes.some(c=>c.memoryId===picked));
   if(e)return new Set([e.triggerId,...e.changes.map(c=>c.memoryId)]);
  }
  return null;
 });

 const pickedWhy=$derived(
  inspectorEvent&&chosen
   ?inspectorEvent.changes.find(c=>c.memoryId===chosen.id)??null
   :null
 );

 const chosenDisplayTags=$derived.by(()=>{
  if(!chosen)return [] as string[];
  return chosen.tags.filter(tg=>!machine({tags:[tg]})&&!isHandle(tg)&&tg!=='companion'&&tg!=='imported');
 });

 const chosenLinkedEntities=$derived.by(()=>{
  if(!chosen)return [] as string[];
  return [...new Set(identities(chosen.tags))].filter(tg=>tg!==focus);
 });

 const arc=(a:Xy,b:Xy)=>{
  const mx=(a.x+b.x)*0.5;
  const lift=Math.min(72,26+Math.abs(a.x-b.x)*0.15);
  return `M${a.x} ${a.y} Q${mx} ${Math.max(18,Math.min(a.y,b.y)-lift)} ${b.x} ${b.y}`;
 };
 const said=(m:OwnerMemory)=>memoryVoice(m,persona.user);
 const excerpt=(m:OwnerMemory|undefined,n=64)=>{if(!m)return '';const s=said(m);return s.length>n?s.slice(0,n-1)+'…':s;};
 const who=(m:OwnerMemory)=>m.tags.includes('imported')?(m.source?.replace(/^Imported from /,'')??'Imported'):m.tags.includes('companion')?'Talk':m.source||'External AI';
 const days=(n:number|null)=>n===null?'—':n>=100?n.toFixed(0):n.toFixed(2);
 const fullDate=(ms:number|null)=>ms===null?'Undated':new Date(ms).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});

 function talkAbout(m:OwnerMemory){
  const ids=identities(m.tags).filter(tg=>kindOf(tg)==='person').map(nameOf);
  const q=ids.length?`Help me use this memory to do something thoughtful for ${ids[0]}: “${excerpt(m,160)}”`:`Help me use this memory: “${excerpt(m,160)}”`;
  emit('compose',q);
  emit('goto',{tab:'talk'});
 }

 function keys(ev:KeyboardEvent){
  if(ev.key!=='Escape'||ev.defaultPrevented||document.querySelector('.bringroom')||(ev.target as HTMLElement)?.closest?.('textarea,input'))return;
  if(moreMenuOpen)moreMenuOpen=false;
  else if(dockMode!=='explore'){dockMode='explore';driftListOpen=false;}
  else if(counterfactualId)counterfactualId=null;
  else if(replay)replay=null;
  else if(focus)home();
 }
</script>

<svelte:window onkeydown={keys}/>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class="cosmos" class:still class:paused class:panning bind:this={root} bind:clientWidth={W} bind:clientHeight={H}
 onpointerdown={onSkyDown} onwheel={onSkyWheel}
 aria-label={focus?`${nameOf(focus)} constellation`:'Celestial Atlas: your memory constellations'}>
 <div class="deep-aurora" aria-hidden="true"><i class="d1"></i><i class="d2"></i></div>

 <!-- ==================== QUIET 48PX TOP BAR ==================== -->
 <header class="universe-topbar" style:left={`${Math.max(12,clearLeft>0?clearLeft+12:16)}px`}>
  <div class="tb-left">
   {#if focus}
    <button type="button" class="tb-back" onclick={home}>← All constellations</button>
    <span class="tb-sep" aria-hidden="true"></span>
   {/if}
   <div class="tb-kinds" role="group" aria-label="Filter constellations by kind">
    {#each KIND_PILLS as kp (kp.id)}
     <button type="button" class="tb-pill" class:on={!focus&&kindFilter===kp.id}
      aria-pressed={!focus&&kindFilter===kp.id}
      onclick={()=>selectKindFilter(kp.id)}>{kp.label}</button>
    {/each}
   </div>
   <div class="tb-search">
    <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="6.8" cy="6.8" r="4.8"/><path d="M10.5 10.5L14 14"/></svg>
    <input type="search" bind:value={searchQuery} placeholder="Find star..." aria-label="Find star or memory"/>
    {#if searchQuery}
     <button type="button" class="tb-clear" aria-label="Clear search" onclick={()=>searchQuery=''}>×</button>
    {/if}
   </div>
  </div>

  {#if rail && latestTopArc && replay!==latestTopArc.triggerId}
   <div class="tb-arc-pill">
    <button type="button" class="tb-arc-play" onclick={()=>replayEvent(latestTopArc)} title={sentence(latestTopArc)}>
     <span class="spark" aria-hidden="true">✦</span>
     <span>Latest arc · Replay</span>
    </button>
    <button type="button" class="tb-arc-dismiss" aria-label="Dismiss latest salience arc" onclick={()=>{dismissedArcId=latestTopArc.triggerId;}}>×</button>
   </div>
  {/if}
 </header>

 {#if !focus}
  <!-- ==================== DIMENSION 1: 4-SECTOR SEMANTIC CONSTELLATION ATLAS ==================== -->
  <div class="sky-plane" style:transform={`translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`}>
   <!-- Subtle 4-sector compass watermarks so the spatial grammar quietly reveals itself -->
   {#if constellations.length > 0 && kindFilter === 'all' && !searchNorm}
    <div class="sector-watermarks" aria-hidden="true">
     <span class="sw tl">People</span>
     <span class="sw tr">Places</span>
     <span class="sw bl">Topics</span>
     <span class="sw br">Things</span>
    </div>
   {/if}

   <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
    <defs>
     <linearGradient id="bridge-cyan" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#7cd4ff" stop-opacity=".35"/>
      <stop offset="50%" stop-color="#c4ebff" stop-opacity=".95"/>
      <stop offset="100%" stop-color="#7cd4ff" stop-opacity=".35"/>
     </linearGradient>
     <linearGradient id="bridge-gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffd58a" stop-opacity=".42"/>
      <stop offset="50%" stop-color="#fff2cc" stop-opacity="1"/>
      <stop offset="100%" stop-color="#ffd58a" stop-opacity=".42"/>
     </linearGradient>
    </defs>

    <!-- Whisper-quiet cross-constellation bridges (max 16 strongest, 0.05 at rest, illuminated ONLY on hover) -->
    {#each skyBridges as br (br.key)}
     {@const hi=hoveredTag!==null&&(hoveredTag===br.tagA||hoveredTag===br.tagB)}
     <line class="sky-bridge" class:gold={br.gold} class:hi class:muted={hoveredTag!==null&&!hi}
      x1={br.x1} y1={br.y1} x2={br.x2} y2={br.y2}
      stroke={br.gold?'url(#bridge-gold)':'url(#bridge-cyan)'}/>
    {/each}

    <!-- Per-constellation satellite sub-star geometry -->
    {#each constellations as c (c.tag)}
     {#if !c.aside && c.subStars.length}
      {@const hi=hoveredTag===c.tag}
      <g class="constellation-lines" class:hi class:hushed={hoveredTag!==null&&!hi}>
       {#each c.subStars as s,si (s.id)}
        <line x1={si===0?c.x:c.subStars[si-1].sx} y1={si===0?c.y:c.subStars[si-1].sy} x2={s.sx} y2={s.sy}/>
        {#if si===c.subStars.length-1 && c.subStars.length>=3}
         <line class="close-poly" x1={s.sx} y1={s.sy} x2={c.x} y2={c.y}/>
        {/if}
        <circle class="sub-star" class:gold={s.gold} cx={s.sx} cy={s.sy} r={hi?3.1:2.0}/>
       {/each}
      </g>
     {/if}
    {/each}
   </svg>

   {#each constellations as c (c.tag)}
    <button type="button" class="constellation-node {c.kind}"
     class:aside={c.aside}
     class:drifting={c.drifting&&driftDays>0}
     class:hi={hoveredTag===c.tag}
     class:hushed={hoveredTag!==null&&hoveredTag!==c.tag}
     tabindex={c.aside?-1:0} aria-hidden={c.aside}
     style:left={`${c.x}px`} style:top={`${c.y}px`}
     style:--c-accent={c.accent} style:--c-soft={c.soft}
     onpointerenter={()=>{hoveredTag=c.tag;if(c.memIds.length)mind.engine?.flare(c.memIds);}}
     onpointerleave={()=>{if(hoveredTag===c.tag)hoveredTag=null;}}
     onfocus={()=>{hoveredTag=c.tag;if(c.memIds.length)mind.engine?.flare(c.memIds);}}
     onblur={()=>{if(hoveredTag===c.tag)hoveredTag=null;}}
     onclick={()=>choose(c.tag)}
     aria-label={`${c.name}, ${c.kind}, ${c.count} ${c.count===1?'memory':'memories'}`}>
     <span class="alpha-star" aria-hidden="true"><i></i></span>
     <span class="c-label">
      <span class="c-name">{c.name}</span>
      <span class="c-count">{driftDays>0?`${Math.round(c.retrievability*100)}% · ${c.daysSinceActive}d`:`${c.count}★`}</span>
     </span>
    </button>
   {/each}
  </div>

  {#if !allTagCounts.length && !all.length}
   <div class="empty-atlas">
    <p class="empty-eyebrow">✦ UNCHARTED DEEP SPACE</p>
    <h2>Your constellations form as you talk.</h2>
    <p>Every person, place, and passion you share with Stara ignites its own star cluster here—or step into a demo life in Talk to explore a full galaxy right now.</p>
    <button type="button" class="empty-cta" onclick={()=>emit('goto',{tab:'talk'})}>Return to Talk →</button>
   </div>
  {:else if !constellations.length && isFiltering}
   <div class="filter-empty" role="status">
    <p>No constellations match {searchNorm?`“${searchQuery.trim()}”`:KIND_PILLS.find(p=>p.id===kindFilter)?.label??'this filter'}.</p>
    <button type="button" onclick={()=>{kindFilter='all';searchQuery='';}}>Show all constellations</button>
   </div>
  {/if}

  <!-- Non-overlapping hover whisper: sits cleanly above the compact pill in Explore mode, or under Top Bar if a popover is open -->
  {#if hoveredConstellation && hoveredConstellation.preview}
   <div class="sky-whisper" class:top={dockMode!=='explore'} aria-live="polite">
    <span class="sw-tag">✦ {hoveredConstellation.name}</span>
    <span class="sw-quote">“{hoveredConstellation.preview.length>112?hoveredConstellation.preview.slice(0,111)+'…':hoveredConstellation.preview}”</span>
   </div>
  {/if}

  <!-- ==================== COMPACT 3-SLOT FLOATING PILL + POPOVERS ==================== -->
  <div class="atlas-dock-wrap" style:left={clearLeft>0?`calc(50% + ${Math.round(clearLeft*0.5)}px)`:'50%'}>
   {#if dockMode==='drift'}
    <div class="dock-popover drift-popover" role="dialog" aria-label="Time Drift controls">
     <div class="drift-row">
      <span class="pop-lbl">FSRS-6 Drift</span>
      <input type="range" min="0" max="180" step="5" bind:value={driftDays} aria-label="Scrub FSRS-6 orbit drift forward in days"/>
      <span class="drift-readout">{driftDays===0?'Now':`+${driftDays}d`}</span>
      <div class="drift-chips">
       <button type="button" class:on={driftDays===0} onclick={()=>{driftDays=0;driftListOpen=false;}}>Today</button>
       <button type="button" class:on={driftDays===45} onclick={()=>driftDays=45}>+45d</button>
       <button type="button" class:on={driftDays===90} onclick={()=>driftDays=90}>+90d</button>
      </div>
      {#if driftDays>0 && driftReport.driftingAnchors.length}
       <button type="button" class="drifting-pill" class:open={driftListOpen}
        aria-expanded={driftListOpen}
        onclick={()=>driftListOpen=!driftListOpen}>
        {driftReport.driftingAnchors.length} drifting <span aria-hidden="true">{driftListOpen?'▴':'▾'}</span>
       </button>
      {/if}
     </div>

     {#if driftListOpen && driftDays>0 && driftReport.driftingAnchors.length}
      <div class="drifting-list">
       {#each driftReport.driftingAnchors.slice(0,8) as da (da.tag)}
        <button type="button" class="drift-star-chip" onclick={()=>choose(da.tag)}>
         <span>{da.name}</span>
         <em>{Math.round(da.retrievability*100)}%</em>
        </button>
       {/each}
      </div>
     {/if}
    </div>
   {:else if dockMode==='studio'}
    <div class="dock-popover studio-popover" role="dialog" aria-label="Celestial Studio">
     <div class="studio-actions">
      <button type="button" class="studio-btn gold" onclick={()=>{dockMode='explore';emit('beliefTree',null);}}>
       <span>✦ Belief tree</span>
       <small>3D conviction lineage</small>
      </button>
      <button type="button" class="studio-btn sapphire" onclick={()=>{dockMode='explore';emit('capsules',true);}}>
       <span>✦ Seal a star</span>
       <small>Event-locked time capsule</small>
      </button>
      {#if isCameraMoved}
       <button type="button" class="studio-btn" onclick={()=>{resetCamera();dockMode='explore';}}>
        <span>⊹ Recenter sky</span>
        <small>Reset pan &amp; zoom</small>
       </button>
      {/if}
     </div>
     {#if controls && atlasControlMemory}
      <div class="studio-snippet">
       {@render controls(atlasControlMemory,atlasControlChange)}
      </div>
     {/if}
    </div>
   {/if}

   <nav class="floating-pill" aria-label="Atlas mode controls">
    <button type="button" class="pill-slot" class:on={dockMode==='explore'}
     onclick={()=>{dockMode='explore';driftListOpen=false;}}>
     Explore
    </button>
    <button type="button" class="pill-slot" class:on={dockMode==='drift'} class:active-metric={driftDays>0&&dockMode!=='drift'}
     aria-expanded={dockMode==='drift'}
     onclick={()=>{dockMode=dockMode==='drift'?'explore':'drift';}}>
     Time Drift{#if driftDays>0}<span class="pill-badge">+{driftDays}d</span>{/if}
    </button>
    <button type="button" class="pill-slot" class:on={dockMode==='studio'}
     aria-expanded={dockMode==='studio'}
     onclick={()=>{dockMode=dockMode==='studio'?'explore':'studio';driftListOpen=false;}}>
     + Studio
    </button>
   </nav>
  </div>

 {:else}
  <!-- ==================== STEP 2: DEEP-VIEW + UNBOUNDED LOCAL TIMELINE + GLASS INSPECTOR ==================== -->
  <div class="deep-workspace" style:left={`${Math.max(0,clearLeft)}px`}>
   <div class="deep-main">
    <div class="deep-header">
     <div class="deep-title-group">
      <span class="kind-eyebrow {kindOf(focus)}">{kindOf(focus)} constellation</span>
      <div class="deep-title-row">
       <h2>{nameOf(focus)}</h2>
       <p class="deep-sub">
        {total.toLocaleString()} {total===1?'memory star':'memory stars'}
        {chr.caption?` · ${chr.caption}`:first?` · since ${month(first)}`:''}
        {shown.length?` · ${shown.length} salience ${shown.length===1?'arc':'arcs'}`:''}
        {loading?' · syncing…':''}
       </p>
      </div>
     </div>

     {#if focused.length > 14}
      <div class="timeline-jump" role="group" aria-label="Timeline navigation">
       <span class="jump-count">All {stations.length} stars</span>
       <button type="button" onclick={jumpEarliest} title="Jump to earliest memory">⇤ Earliest</button>
       <button type="button" onclick={jumpLatest} title="Jump to latest memory">Latest ⇥</button>
      </div>
     {/if}
    </div>

    <!-- Local-coordinate constellation stage (position: absolute; inset: 0 — zero fixed-viewport collisions!) -->
    <div class="constellation-stage" bind:clientWidth={stageW} bind:clientHeight={stageH}>
     <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
     <div class="timeline-scroll" bind:this={timelineScroller} onclick={onStageTrackClick}>
      <div class="timeline-canvas" style:width={`${canvasW}px`} style:height={`${canvasH}px`}>
       <svg viewBox={`0 0 ${canvasW} ${canvasH}`} aria-hidden="true">
        <defs>
         <radialGradient id="u-gold">
          <stop offset="0" stop-color="#fff3d6" stop-opacity=".95"/>
          <stop offset=".4" stop-color="#ffd58a" stop-opacity=".48"/>
          <stop offset="1" stop-color="#ffb04a" stop-opacity="0"/>
         </radialGradient>
         <linearGradient id="constellation-thread" x1="0" x2="1">
          <stop offset="0%" stop-color="#7ac8ff" stop-opacity=".18"/>
          <stop offset="50%" stop-color="#d5e9ff" stop-opacity=".55"/>
          <stop offset="100%" stop-color="#7ac8ff" stop-opacity=".18"/>
         </linearGradient>
        </defs>

        {#if stations.length > 1}
         <polyline class="constellation-backbone"
          points={stations.map(p=>`${p.x},${p.y}`).join(' ')}
          stroke="url(#constellation-thread)"/>
        {/if}

        {#if current && trig}
         {#each targets as c (c.memoryId)}
          {@const p=at.get(c.memoryId)!}
          {@const g=glow(c.before,c.after,t,peak)}
          <path class="arc" class:lower={c.direction==='lower'} d={arc(trig,p)} pathLength="1" style:stroke-dashoffset={1-t}/>
          <circle class="halo" cx={p.x} cy={p.y} r={g.r} opacity={g.o} fill="url(#u-gold)"/>
         {/each}
         <circle class="spark" cx={trig.x} cy={trig.y} r={9+11*t} opacity={0.35+0.65*t} fill="url(#u-gold)"/>
         {#if handle && track.length===2}
          <line class="stage-scrub-rail" x1={track[0].x} y1={track[0].y} x2={track[1].x} y2={track[1].y}/>
          <circle class="stage-scrub-handle" cx={handle.x} cy={handle.y} r="4.5"/>
         {/if}
        {/if}

        {#if ripple}
         {#each ripple.edges as edge (edge.from+':'+edge.to+':'+edge.kind)}
          {@const pf=at.get(edge.from)}
          {@const pt=at.get(edge.to)}
          {#if pf && pt}
           <path class="cf-arc" d={arc(pf,pt)}/>
          {/if}
         {/each}
        {/if}
       </svg>

       {#each stations as p,i (p.id)}
        {@const m=lookup(p.id)}
        {@const searchMiss=searchNorm.length>0&&m!==undefined&&!said(m).toLocaleLowerCase().includes(searchNorm)&&!m.tags.some(tg=>tg.toLocaleLowerCase().includes(searchNorm))}
        {@const showDate=visibleDateIds.has(p.id)}
        <button type="button" class="star-station {m?memoryKind(m):'neutral'}"
         class:gold={came.has(p.id)}
         class:trigger={triggers.has(p.id)}
         class:on={picked===p.id}
         class:dim={(!!lit&&!lit.has(p.id))||(!!ripple&&ripple.affectedIds.has(p.id))||searchMiss}
         class:cf-origin={ripple?.originId===p.id}
         style:left={`${p.x}px`} style:top={`${p.y}px`}
         onclick={()=>open(p.id)}
         aria-pressed={picked===p.id}
         aria-label={`${excerpt(m,80)||'Memory star'}. ${chr.label(p.t,i)}`}>
         <span class="star-gem" aria-hidden="true"></span>
         <span class="star-when" class:auto-hidden={!showDate}>{chr.label(p.t,i)}</span>
        </button>
       {/each}
      </div>
     </div>
    </div>
   </div>

   <!-- ==================== SLEEK RIGHT-SIDE GLASS INSPECTOR (380PX DESKTOP / BOTTOM SHEET MOBILE) ==================== -->
   <aside class="inspector-sheet" aria-label="Memory star inspector">
    {#if chosen}
     <!-- Tier 1: Header (Date, Voice/Origin Badge, Quiet ⋯ Actions, Quote) -->
     <div class="ins-header">
      <div class="ins-meta-row">
       <div class="ins-badges">
        <span class="ins-date">{fullDate(time(chosen))}</span>
        <span class="ins-origin">{who(chosen)}</span>
        {#if came.has(chosen.id)}
         <span class="ins-came">✦ Came back</span>
        {/if}
       </div>

       <div class="more-wrap">
        <button type="button" class="more-btn" aria-label="More memory actions" aria-expanded={moreMenuOpen}
         onclick={()=>moreMenuOpen=!moreMenuOpen}>⋯</button>
        {#if moreMenuOpen}
         <div class="more-menu" role="menu">
          <button type="button" role="menuitem" onclick={()=>{moreMenuOpen=false;emit('beliefTree',focus);}}>
           ✦ Belief tree
          </button>
          <button type="button" role="menuitem" onclick={()=>{moreMenuOpen=false;emit('proofOfCare',chosen);}}>
           ✦ Proof-of-care
          </button>
          {#if controls}
           <div class="more-custom">
            {@render controls(chosen,chosenChange)}
           </div>
          {/if}
         </div>
        {/if}
       </div>
      </div>

      <p class="ins-quote" id="ins-memory-quote">{said(chosen)}</p>

      <!-- Tier 2: Primary CTA -->
      <button type="button" class="ins-primary-cta" onclick={()=>talkAbout(chosen)}>
       <span>Talk about this</span>
       <span aria-hidden="true">→</span>
      </button>
     </div>

     <!-- Tier 3: Mutually Exclusive Mode Tabs -->
     <div class="ins-tabs" role="tablist" aria-label="Memory details">
      <button type="button" role="tab" class="ins-tab" class:on={inspectorTab==='memory'}
       aria-selected={inspectorTab==='memory'}
       onclick={()=>{inspectorTab='memory';}}>
       Memory
      </button>
      <button type="button" role="tab" class="ins-tab" class:on={inspectorTab==='why'}
       aria-selected={inspectorTab==='why'}
       onclick={()=>{
        inspectorTab='why';
        if(inspectorEvent&&replay!==inspectorEvent.triggerId){
         replay=inspectorEvent.triggerId;
        }
       }}>
       Why it came back{#if inspectorEvent}<span class="tab-dot" aria-hidden="true"></span>{/if}
      </button>
      <button type="button" role="tab" class="ins-tab" class:on={inspectorTab==='whatif'}
       aria-selected={inspectorTab==='whatif'}
       onclick={()=>{inspectorTab='whatif';}}>
       What if?{#if counterfactualId===chosen.id}<span class="tab-dot rose" aria-hidden="true"></span>{/if}
      </button>
     </div>

     <div class="ins-body" role="tabpanel">
      {#if inspectorTab==='memory'}
       <div class="ins-section">
        <div class="stat-grid">
         <div class="stat-cell">
          <span class="stat-lbl">Retention</span>
          <span class="stat-val">{Math.round(Math.max(0,Math.min(1,chosen.retentionStrength))*100)}%</span>
         </div>
         <div class="stat-cell">
          <span class="stat-lbl">Kind</span>
          <span class="stat-val cap">{memoryKind(chosen)}</span>
         </div>
         <div class="stat-cell">
          <span class="stat-lbl">Position</span>
          <span class="stat-val">{chosenIdx>=0?`${chosenIdx+1} / ${stations.length}`:'—'}</span>
         </div>
        </div>
       </div>

       {#if chosenLinkedEntities.length}
        <div class="ins-section">
         <p class="sec-title">Linked people &amp; places</p>
         <div class="chip-wrap">
          {#each chosenLinkedEntities as tg (tg)}
           <button type="button" class="entity-link-chip {kindOf(tg)}" onclick={()=>choose(tg)}>
            <span>{nameOf(tg)}</span>
            <span aria-hidden="true">↗</span>
           </button>
          {/each}
         </div>
        </div>
       {/if}

       {#if chosenDisplayTags.length}
        <div class="ins-section">
         <p class="sec-title">Tags</p>
         <div class="chip-wrap">
          {#each chosenDisplayTags as tg (tg)}
           <button type="button" class="tag-chip" onclick={()=>{if(tg!==focus&&allTagCounts.some(x=>x.tag===tg))choose(tg);}}>
            {nameOf(tg)}
           </button>
          {/each}
         </div>
        </div>
       {/if}

      {:else if inspectorTab==='why'}
       {#if inspectorEvent}
        <div class="ins-section">
         <p class="why-eyebrow">
          {born===inspectorEvent.triggerId?'✦ JUST CAME BACK':'✦ SALIENCE BACKFILL'}
          {inspectorEvent.at?` · ${fullDate(inspectorEvent.at)}`:''}
         </p>
         <p class="why-headline">{learned(inspectorEvent)}</p>
         {#if lookup(inspectorEvent.triggerId)}
          <p class="why-trigger">“{excerpt(lookup(inspectorEvent.triggerId),140)}”</p>
         {/if}
         {#if pickedWhy}
          <p class="why-delta">
           <span>{__WEB__?(pickedWhy.reason||`Shared ${nameOf(pickedWhy.entity)}`):`Both name ${nameOf(pickedWhy.entity)}`}</span>
           <strong>{days(pickedWhy.before)} → {days(pickedWhy.after)} {__WEB__?'importance':'days'}</strong>
          </p>
         {/if}
         {#if offPage>0}
          <p class="fine-note">{offPage} more {offPage===1?'memory':'memories'} in another constellation.</p>
         {/if}
        </div>

        <div class="ins-section">
         <div class="scrubber-box">
          <div class="scrubber-top">
           <span class="sec-title">Salience replay</span>
           <span class="scrub-pct">{Math.round(t*100)}%</span>
          </div>
          <input type="range" min="0" max="100" value={Math.round(t*100)}
           oninput={(e)=>{
            if(replay!==inspectorEvent.triggerId)replay=inspectorEvent.triggerId;
            set(Number((e.currentTarget as HTMLInputElement).value)/100);
           }}
           aria-label="Scrub salience replay from before to after"/>
          <div class="replay-bar">
           <button type="button" class:on={t<0.02} onclick={()=>{if(replay!==inspectorEvent.triggerId)replay=inspectorEvent.triggerId;set(0);}}>Before</button>
           <button type="button" class:on={t>0.98} onclick={()=>{if(replay!==inspectorEvent.triggerId)replay=inspectorEvent.triggerId;set(1);}}>After</button>
           <button type="button" onclick={()=>{if(replay!==inspectorEvent.triggerId)replay=inspectorEvent.triggerId;else play();}}>↻ Replay</button>
           <button type="button" class:on={receipts} aria-expanded={receipts} onclick={()=>receipts=!receipts}>
            Receipts ({inspectorEvent.changes.length})
           </button>
          </div>
         </div>
        </div>

        {#if receipts}
         <ul class="receipt-list">
          {#each inspectorEvent.changes as c (c.receiptId??`${c.memoryId}:${c.direction}`)}
           <li>
            <button type="button" class="receipt-row" onclick={()=>{if(at.has(c.memoryId))open(c.memoryId);}}>
             <span class="dir {c.direction}">{c.direction==='raise'?'raised':c.direction==='lower'?'lowered':'undone'}</span>
             <span class="r-text">{excerpt(lookup(c.memoryId),52)||c.memoryId}</span>
             <span class="r-meta">{days(c.before)} → {days(c.after)} · {c.receiptId??'unsealed'}</span>
            </button>
           </li>
          {/each}
         </ul>
        {/if}

        {#if shown.length > 1}
         <div class="ins-section">
          <p class="sec-title">Arcs in {nameOf(focus)}</p>
          <div class="chip-wrap">
           {#each shown.slice(0,5) as ev,idx (ev.triggerId)}
            <button type="button" class="tag-chip" class:on={inspectorEvent.triggerId===ev.triggerId}
             onclick={()=>{replay=ev.triggerId;receipts=false;}}>
             Arc {idx+1}{ev.at?` · ${new Date(ev.at).toLocaleDateString(undefined,{month:'short',day:'numeric'})}`:''}
            </button>
           {/each}
          </div>
         </div>
        {/if}
       {:else}
        <p class="calm-empty">
         No Backfill arc has resurfaced this memory yet. When a new conversation connects back to {nameOf(focus)}, its trigger and cryptographic receipt appear here.
        </p>
       {/if}

      {:else if inspectorTab==='whatif'}
       {@const cfActive=counterfactualId===chosen.id}
       {@const preview=chosenRipplePreview}
       <div class="ins-section">
        <p class="whatif-desc">
         Test causal gravity: temporarily silence this moment to see which downstream memories and Physarum pathways depend on it.
        </p>
        <button type="button" class="whatif-toggle" class:active={cfActive}
         onclick={()=>toggleCounterfactual(chosen.id)}>
         {cfActive?'✦ Restore timeline':'◌ Simulate: What if this never happened?'}
        </button>
       </div>

       {#if preview}
        <div class="ins-section">
         <div class="stat-grid two">
          <div class="stat-cell">
           <span class="stat-lbl">Affected memories</span>
           <span class="stat-val rose">{preview.downstreamCount}</span>
          </div>
          <div class="stat-cell">
           <span class="stat-lbl">Timeline state</span>
           <span class="stat-val">{cfActive?'Dimmed in sky':'Intact'}</span>
          </div>
         </div>
         {#if preview.affectedEntities.length}
          <p class="sec-title" style="margin-top:10px">Ripples across</p>
          <div class="chip-wrap">
           {#each preview.affectedEntities as ent (ent)}
            <span class="tag-chip">{ent}</span>
           {/each}
          </div>
         {/if}
         {#if preview.downstreamCount===0}
          <p class="fine-note" style="margin-top:8px">This is a leaf moment—no newer memories depend on it yet.</p>
         {/if}
        </div>
       {/if}
      {/if}
     </div>

    {:else if current}
     <!-- Fallback when replaying an external trigger before any station memory resolves -->
     <div class="ins-header">
      <p class="why-eyebrow">✦ SALIENCE REPLAY</p>
      <p class="ins-quote">{learned(current)}</p>
      <div class="replay-bar">
       <button type="button" class:on={t<0.02} onclick={()=>set(0)}>Before</button>
       <button type="button" class:on={t>0.98} onclick={()=>set(1)}>After</button>
       <button type="button" onclick={play}>↻ Replay</button>
       <button type="button" onclick={()=>{replay=null;if(stations.length)picked=stations[stations.length-1].id;}}>Done</button>
      </div>
     </div>
    {:else}
     <div class="ins-header">
      <p class="calm-empty">Select any star along the ribbon to inspect its story, salience arcs, and causal ripples.</p>
     </div>
    {/if}
   </aside>
  </div>
 {/if}
</section>

<style>
 .cosmos{position:fixed;inset:0;z-index:2;overflow:hidden;color:#e8e6f4;font:15px/1.55 ui-sans-serif,system-ui,-apple-system,sans-serif;touch-action:none}
 .cosmos.panning{cursor:grabbing;user-select:none}
 .deep-aurora{position:absolute;inset:-12%;pointer-events:none;z-index:0;filter:blur(72px);opacity:.44;mix-blend-mode:screen}
 .deep-aurora i{position:absolute;border-radius:50%}
 .deep-aurora .d1{left:8%;top:12%;width:56%;height:48%;background:radial-gradient(closest-side,rgba(45,140,225,.34),transparent);animation:aurA 44s ease-in-out infinite alternate}
 .deep-aurora .d2{right:6%;bottom:14%;width:52%;height:46%;background:radial-gradient(closest-side,rgba(125,95,245,.30),transparent);animation:aurB 50s ease-in-out infinite alternate}
 @keyframes aurA{to{transform:translate(7%,5%) scale(1.1)}}
 @keyframes aurB{to{transform:translate(-7%,-5%) scale(1.12)}}
 .still .deep-aurora i,.paused .deep-aurora i{animation:none}

 /* ==================== QUIET 48PX TOP BAR ==================== */
 .universe-topbar{position:fixed;top:58px;right:16px;height:48px;z-index:8;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0 12px;border-radius:14px;background:linear-gradient(180deg,rgba(10,8,22,.72),rgba(7,6,16,.82));border:1px solid rgba(180,140,255,.18);backdrop-filter:blur(18px) saturate(1.3);box-shadow:0 8px 28px rgba(0,0,0,.42);box-sizing:border-box}
 .tb-left{display:flex;align-items:center;gap:8px;min-width:0;flex:1;overflow-x:auto;scrollbar-width:none}
 .tb-left::-webkit-scrollbar{display:none}
 .tb-back{all:unset;cursor:pointer;flex:none;display:inline-flex;align-items:center;padding:5px 10px;border-radius:999px;font:600 12px ui-sans-serif,system-ui;color:#d9c6ff;background:rgba(180,140,255,.12);border:1px solid rgba(180,140,255,.26);white-space:nowrap;transition:color .18s,background .18s}
 .tb-back:hover,.tb-back:focus-visible{color:#fff;background:rgba(180,140,255,.22)}
 .tb-sep{flex:none;width:1px;height:18px;background:rgba(255,255,255,.14)}

 .tb-kinds{display:flex;align-items:center;gap:2px;flex:none}
 .tb-pill{all:unset;cursor:pointer;padding:5px 10px;border-radius:999px;font:550 12px ui-sans-serif,system-ui;color:#a8a2c4;white-space:nowrap;transition:color .18s,background .18s}
 .tb-pill:hover,.tb-pill:focus-visible{color:#f0ecff}
 .tb-pill.on{color:#fff;background:rgba(180,140,255,.20);text-shadow:0 0 12px rgba(198,154,255,.5)}

 .tb-search{display:flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:rgba(255,255,255,.04);border:1px solid rgba(180,140,255,.16);min-width:136px;max-width:200px;flex:0 1 180px;transition:border-color .2s,background .2s}
 .tb-search:focus-within{border-color:rgba(203,176,255,.52);background:rgba(16,11,32,.85)}
 .tb-search svg{flex:none;width:13px;height:13px;fill:none;stroke:#968eb8;stroke-width:1.6;stroke-linecap:round}
 .tb-search input{all:unset;width:100%;min-width:0;font:12.5px ui-sans-serif,system-ui;color:#f4f0ff}
 .tb-search input::placeholder{color:#7f789e}
 .tb-search input::-webkit-search-cancel-button{display:none}
 .tb-clear{all:unset;cursor:pointer;color:#a8a0c8;font-size:15px;line-height:1;padding:0 2px}
 .tb-clear:hover{color:#fff}

 .tb-arc-pill{flex:none;display:inline-flex;align-items:center;gap:2px;padding:3px 6px 3px 10px;border-radius:999px;background:rgba(255,213,138,.10);border:1px solid rgba(255,213,138,.32)}
 .tb-arc-play{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;font:600 11.5px ui-sans-serif,system-ui;color:#ffe4ad;white-space:nowrap}
 .tb-arc-play:hover,.tb-arc-play:focus-visible{color:#fff6de;text-shadow:0 0 10px rgba(255,201,90,.6)}
 .tb-arc-play .spark{color:#ffd58a;font-size:11px}
 .tb-arc-dismiss{all:unset;cursor:pointer;padding:0 4px;font-size:14px;line-height:1;color:#cbb78b}
 .tb-arc-dismiss:hover,.tb-arc-dismiss:focus-visible{color:#fff}

 /* ==================== DIMENSION 1: 4-SECTOR ATLAS SKY ==================== */
 .sky-plane{position:absolute;inset:0;z-index:2;transform-origin:50% 50%;will-change:transform;cursor:grab}
 .cosmos.panning .sky-plane{cursor:grabbing}
 svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}

 .sector-watermarks{position:absolute;inset:122px 44px 92px;pointer-events:none;z-index:0}
 .sector-watermarks .sw{position:absolute;font:600 10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.22em;text-transform:uppercase;color:rgba(186,178,224,.16)}
 .sector-watermarks .tl{top:4px;left:8px}
 .sector-watermarks .tr{top:4px;right:8px}
 .sector-watermarks .bl{bottom:4px;left:8px}
 .sector-watermarks .br{bottom:4px;right:8px}

 /* Whisper-quiet bridges at rest (opacity: 0.05), illuminated ONLY when connected to hovered/focused star */
 .sky-bridge{stroke-width:1;opacity:.05;transition:opacity .26s ease,stroke-width .26s ease}
 .sky-bridge.muted{opacity:.02}
 .sky-bridge.hi{opacity:.92;stroke-width:1.85;filter:drop-shadow(0 0 8px rgba(143,212,255,.75))}
 .sky-bridge.gold.hi{filter:drop-shadow(0 0 10px rgba(255,213,138,.85))}

 .constellation-lines{transition:opacity .25s ease}
 .constellation-lines.hushed{opacity:.32}
 .constellation-lines line{stroke:rgba(165,212,255,.20);stroke-width:1;stroke-dasharray:3 3;transition:stroke .25s,stroke-width .25s}
 .constellation-lines line.close-poly{stroke:rgba(165,212,255,.10)}
 .constellation-lines.hi line{stroke:rgba(220,242,255,.82);stroke-width:1.4;stroke-dasharray:none;filter:drop-shadow(0 0 6px #7ac8ff)}
 .sub-star{fill:#cde6ff;opacity:.64;transition:r .22s,opacity .22s}
 .sub-star.gold{fill:#ffe29a;filter:drop-shadow(0 0 5px #ffb04a)}
 .constellation-lines.hi .sub-star{opacity:1;fill:#fff}

 .constellation-node{position:absolute;transform:translate(-50%,-50%);background:none;border:0;padding:8px 10px;cursor:pointer;display:grid;justify-items:center;gap:5px;color:#f3f7ff;transition:opacity .28s,transform .22s}
 .constellation-node.aside{opacity:0;pointer-events:none}
 .constellation-node.hushed{opacity:.48}
 .constellation-node:hover,.constellation-node:focus-visible,.constellation-node.hi{opacity:1;outline:none;transform:translate(-50%,-50%) scale(1.08);z-index:5}
 .alpha-star{position:relative;width:26px;height:26px;display:grid;place-items:center}
 .alpha-star::before,.alpha-star::after{content:'';position:absolute;background:linear-gradient(90deg,transparent,var(--c-accent,#9ad8ff),transparent);pointer-events:none;transition:transform .24s,opacity .24s}
 .alpha-star::before{width:26px;height:1.5px;opacity:.82}
 .alpha-star::after{width:1.5px;height:26px;background:linear-gradient(180deg,transparent,var(--c-accent,#9ad8ff),transparent);opacity:.82}
 .constellation-node:hover .alpha-star::before,.constellation-node.hi .alpha-star::before{transform:scaleX(1.38);opacity:1}
 .constellation-node:hover .alpha-star::after,.constellation-node.hi .alpha-star::after{transform:scaleY(1.38);opacity:1}
 .alpha-star i{width:8.5px;height:8.5px;border-radius:50%;background:#fff;box-shadow:0 0 11px #fff,0 0 22px var(--c-accent,#8fd4ff),0 0 38px var(--c-soft,rgba(143,212,255,.42))}
 .constellation-node.drifting .alpha-star i{background:#d8c8ff;box-shadow:0 0 14px #9278ff,0 0 28px rgba(146,120,255,.55)}

 .c-label{display:flex;align-items:baseline;gap:6px;padding:3px 9px;border-radius:999px;background:rgba(7,6,18,.68);border:1px solid rgba(190,180,240,.14);backdrop-filter:blur(8px);white-space:nowrap}
 .constellation-node.hi .c-label,.constellation-node:focus-visible .c-label{border-color:rgba(215,232,255,.42);background:rgba(12,10,28,.86)}
 .c-name{font:600 13px/1.2 ui-sans-serif,system-ui;color:#fff;max-width:148px;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 8px #000}
 .c-count{font:600 10px ui-monospace,SFMono-Regular,Menlo,monospace;color:#a8d6ff}
 .constellation-node.drifting .c-count{color:#cbb8ff}

 .empty-atlas,.filter-empty{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:4;width:min(460px,calc(100vw - 40px));text-align:center;display:grid;gap:10px;justify-items:center}
 .empty-eyebrow{margin:0;font:600 11px ui-monospace,Menlo,monospace;letter-spacing:.18em;color:#8fd4ff}
 .empty-atlas h2{margin:0;font:650 clamp(22px,3.2vw,30px)/1.18 ui-sans-serif,system-ui;color:#fff}
 .empty-atlas p,.filter-empty p{margin:0;color:#c2cde8;font-size:14px}
 .empty-cta,.filter-empty button{all:unset;cursor:pointer;margin-top:2px;font:600 13.5px ui-sans-serif,system-ui;color:#ffd98a;border-bottom:1.5px solid rgba(255,213,138,.6);padding-bottom:2px}
 .filter-empty button:hover,.empty-cta:hover{color:#fff;border-color:#fff}

 /* Subtle non-overlapping hover whisper */
 .sky-whisper{position:fixed;left:50%;bottom:70px;transform:translateX(-50%);z-index:5;pointer-events:none;max-width:min(620px,calc(100vw - 32px));display:flex;align-items:baseline;justify-content:center;gap:8px;padding:6px 14px;border-radius:999px;background:rgba(8,6,20,.74);border:1px solid rgba(180,140,255,.20);backdrop-filter:blur(12px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 .sky-whisper.top{bottom:auto;top:114px}
 .sw-tag{flex:none;font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;color:#ffd98a}
 .sw-quote{font:italic 13.5px/1.35 Georgia,serif;color:#f0eeff;overflow:hidden;text-overflow:ellipsis}

 /* ==================== COMPACT 3-SLOT FLOATING PILL & POPOVERS ==================== */
 .atlas-dock-wrap{position:fixed;bottom:max(16px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:7;display:grid;justify-items:center;gap:10px;max-width:calc(100vw - 24px)}
 .floating-pill{display:inline-flex;align-items:center;gap:3px;padding:4px;border-radius:999px;background:linear-gradient(180deg,rgba(12,9,26,.88),rgba(7,5,16,.94));border:1px solid rgba(185,155,255,.26);backdrop-filter:blur(20px) saturate(1.35);box-shadow:0 12px 36px rgba(0,0,0,.62)}
 .pill-slot{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;padding:7px 16px;border-radius:999px;font:600 12.5px ui-sans-serif,system-ui;color:#b2abc9;white-space:nowrap;transition:color .18s,background .18s,box-shadow .18s}
 .pill-slot:hover,.pill-slot:focus-visible{color:#fff}
 .pill-slot.on{color:#fff;background:radial-gradient(ellipse at 50% 115%,rgba(180,140,255,.36),rgba(120,90,220,.16) 75%);box-shadow:inset 0 1px 0 rgba(255,255,255,.14);text-shadow:0 0 12px rgba(210,190,255,.55)}
 .pill-slot.active-metric{color:#dcd0ff}
 .pill-badge{padding:1px 6px;border-radius:999px;font:600 10px ui-monospace,Menlo,monospace;color:#ffe2a8;background:rgba(255,213,138,.14)}

 .dock-popover{width:min(580px,calc(100vw - 24px));padding:10px 14px;border-radius:16px;background:linear-gradient(180deg,rgba(13,10,28,.92),rgba(7,6,18,.96));border:1px solid rgba(180,140,255,.26);backdrop-filter:blur(22px);box-shadow:0 18px 48px rgba(0,0,0,.68);box-sizing:border-box;display:grid;gap:8px;animation:popIn .16s ease-out}
 @keyframes popIn{from{opacity:0;transform:translateY(6px)}}
 .drift-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 12px}
 .pop-lbl{font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;color:#a89fd4}
 .drift-row input[type="range"]{width:128px;accent-color:#b48cff;cursor:pointer}
 .drift-readout{font:600 11.5px ui-monospace,Menlo,monospace;color:#fff;min-width:40px}
 .drift-chips{display:inline-flex;align-items:center;gap:4px}
 .drift-chips button{all:unset;cursor:pointer;padding:3px 9px;border-radius:999px;font:600 11px ui-monospace,Menlo,monospace;color:#b8b0d8;background:rgba(255,255,255,.04);border:1px solid transparent;transition:color .16s,border-color .16s,background .16s}
 .drift-chips button:hover,.drift-chips button:focus-visible{color:#fff;background:rgba(180,140,255,.12)}
 .drift-chips button.on{color:#ffe4ad;border-color:rgba(255,213,138,.45);background:rgba(255,213,138,.10)}

 .drifting-pill{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font:600 11px ui-monospace,Menlo,monospace;color:#d8c8ff;background:rgba(146,120,255,.18);border:1px solid rgba(164,140,255,.38)}
 .drifting-pill:hover,.drifting-pill.open{color:#fff;background:rgba(146,120,255,.30)}
 .drifting-list{display:flex;flex-wrap:wrap;gap:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,.08)}
 .drift-star-chip{all:unset;cursor:pointer;display:inline-flex;align-items:baseline;gap:5px;padding:3px 9px;border-radius:999px;font:550 12px ui-sans-serif,system-ui;color:#f0ebff;background:rgba(255,255,255,.05);border:1px solid rgba(180,140,255,.20)}
 .drift-star-chip:hover,.drift-star-chip:focus-visible{border-color:#ffd58a;color:#fff}
 .drift-star-chip em{font-style:normal;font:600 10px ui-monospace,Menlo,monospace;color:#bdaaff}

 .studio-popover{width:min(460px,calc(100vw - 24px))}
 .studio-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}
 .studio-btn{all:unset;cursor:pointer;display:grid;gap:2px;padding:9px 12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(180,140,255,.18);transition:background .18s,border-color .18s}
 .studio-btn:hover,.studio-btn:focus-visible{background:rgba(180,140,255,.14);border-color:rgba(210,185,255,.45)}
 .studio-btn span{font:600 12.5px ui-sans-serif,system-ui;color:#f3eeff}
 .studio-btn.gold span{color:#ffe2a8}
 .studio-btn.sapphire span{color:#9bd8ff}
 .studio-btn small{font:11px ui-sans-serif,system-ui;color:#8f88b2}
 .studio-snippet{padding-top:6px;border-top:1px solid rgba(255,255,255,.08)}

 /* ==================== STEP 2: DEEP-VIEW + LOCAL TIMELINE + GLASS INSPECTOR ==================== */
 .deep-workspace{position:fixed;top:112px;right:0;bottom:0;z-index:4;display:grid;grid-template-columns:minmax(0,1fr) 380px;overflow:hidden}
 .deep-main{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden}
 .deep-header{flex:none;display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:8px 16px;padding:8px clamp(16px,3vw,36px) 6px}
 .deep-title-group{display:grid;gap:2px;min-width:0}
 .kind-eyebrow{font:600 10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;text-transform:uppercase;color:#9f95c9}
 .kind-eyebrow.person{color:#d8bfff}
 .kind-eyebrow.place{color:#9ad8ff}
 .kind-eyebrow.topic{color:#ffe0a3}
 .kind-eyebrow.thing{color:#9fe6d6}
 .deep-title-row{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 14px;min-width:0}
 .deep-title-row h2{margin:0;font:650 clamp(22px,3.2vw,36px)/1.1 ui-sans-serif,system-ui;letter-spacing:-.025em;color:#fff;text-shadow:0 0 28px rgba(180,140,255,.35);overflow-wrap:anywhere}
 .deep-sub{margin:0;color:#b5afd2;font-size:13px}

 .timeline-jump{display:inline-flex;align-items:center;gap:6px;padding:3px 8px;border-radius:999px;background:rgba(10,8,22,.68);border:1px solid rgba(180,140,255,.20)}
 .jump-count{font:600 10.5px ui-monospace,Menlo,monospace;color:#9d95c2;padding:0 4px}
 .timeline-jump button{all:unset;cursor:pointer;padding:3px 8px;border-radius:999px;font:600 11px ui-sans-serif,system-ui;color:#d9c8ff;transition:color .16s,background .16s}
 .timeline-jump button:hover,.timeline-jump button:focus-visible{color:#fff;background:rgba(180,140,255,.20)}

 /* Strictly local-coordinate timeline container (NEVER position: fixed!) */
 .constellation-stage{position:relative;flex:1;min-height:160px;overflow:hidden}
 .timeline-scroll{position:absolute;inset:0;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;scrollbar-color:rgba(180,140,255,.32) transparent;-webkit-overflow-scrolling:touch;touch-action:pan-x}
 .timeline-canvas{position:relative}
 .timeline-canvas svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}

 .constellation-backbone{fill:none;stroke-width:1.4;stroke-dasharray:4 4}
 .arc{fill:none;stroke:#ffd58a;stroke-width:1.8;stroke-dasharray:1 1;filter:drop-shadow(0 0 6px #ffb04a)}
 .arc.lower{stroke:#8fd4ff}
 .cf-arc{fill:none;stroke:#ff799d;stroke-width:1.6;stroke-dasharray:5 5;opacity:.88;filter:drop-shadow(0 0 6px #ff5b8b)}
 .stage-scrub-rail{stroke:rgba(255,213,138,.24);stroke-width:2;stroke-linecap:round}
 .stage-scrub-handle{fill:#ffe6ab;filter:drop-shadow(0 0 6px #ffb04a)}

 .star-station{position:absolute;transform:translate(-50%,-50%);width:38px;height:38px;border:0;background:none;cursor:pointer;padding:0;display:grid;place-items:center;z-index:3;transition:opacity .28s,transform .2s}
 .star-station.dim{opacity:.22}
 .star-station:hover,.star-station:focus-visible,.star-station.on{opacity:1;z-index:6;outline:none}
 .star-gem{width:14px;height:14px;background:radial-gradient(circle,#fff 0,#c5e4ff 45%,#5890d8 100%);clip-path:polygon(50% 0%,62% 38%,100% 50%,62% 62%,50% 100%,38% 62%,0% 50%,38% 38%);filter:drop-shadow(0 0 8px #8fd4ff);transition:transform .2s,filter .2s}
 .star-station.preference .star-gem{background:radial-gradient(circle,#fff 0,#ffc4df 45%,#d65b98 100%);filter:drop-shadow(0 0 8px #ff9ec7)}
 .star-station.gold .star-gem{background:radial-gradient(circle,#fff 0,#ffe6a8 45%,#d89228 100%);filter:drop-shadow(0 0 11px #ffd58a)}
 .star-station:hover .star-gem,.star-station:focus-visible .star-gem{transform:scale(1.45)}
 .star-station.on .star-gem{transform:scale(1.85);filter:drop-shadow(0 0 14px #fff) drop-shadow(0 0 26px #ffd58a)}
 .star-station.cf-origin::after{content:'';position:absolute;width:28px;height:28px;border-radius:50%;border:1.5px solid #ff85a8;box-shadow:0 0 14px #ff5b8b}

 .star-when{position:absolute;top:28px;white-space:nowrap;font:600 10px ui-monospace,SFMono-Regular,Menlo,monospace;color:#dce6ff;background:rgba(7,6,18,.76);border:1px solid rgba(180,165,235,.16);padding:1.5px 6px;border-radius:999px;pointer-events:none;transition:opacity .18s}
 .star-station.on .star-when{color:#ffe7b3;border-color:rgba(255,213,138,.45);background:rgba(16,12,26,.92)}
 .star-when.auto-hidden{opacity:0}
 .star-station:hover .star-when.auto-hidden,.star-station:focus-visible .star-when.auto-hidden{opacity:1}

 /* ==================== RIGHT-SIDE GLASS INSPECTOR (MATCHING TALK.SVELTE) ==================== */
 .inspector-sheet{width:380px;height:100%;box-sizing:border-box;display:flex;flex-direction:column;background:linear-gradient(180deg,rgba(10,8,22,.84),rgba(5,4,12,.95));border-left:1px solid rgba(180,140,255,.22);backdrop-filter:blur(22px) saturate(1.3);box-shadow:-28px 0 80px rgba(4,4,10,.68);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}
 .ins-header{padding:18px 20px 14px;display:grid;gap:12px;border-bottom:1px solid rgba(180,140,255,.14)}
 .ins-meta-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
 .ins-badges{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
 .ins-date{font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.1em;text-transform:uppercase;color:#c9c2e6}
 .ins-origin{padding:2px 7px;border-radius:999px;font:600 9.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.1em;text-transform:uppercase;color:#b8aed8;background:rgba(180,140,255,.12);border:1px solid rgba(180,140,255,.22)}
 .ins-came{padding:2px 7px;border-radius:999px;font:600 9.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.1em;text-transform:uppercase;color:#ffe2a8;background:rgba(255,213,138,.12);border:1px solid rgba(255,213,138,.32)}

 .more-wrap{position:relative;flex:none}
 .more-btn{all:unset;cursor:pointer;width:28px;height:28px;border-radius:8px;display:grid;place-items:center;font:700 16px/1 ui-sans-serif,system-ui;color:#b8b0d8;transition:color .16s,background .16s}
 .more-btn:hover,.more-btn:focus-visible,.more-btn[aria-expanded="true"]{color:#fff;background:rgba(180,140,255,.18)}
 .more-menu{position:absolute;top:calc(100% + 6px);right:0;z-index:12;min-width:176px;padding:6px;border-radius:12px;background:#110c22f7;border:1px solid rgba(180,140,255,.32);box-shadow:0 14px 40px rgba(0,0,0,.75);display:grid;gap:2px}
 .more-menu button[role="menuitem"]{all:unset;cursor:pointer;padding:7px 10px;border-radius:8px;font:550 12.5px ui-sans-serif,system-ui;color:#ece6ff;transition:background .15s,color .15s}
 .more-menu button[role="menuitem"]:hover,.more-menu button[role="menuitem"]:focus-visible{background:rgba(180,140,255,.18);color:#fff}
 .more-custom{margin-top:4px;padding:6px 8px 4px;border-top:1px solid rgba(255,255,255,.10)}

 .ins-quote{margin:0;color:#f5f2ff;font-size:15.5px;line-height:1.58;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}

 .ins-primary-cta{all:unset;cursor:pointer;box-sizing:border-box;width:100%;display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-radius:12px;font:600 13.5px ui-sans-serif,system-ui;color:#fff;background:linear-gradient(100deg,rgba(150,104,245,.34),rgba(198,142,255,.24));border:1px solid rgba(206,174,255,.42);box-shadow:0 4px 18px rgba(138,92,255,.22);transition:border-color .18s,box-shadow .18s,transform .15s}
 .ins-primary-cta:hover,.ins-primary-cta:focus-visible{border-color:#e9dcff;box-shadow:0 6px 24px rgba(168,122,255,.38)}

 .ins-tabs{display:grid;grid-template-columns:repeat(3,1fr);padding:0 14px;border-bottom:1px solid rgba(180,140,255,.16);flex:none}
 .ins-tab{all:unset;cursor:pointer;position:relative;display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:10px 4px;font:600 12px ui-sans-serif,system-ui;color:#9890ba;text-align:center;transition:color .18s}
 .ins-tab:hover,.ins-tab:focus-visible{color:#e8e2ff}
 .ins-tab.on{color:#fff}
 .ins-tab.on::after{content:'';position:absolute;left:14%;right:14%;bottom:-1px;height:2px;border-radius:2px;background:linear-gradient(90deg,transparent,#d9c6ff,transparent);box-shadow:0 0 8px #b48cff}
 .tab-dot{width:6px;height:6px;border-radius:50%;background:#ffd58a;box-shadow:0 0 8px #ffb04a}
 .tab-dot.rose{background:#ff85a8;box-shadow:0 0 8px #ff5b8b}

 .ins-body{padding:14px 20px 22px;display:grid;gap:14px;align-content:start;flex:1}
 .ins-section{display:grid;gap:7px}
 .sec-title{margin:0;font:600 10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;color:#8f86b8}

 .stat-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
 .stat-grid.two{grid-template-columns:repeat(2,1fr)}
 .stat-cell{padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.03);border:1px solid rgba(180,140,255,.12);display:grid;gap:2px}
 .stat-lbl{font:600 9.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.1em;text-transform:uppercase;color:#8a82b0}
 .stat-val{font:650 14px ui-sans-serif,system-ui;color:#f3eeff}
 .stat-val.cap{text-transform:capitalize}
 .stat-val.rose{color:#ff9eba}

 .chip-wrap{display:flex;flex-wrap:wrap;gap:6px}
 .entity-link-chip{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font:550 12px ui-sans-serif,system-ui;color:#efeaff;background:rgba(180,140,255,.12);border:1px solid rgba(180,140,255,.26);transition:border-color .16s,background .16s}
 .entity-link-chip:hover,.entity-link-chip:focus-visible{background:rgba(180,140,255,.24);border-color:#e2d4ff;color:#fff}
 .tag-chip{all:unset;cursor:pointer;padding:3px 9px;border-radius:999px;font:500 11px ui-monospace,SFMono-Regular,Menlo,monospace;color:#b8b0d8;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08)}
 .tag-chip:hover,.tag-chip.on{color:#ffe4ad;border-color:rgba(255,213,138,.42);background:rgba(255,213,138,.10)}

 .why-eyebrow{margin:0;font:600 10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;color:#ffd98a}
 .why-headline{margin:0;font:600 14.5px/1.4 ui-sans-serif,system-ui;color:#fff}
 .why-trigger{margin:0;padding-left:10px;border-left:1.5px solid rgba(255,213,138,.55);font:italic 13px/1.45 Georgia,serif;color:#dfd8f7}
 .why-delta{margin:0;display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px;font-size:12px;color:#b9b1d9}
 .why-delta strong{font:600 11.5px ui-monospace,Menlo,monospace;color:#ffe2a8}
 .fine-note,.calm-empty,.whatif-desc{margin:0;font-size:13px;line-height:1.5;color:#a69ec8}

 .scrubber-box{padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.03);border:1px solid rgba(255,213,138,.18);display:grid;gap:8px}
 .scrubber-top{display:flex;align-items:center;justify-content:space-between}
 .scrub-pct{font:600 11px ui-monospace,Menlo,monospace;color:#ffe2a8}
 .scrubber-box input[type="range"]{width:100%;accent-color:#ffd58a;cursor:pointer}
 .replay-bar{display:flex;flex-wrap:wrap;gap:6px}
 .replay-bar button{all:unset;cursor:pointer;padding:4px 9px;border-radius:999px;font:600 11.5px ui-sans-serif,system-ui;color:#c9c2e6;background:rgba(255,255,255,.05);border:1px solid transparent;transition:color .16s,border-color .16s,background .16s}
 .replay-bar button:hover,.replay-bar button:focus-visible{color:#fff;background:rgba(255,255,255,.10)}
 .replay-bar button.on{color:#ffe4ad;border-color:rgba(255,213,138,.45);background:rgba(255,213,138,.12)}

 .receipt-list{list-style:none;margin:0;padding:0;display:grid;gap:5px}
 .receipt-row{all:unset;cursor:pointer;box-sizing:border-box;width:100%;padding:7px 9px;border-radius:9px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.07);display:grid;gap:2px;transition:border-color .15s,background .15s}
 .receipt-row:hover,.receipt-row:focus-visible{border-color:rgba(255,213,138,.38);background:rgba(255,255,255,.06)}
 .dir{font:700 9.5px ui-monospace,Menlo,monospace;text-transform:uppercase;letter-spacing:.1em}
 .dir.raise{color:#ffd58a}
 .dir.lower{color:#8fd4ff}
 .dir.undo{color:#8f88b0;text-decoration:line-through}
 .r-text{font-size:12.5px;color:#ece7ff;overflow-wrap:anywhere}
 .r-meta{font:10.5px ui-monospace,Menlo,monospace;color:#8e86b2}

 .whatif-toggle{all:unset;cursor:pointer;box-sizing:border-box;width:100%;padding:10px 12px;border-radius:11px;text-align:center;font:600 12.5px ui-sans-serif,system-ui;color:#ffd4e2;background:rgba(255,115,155,.10);border:1px solid rgba(255,133,168,.32);transition:background .18s,border-color .18s,color .18s}
 .whatif-toggle:hover,.whatif-toggle:focus-visible{background:rgba(255,115,155,.18);border-color:#ff9eba;color:#fff}
 .whatif-toggle.active{color:#fff;background:rgba(255,95,143,.24);border-color:#ff85a8;box-shadow:0 0 18px rgba(255,91,139,.25)}

 @media (max-width:860px){
  .universe-topbar{top:56px;left:10px!important;right:10px;padding:0 8px;gap:6px}
  .tb-search{min-width:108px;max-width:148px}
  .sector-watermarks{display:none}
  .deep-workspace{top:108px;left:0!important;grid-template-columns:1fr;grid-template-rows:minmax(185px,1fr) minmax(0,47dvh)}
  .deep-header{padding:6px 14px 2px}
  .inspector-sheet{width:100%;height:auto;max-height:47dvh;border-left:0;border-top:1px solid rgba(180,140,255,.28);border-radius:18px 18px 0 0;padding-bottom:max(12px,env(safe-area-inset-bottom));box-shadow:0 -18px 48px rgba(0,0,0,.72)}
  .ins-header{padding:14px 16px 10px;gap:9px}
  .ins-body{padding:12px 16px 16px}
  .pill-slot{padding:7px 13px;font-size:12px}
 }
</style>
