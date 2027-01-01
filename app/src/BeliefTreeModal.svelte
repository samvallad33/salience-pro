<script lang="ts">
 // #9 Full-Page Interactive 3D "Belief Evolution Tree" over the Live WebGPU Cosmos
 // Never opaque black: renders a luminous 100vw x 100dvh 3D celestial arboretum directly over
 // the live WebGPU deep-space galaxy & Physarum mycelium. Drag to orbit in 3D, scroll to zoom,
 // click any glowing star-node directly on the canvas to inspect or evolve your mind's lineage.
 import {onMount} from 'svelte';
 import type {OwnerMemory} from './lib/desktop/runtime';
 import type {Change} from './lib/rsb';
 import {owner} from './lib/desktop/runtime';
 import {buildBeliefEvolutionTrees,type BeliefTree,type BeliefNode} from './lib/causal-studio';
 import {supersede,cache,mind} from './lib/mind/bus';
 import {burst} from './lib/mind/flight';
 import {motion} from './lib/motion.svelte';

 let {
  memories,changes,initialTopic=null,onClose,onChanged
 }:{
  memories:OwnerMemory[];changes:Change[];initialTopic?:string|null;onClose:()=>void;onChanged?:()=>void;
 }=$props();

 let historyMemories=$state<OwnerMemory[]>([]);
 let loading=$state(true);
 let selectedTreeId=$state<string|null>(null);
 let activeNodeIdx=$state<number>(0);
 let evolving=$state(false);
 let evolveText=$state('');
 let saving=$state(false);
 let error=$state('');
 let canvasEl:HTMLCanvasElement|undefined=$state();

 // Interactive 3D camera controls (drag to orbit, wheel to zoom, click star to select)
 let camYaw=$state(0.18);
 let camPitch=$state(-0.12);
 let camZoom=$state(1.0);
 let dragging=$state(false);
 let dragMoved=false;
 let dragStart={x:0,y:0,yaw:0,pitch:0};
 let hitTargets:{treeId:string;nodeIdx:number;sx:number;sy:number;r:number}[]=[];

 const combined=$derived.by(()=>{
  const byId=new Map<string,OwnerMemory>();
  for(const m of memories)byId.set(m.id,m);
  for(const m of historyMemories)byId.set(m.id,m);
  return [...byId.values()];
 });
 const trees=$derived(buildBeliefEvolutionTrees(combined,changes));
 const currentTree=$derived<BeliefTree|null>(trees.find(t=>t.id===selectedTreeId)??trees[0]??null);
 const activeNode=$derived<BeliefNode|null>(currentTree?currentTree.nodes[Math.min(activeNodeIdx,currentTree.nodes.length-1)]??null:null);

 async function loadHistory(){
  loading=true;
  try{
   const h=await owner.history();
   historyMemories=h.memories;
  }catch{
   historyMemories=memories;
  }finally{
   loading=false;
   if(initialTopic){
    const match=trees.find(t=>t.topic.toLowerCase()===initialTopic.toLowerCase()||t.entityTag===initialTopic);
    if(match){selectedTreeId=match.id;activeNodeIdx=match.nodes.length-1;}
   }else if(trees[0]&&!selectedTreeId){
    selectedTreeId=trees[0].id;
    activeNodeIdx=trees[0].nodes.length-1;
   }
  }
 }

 async function saveEvolution(){
  const latest=currentTree?.nodes[currentTree.nodes.length-1]?.memory;
  if(!latest||!evolveText.trim()||saving)return;
  saving=true;error='';
  try{
   const done=await owner.correct(latest.id,evolveText.trim());
   supersede(latest.id,done.nodeId);
   mind.engine?.triggerSupersedesShatter(1.0);
   burst({x:innerWidth*0.5,y:innerHeight*0.42,r:28},'gold','big');
   const created=await owner.memory(done.nodeId).catch(()=>null);
   if(created)cache([created]);
   evolving=false;evolveText='';
   await loadHistory();
   const nextTree=trees.find(t=>t.nodes.some(n=>n.memory.id===done.nodeId))??trees[0];
   if(nextTree){selectedTreeId=nextTree.id;activeNodeIdx=nextTree.nodes.length-1;}
   onChanged?.();
  }catch(e){error=e instanceof Error?e.message:String(e);}
  finally{saving=false;}
 }

 function onCanvasDown(e:PointerEvent){
  dragging=true;dragMoved=false;
  dragStart={x:e.clientX,y:e.clientY,yaw:camYaw,pitch:camPitch};
  const move=(ev:PointerEvent)=>{
   const dx=ev.clientX-dragStart.x,dy=ev.clientY-dragStart.y;
   if(Math.hypot(dx,dy)>4)dragMoved=true;
   camYaw=dragStart.yaw+dx*0.0065;
   camPitch=Math.max(-0.75,Math.min(0.75,dragStart.pitch+dy*0.005));
  };
  const up=(ev:PointerEvent)=>{
   dragging=false;
   removeEventListener('pointermove',move);removeEventListener('pointerup',up);
   if(!dragMoved&&canvasEl){
    const rect=canvasEl.getBoundingClientRect();
    const px=ev.clientX-rect.left,py=ev.clientY-rect.top;
    let best:{treeId:string;nodeIdx:number}|null=null,bestD=34;
    for(const ht of hitTargets){
     const d=Math.hypot(ht.sx-px,ht.sy-py);
     if(d<Math.max(24,ht.r*2.2)&&d<bestD){bestD=d;best=ht;}
    }
    if(best){
     selectedTreeId=best.treeId;
     activeNodeIdx=best.nodeIdx;
     evolving=false;
     mind.engine?.triggerSupersedesShatter(0.5);
     burst({x:ev.clientX,y:ev.clientY,r:14},'gold','small');
    }
   }
  };
  addEventListener('pointermove',move);addEventListener('pointerup',up);
 }

 function onCanvasWheel(e:WheelEvent){
  e.preventDefault();
  camZoom=Math.max(0.65,Math.min(1.9,camZoom*(e.deltaY<0?1.08:0.92)));
 }

 // Full-viewport 3D Celestial Arboretum Canvas over live WebGPU sky
 $effect(()=>{
  const canvas=canvasEl;
  const allTrees=trees;
  const cur=currentTree;
  const sel=activeNodeIdx;
  const uYaw=camYaw,uPitch=camPitch,uZoom=camZoom;
  if(!canvas||!allTrees.length)return;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  let raf=0,alive=true;
  const t0=performance.now();

  const render=(now:number)=>{
   if(!alive)return;
   const dpr=Math.min(2,window.devicePixelRatio||1);
   const w=canvas.clientWidth||innerWidth;
   const h=canvas.clientHeight||innerHeight;
   if(canvas.width!==Math.floor(w*dpr)||canvas.height!==Math.floor(h*dpr)){
    canvas.width=Math.floor(w*dpr);canvas.height=Math.floor(h*dpr);
   }
   ctx.setTransform(dpr,0,0,dpr,0,0);
   ctx.clearRect(0,0,w,h);

   const t=Math.max(0,(now-t0)/1000);
   // Luminous indigo-gold canopy glow (never black!)
   const skyGlow=ctx.createRadialGradient(w*0.5,h*0.42,20,w*0.5,h*0.42,Math.max(w,h)*0.58);
   skyGlow.addColorStop(0,'rgba(92,138,255,0.20)');
   skyGlow.addColorStop(0.45,'rgba(168,112,255,0.11)');
   skyGlow.addColorStop(1,'rgba(12,22,56,0.0)');
   ctx.fillStyle=skyGlow;
   ctx.fillRect(0,0,w,h);

   const autoDrift=(dragging||motion.reduced)?0:Math.sin(t*0.32)*0.16;
   const yaw=uYaw+autoDrift;
   const cy=Math.cos(yaw),sy=Math.sin(yaw);
   const cp=Math.cos(uPitch),sp=Math.sin(uPitch);

   const nextHits:typeof hitTargets=[];

   // Render all trees in 3D space: background sibling branches + blazing foreground active branch!
   allTrees.slice(0,7).forEach((tree,tIdx)=>{
    const isActive=cur?.id===tree.id;
    const branchAngle=(tIdx/Math.max(1,Math.min(7,allTrees.length)))*Math.PI*2;
    const offsetX=isActive?0:Math.cos(branchAngle)*0.52;
    const offsetZ=isActive?0:Math.sin(branchAngle)*0.55-0.25;
    const offsetY=isActive?0:((tIdx%2===0?-1:1)*0.16);

    const proj=tree.nodes.map((node,idx)=>{
     const wx=(node.x*(isActive?0.92:0.55))+offsetX;
     const wy=(node.y*(isActive?0.72:0.48))+offsetY;
     const wz=node.z*0.65+offsetZ;

     const rx=wx*cy-wz*sy;
     const rz0=wx*sy+wz*cy;
     const ry=wy*cp-rz0*sp;
     const rz=wy*sp+rz0*cp;

     const persp=(2.6/(2.6-rz*0.75))*uZoom;
     const sx=w*0.5+rx*(Math.min(w,1100)*0.38)*persp;
     const syPos=h*0.41+ry*(h*0.30)*persp;
     return {sx,sy:syPos,persp,node,idx};
    });

    if(proj.length>1){
     ctx.save();
     const grad=ctx.createLinearGradient(proj[0].sx,proj[0].sy,proj[proj.length-1].sx,proj[proj.length-1].sy);
     if(isActive){
      grad.addColorStop(0,'rgba(120,210,255,0.75)');
      grad.addColorStop(0.5,'rgba(255,172,216,0.92)');
      grad.addColorStop(1,'rgba(255,222,130,1.0)');
      ctx.lineWidth=3.2;
      ctx.shadowColor='#ffd58a';
      ctx.shadowBlur=22;
     }else{
      grad.addColorStop(0,'rgba(120,175,255,0.24)');
      grad.addColorStop(1,'rgba(195,165,255,0.38)');
      ctx.lineWidth=1.5;
     }
     ctx.strokeStyle=grad;
     ctx.beginPath();
     ctx.moveTo(proj[0].sx,proj[0].sy);
     for(let i=0;i<proj.length-1;i++){
      const a=proj[i],b=proj[i+1];
      const mx=(a.sx+b.sx)/2,my=(a.sy+b.sy)/2-18*a.persp;
      ctx.quadraticCurveTo(mx,my,b.sx,b.sy);
     }
     ctx.stroke();
     ctx.restore();

     // Flowing golden sap sparks racing up the active tree
     if(isActive){
      for(let s=0;s<3;s++){
       const flowU=(((t*0.34+s*0.33)%1)+1)%1;
       const seg=Math.max(0,Math.min(proj.length-2,Math.floor(flowU*(proj.length-1))));
       const segU=Math.max(0,Math.min(1,(flowU*(proj.length-1))-seg));
       const a=proj[seg],b=proj[seg+1];
       if(!a||!b)continue;
       const mx=(a.sx+b.sx)/2,my=(a.sy+b.sy)/2-18*a.persp;
       const ia=1-segU;
       const px=ia*ia*a.sx+2*ia*segU*mx+segU*segU*b.sx;
       const py=ia*ia*a.sy+2*ia*segU*my+segU*segU*b.sy;
       ctx.fillStyle='#fff8e0';
       ctx.beginPath();
       ctx.arc(px,py,3.4,0,Math.PI*2);
       ctx.fill();
      }
     }
    }

    // Draw radiant diffraction star-nodes
    for(const p of proj){
     const isSel=isActive&&p.idx===sel;
     const r=(isSel?11:isActive?(p.node.isCurrent?9:6.8):4.5)*p.persp;
     nextHits.push({treeId:tree.id,nodeIdx:p.idx,sx:p.sx,sy:p.sy,r});

     const haloR=r*(isSel?4.8:3.4);
     const halo=ctx.createRadialGradient(p.sx,p.sy,1,p.sx,p.sy,haloR);
     if(isSel|| (isActive&&p.node.isCurrent)){
      halo.addColorStop(0,'rgba(255,240,185,0.95)');
      halo.addColorStop(0.4,'rgba(255,190,92,0.42)');
     }else if(isActive){
      halo.addColorStop(0,'rgba(185,228,255,0.85)');
      halo.addColorStop(0.45,'rgba(140,165,255,0.28)');
     }else{
      halo.addColorStop(0,'rgba(165,195,255,0.45)');
      halo.addColorStop(0.5,'rgba(120,140,255,0.12)');
     }
     halo.addColorStop(1,'rgba(0,0,0,0)');
     ctx.fillStyle=halo;
     ctx.beginPath();
     ctx.arc(p.sx,p.sy,haloR,0,Math.PI*2);
     ctx.fill();

     // 4-point celestial cross-spike on active nodes
     if(isActive){
      ctx.strokeStyle=isSel?'rgba(255,246,214,0.92)':'rgba(210,234,255,0.68)';
      ctx.lineWidth=isSel?1.8:1.2;
      const spLen=r*(isSel?2.6:1.9);
      ctx.beginPath();
      ctx.moveTo(p.sx-spLen,p.sy);ctx.lineTo(p.sx+spLen,p.sy);
      ctx.moveTo(p.sx,p.sy-spLen);ctx.lineTo(p.sx,p.sy+spLen);
      ctx.stroke();
     }

     ctx.fillStyle=isSel?'#ffffff':isActive?'#ffe7a8':'#bfd6ff';
     ctx.beginPath();
     ctx.arc(p.sx,p.sy,Math.max(2.5,r*0.52),0,Math.PI*2);
     ctx.fill();

     if(isActive){
      ctx.fillStyle=isSel?'#fff6dc':'rgba(230,238,255,0.92)';
      ctx.font=`600 ${isSel?12:11}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign='center';
      ctx.fillText(`v${p.node.versionIndex} · ${p.node.dateLabel}`,p.sx,p.sy+r+18);
     }else if(p.idx===proj.length-1){
      ctx.fillStyle='rgba(190,210,255,0.68)';
      ctx.font='600 11px ui-sans-serif, system-ui';
      ctx.textAlign='center';
      ctx.fillText(tree.topic,p.sx,p.sy+r+14);
     }
    }
   });

   hitTargets=nextHits;
   raf=requestAnimationFrame(render);
  };
  raf=requestAnimationFrame(render);
  return()=>{alive=false;cancelAnimationFrame(raf);};
 });

 onMount(()=>{
  mind.engine?.setRoom('universe');
  void loadHistory();
 });
</script>

<div class="arboretum" role="dialog" aria-modal="true" aria-label="3D Belief Evolution Tree">
 <!-- Full-screen interactive 3D canvas directly over the live WebGPU galaxy -->
 <canvas class="tree-canvas" class:dragging bind:this={canvasEl} onpointerdown={onCanvasDown} onwheel={onCanvasWheel}
  aria-label="Interactive 3D Belief Evolution Arboretum — drag to rotate, scroll to zoom, click any star node"></canvas>

 <header class="top-hud">
  <div class="title-cluster">
   <p class="eyebrow">✦ 3D BELIEF EVOLUTION ARBORETUM · LIVE WEBGPU SKY · DRAG TO ORBIT</p>
   <h2>{currentTree?currentTree.topic:'Watch your mind grow up'}</h2>
  </div>
  <div class="hud-right">
   {#if camZoom!==1||Math.abs(camYaw-0.18)>0.05}
    <button type="button" class="hud-btn" onclick={()=>{camYaw=0.18;camPitch=-0.12;camZoom=1;}}>Reset 3D view</button>
   {/if}
   <button type="button" class="close-btn" onclick={onClose}>Back ✕</button>
  </div>
 </header>

 {#if trees.length>0}
  <nav class="branch-ribbon" aria-label="Belief lineages">
   {#each trees as tr (tr.id)}
    <button type="button" class:on={currentTree?.id===tr.id} onclick={()=>{selectedTreeId=tr.id;activeNodeIdx=tr.nodes.length-1;evolving=false;mind.engine?.triggerSupersedesShatter(0.45);}}>
     {tr.verifiedSupersession?'✦ ':''}{tr.topic}<span>{tr.nodes.length}</span>
    </button>
   {/each}
  </nav>
 {/if}

 <footer class="bottom-panel">
  {#if loading}
   <p class="hint">Illuminating immutable Strata supersedes branches…</p>
  {:else if !trees.length}
   <p class="hint">Share beliefs over time—or load Demo Life in Talk—to grow multi-year 3D belief branches across this sky.</p>
  {:else if currentTree && activeNode}
   <div class="ver-tabs" role="tablist" aria-label="Versions">
    {#each currentTree.nodes as node,idx (node.memory.id)}
     <button type="button" role="tab" aria-selected={activeNodeIdx===idx} class:on={activeNodeIdx===idx}
      onclick={()=>{activeNodeIdx=idx;evolving=false;if(currentTree?.verifiedSupersession)mind.engine?.triggerSupersedesShatter(0.55);}}>
      v{node.versionIndex} · {node.dateLabel}{node.isCurrent?' ★':''}
     </button>
    {/each}
    <span class="span-tag">{currentTree.verifiedSupersession?'Verified immutable supersedes chain':'Chronological trajectory'} · {currentTree.spanLabel}</span>
   </div>

   <blockquote class="ver-quote">“{activeNode.memory.content}”</blockquote>
   {#if activeNode.catalyst}
    <p class="catalyst">✦ Catalyst moment: “{activeNode.catalyst}”</p>
   {/if}

   <div class="ver-bar">
    <span class="ver-code" title={activeNode.memory.id}>Version v{activeNode.versionIndex} · {activeNode.dateLabel}{#if activeNode.memory.supersededBy} · evolved{/if}</span>
    <button type="button" class="evolve-btn" onclick={()=>{evolving=!evolving;evolveText=currentTree.nodes[currentTree.nodes.length-1].memory.content;}}>
     {evolving?'Cancel':'✦ Evolve this belief (grow new immutable branch)'}
    </button>
   </div>

   {#if evolving}
    <form class="evolve-form" onsubmit={(e)=>{e.preventDefault();void saveEvolution();}}>
     <textarea bind:value={evolveText} rows="2" maxlength="2000" placeholder="How do you see this now? Your earlier wording stays preserved in Strata forever."></textarea>
     <button type="submit" class="seal-btn" disabled={saving||!evolveText.trim()}>{saving?'Growing branch…':'Seal new branch →'}</button>
    </form>
   {/if}
   {#if error}<p class="err">{error}</p>{/if}
  {/if}
 </footer>
</div>

<style>
 /* Translucent sapphire-indigo celestial veil: NEVER opaque black — the live WebGPU galaxy shines right through! */
 .arboretum{position:fixed;inset:0;z-index:45;background:radial-gradient(circle at 50% 38%,rgba(22,42,96,.30),rgba(8,14,38,.52));backdrop-filter:blur(6px);color:#f4f7ff;font:15px/1.5 ui-sans-serif,system-ui,-apple-system,sans-serif;overflow:hidden}
 .tree-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab;touch-action:none}
 .tree-canvas.dragging{cursor:grabbing}

 .top-hud{position:fixed;top:18px;left:24px;right:24px;z-index:2;display:flex;justify-content:space-between;align-items:flex-start;gap:16px;pointer-events:none}
 .title-cluster{display:grid;gap:4px}
 .eyebrow{margin:0;font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#9fd8ff;text-shadow:0 1px 10px #000}
 h2{margin:0;font:650 clamp(24px,3.6vw,40px)/1.08 ui-sans-serif,system-ui;letter-spacing:-.03em;color:#fff;text-shadow:0 0 32px rgba(135,195,255,.55)}
 .hud-right{display:flex;gap:14px;pointer-events:auto}
 .hud-btn,.close-btn{all:unset;cursor:pointer;padding:6px 14px;border-radius:999px;background:rgba(8,14,34,.72);border:1px solid rgba(165,210,255,.28);backdrop-filter:blur(12px);font:600 12px ui-monospace,Menlo,monospace;color:#dce8ff;transition:color .2s,border-color .2s}
 .hud-btn:hover,.close-btn:hover{color:#fff;border-color:#ffd58a}

 .branch-ribbon{position:fixed;top:86px;left:24px;right:24px;z-index:2;display:flex;flex-wrap:wrap;gap:6px 14px;pointer-events:auto}
 .branch-ribbon button{all:unset;cursor:pointer;display:inline-flex;align-items:baseline;gap:6px;padding:4px 12px;border-radius:999px;background:rgba(8,14,36,.64);border:1px solid rgba(155,198,255,.2);backdrop-filter:blur(10px);font:600 13px ui-sans-serif,system-ui;color:#c8daf8;transition:all .2s}
 .branch-ribbon button span{font:500 11px ui-monospace,Menlo,monospace;color:#8fb4e8}
 .branch-ribbon button:hover{color:#fff;border-color:rgba(255,255,255,.45)}
 .branch-ribbon button.on{color:#fff6dc;background:rgba(46,36,18,.72);border-color:#ffd58a;box-shadow:0 0 20px rgba(255,205,112,.3)}

 .bottom-panel{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:3;width:min(860px,calc(100vw - 28px));max-height:42vh;overflow-y:auto;padding:16px 22px;background:linear-gradient(180deg,rgba(8,14,36,.82),rgba(6,10,26,.90));border:1px solid rgba(165,210,255,.28);border-radius:18px;backdrop-filter:blur(18px);box-shadow:0 16px 48px rgba(0,0,0,.6);display:grid;gap:8px}
 .hint{margin:0;color:#d0def8}
 .ver-tabs{display:flex;flex-wrap:nowrap;overflow-x:auto;align-items:center;gap:6px 16px;padding-bottom:2px}
 .ver-tabs button{all:unset;cursor:pointer;font:600 11.5px ui-monospace,Menlo,monospace;color:#9eb6e2;padding-bottom:2px;border-bottom:1.5px solid transparent}
 .ver-tabs button.on{color:#ffe6a8;border-color:#ffd58a}
 .span-tag{margin-left:auto;font:500 11px ui-monospace,Menlo,monospace;color:#8fb4e8}
 .ver-quote{margin:2px 0;font:italic 400 clamp(16px,2.1vw,21px)/1.45 Georgia,'Times New Roman',serif;color:#fff;text-shadow:0 0 22px rgba(255,215,140,.25);overflow-wrap:anywhere}
 .catalyst{margin:0;font-size:13px;color:#ffe09a}
 .ver-bar{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 16px}
 .ver-code{font:500 11px ui-monospace,Menlo,monospace;color:#8fa6d2}
 .evolve-btn{all:unset;cursor:pointer;font:600 13.5px ui-sans-serif,system-ui;color:#ffe29a;border-bottom:1.5px solid rgba(255,213,138,.55);padding-bottom:1px}
 .evolve-btn:hover{color:#fff;border-color:#fff}
 .evolve-form{display:grid;grid-template-columns:1fr auto;gap:12px;align-items:end;margin-top:4px}
 @media(max-width:640px){.evolve-form{grid-template-columns:1fr}.branch-ribbon{top:96px}}
 .evolve-form textarea{width:100%;background:rgba(255,255,255,.06);border:0;border-bottom:1.5px solid #ffd58a;color:#fff;padding:8px 6px;font:14.5px/1.45 ui-sans-serif,system-ui;outline:none;resize:vertical}
 .seal-btn{all:unset;cursor:pointer;padding:8px 14px;border-radius:999px;background:rgba(255,213,138,.18);border:1px solid #ffd58a;color:#fff8e4;font:600 13.5px ui-sans-serif,system-ui;white-space:nowrap}
 .seal-btn:hover:not(:disabled){background:rgba(255,213,138,.32)}
 .err{margin:0;color:#ff9b8a;font-size:13px}
</style>
