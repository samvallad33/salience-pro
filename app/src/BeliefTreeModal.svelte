<script lang="ts">
 // #9 3D "Belief Evolution Tree"
 // Walks Strata's immutable `supersedes` DAG + multi-year topic trajectories and renders
 // a glowing interactive 3D perspective spline tree so you can watch your own mind grow up.
 import {onMount} from 'svelte';
 import type {OwnerMemory} from './lib/desktop/runtime';
 import type {Change} from './lib/rsb';
 import {owner} from './lib/desktop/runtime';
 import {buildBeliefEvolutionTrees,type BeliefTree,type BeliefNode} from './lib/causal-studio';
 import {supersede,cache,mind} from './lib/mind/bus';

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

 // Live 3D perspective rotating spline canvas
 $effect(()=>{
  const canvas=canvasEl;
  const tree=currentTree;
  const sel=activeNodeIdx;
  if(!canvas||!tree)return;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  let raf=0;
  let alive=true;
  const t0=performance.now();

  const render=(now:number)=>{
   if(!alive)return;
   const dpr=Math.min(2,window.devicePixelRatio||1);
   const w=canvas.clientWidth||640;
   const h=canvas.clientHeight||220;
   if(canvas.width!==Math.floor(w*dpr)||canvas.height!==Math.floor(h*dpr)){
    canvas.width=Math.floor(w*dpr);canvas.height=Math.floor(h*dpr);
   }
   ctx.setTransform(dpr,0,0,dpr,0,0);
   ctx.clearRect(0,0,w,h);

   const t=(now-t0)/1000;
   const yaw=Math.sin(t*0.45)*0.28;
   const cy=Math.cos(yaw),sy=Math.sin(yaw);

   const proj=tree.nodes.map((node,idx)=>{
    const rx=node.x*cy-node.z*sy;
    const rz=node.x*sy+node.z*cy;
    const persp=2.3/(2.3-rz*0.6);
    const sx=w*0.5+rx*(w*0.42)*persp;
    const syPos=h*0.54+node.y*(h*0.36)*persp;
    return {sx,sy:syPos,persp,node,idx};
   });

   // Glowing 3D spline backbone connecting every version
   if(proj.length>1){
    ctx.save();
    const grad=ctx.createLinearGradient(proj[0].sx,proj[0].sy,proj[proj.length-1].sx,proj[proj.length-1].sy);
    grad.addColorStop(0,'rgba(148,130,255,0.45)');
    grad.addColorStop(0.55,'rgba(222,165,255,0.8)');
    grad.addColorStop(1,'rgba(255,213,138,0.95)');
    ctx.strokeStyle=grad;
    ctx.lineWidth=2.4;
    ctx.shadowColor='#c89bff';
    ctx.shadowBlur=14;
    ctx.beginPath();
    ctx.moveTo(proj[0].sx,proj[0].sy);
    for(let i=0;i<proj.length-1;i++){
     const a=proj[i],b=proj[i+1];
     const mx=(a.sx+b.sx)/2;
     ctx.bezierCurveTo(mx,a.sy,mx,b.sy,b.sx,b.sy);
    }
    ctx.stroke();
    ctx.restore();

    // Animated stardust pulse flowing oldest -> newest along the spline
    const flowU=(t*0.28)%1;
    const seg=Math.min(proj.length-2,Math.floor(flowU*(proj.length-1)));
    const segU=(flowU*(proj.length-1))-seg;
    const a=proj[seg],b=proj[seg+1];
    const px=a.sx+(b.sx-a.sx)*segU;
    const py=a.sy+(b.sy-a.sy)*segU;
    ctx.fillStyle='#fff3d6';
    ctx.beginPath();
    ctx.arc(px,py,3,0,Math.PI*2);
    ctx.fill();
   }

   // Draw version nodes + year labels
   for(const p of proj){
    const isSel=p.idx===sel;
    const r=(isSel?9:p.node.isCurrent?7.5:5.5)*p.persp;
    const halo=ctx.createRadialGradient(p.sx,p.sy,1,p.sx,p.sy,r*3.6);
    if(p.node.isCurrent||isSel){
     halo.addColorStop(0,'rgba(255,232,170,0.85)');
     halo.addColorStop(0.45,'rgba(255,186,88,0.28)');
    }else{
     halo.addColorStop(0,'rgba(205,178,255,0.65)');
     halo.addColorStop(0.45,'rgba(138,92,255,0.2)');
    }
    halo.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=halo;
    ctx.beginPath();
    ctx.arc(p.sx,p.sy,r*3.6,0,Math.PI*2);
    ctx.fill();

    ctx.fillStyle=isSel?'#fff8e5':p.node.isCurrent?'#ffd58a':'#d9c8ff';
    ctx.beginPath();
    ctx.arc(p.sx,p.sy,r,0,Math.PI*2);
    ctx.fill();

    ctx.fillStyle=isSel?'#fff3d6':'rgba(208,198,236,0.78)';
    ctx.font='600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign='center';
    ctx.fillText(`v${p.node.versionIndex} · ${p.node.yearLabel}`,p.sx,p.sy+r+18);
   }

   raf=requestAnimationFrame(render);
  };
  raf=requestAnimationFrame(render);
  return()=>{alive=false;cancelAnimationFrame(raf);};
 });

 onMount(()=>{void loadHistory();});
</script>

<div class="tree-backdrop" role="dialog" aria-modal="true" aria-label="3D Belief Evolution Tree">
 <section class="tree-stage">
  <header class="head">
   <div>
    <p class="eyebrow">✦ 3D BELIEF EVOLUTION TREE · IMMUTABLE STRATA LINEAGE</p>
    <h2>Watch your mind grow up</h2>
   </div>
   <button class="close" onclick={onClose}>close ✕</button>
  </header>

  {#if loading}
   <p class="hint">Walking immutable Strata supersedes chains…</p>
  {:else if !trees.length}
   <p class="hint">Talk about a person or belief over time—or edit any memory in Your Universe—to grow your first immutable supersedes branch.</p>
  {:else}
   <nav class="topics" aria-label="Belief lineages">
    {#each trees as tr (tr.id)}
     <button class:on={currentTree?.id===tr.id} onclick={()=>{selectedTreeId=tr.id;activeNodeIdx=tr.nodes.length-1;evolving=false;}}>
      {tr.verifiedSupersession?'✦ ':''}{tr.topic}<span>{tr.nodes.length}</span>
     </button>
    {/each}
   </nav>

   {#if currentTree}
    <div class="canvas-wrap">
     <canvas bind:this={canvasEl} aria-label={`3D belief evolution spline for ${currentTree.topic}`}></canvas>
     <p class="span">{currentTree.verifiedSupersession?'Verified immutable supersedes chain':'Chronological belief trajectory'} · {currentTree.spanLabel}</p>
    </div>

    <div class="versions" role="tablist" aria-label="Versions">
     {#each currentTree.nodes as node,idx (node.memory.id)}
      <button role="tab" aria-selected={activeNodeIdx===idx} class:on={activeNodeIdx===idx} onclick={()=>{activeNodeIdx=idx;evolving=false;if(currentTree?.verifiedSupersession)mind.engine?.triggerSupersedesShatter(0.55);}}>
       v{node.versionIndex} · {node.dateLabel}{node.isCurrent?' · current':''}
      </button>
     {/each}
    </div>

    {#if activeNode}
     <article class="detail">
      <p class="ver-meta">
       Version {activeNode.versionIndex} of {currentTree.nodes.length} · {activeNode.dateLabel} · <code>{activeNode.memory.id}</code>
       {#if activeNode.memory.supersededBy} · superseded by <code>{activeNode.memory.supersededBy}</code>{/if}
      </p>
      <blockquote class="ver-text">“{activeNode.memory.content}”</blockquote>
      {#if activeNode.catalyst}
       <p class="catalyst">✦ Catalyst moment: “{activeNode.catalyst}”</p>
      {/if}
      <div class="ver-actions">
       <button class="action" onclick={()=>{evolving=!evolving;evolveText=currentTree.nodes[currentTree.nodes.length-1].memory.content;}}>
        {evolving?'cancel evolution':'✦ evolve this belief (creates immutable supersedes fork)'}
       </button>
      </div>
      {#if evolving}
       <form class="evolve-form" onsubmit={(e)=>{e.preventDefault();void saveEvolution();}}>
        <textarea bind:value={evolveText} rows="3" maxlength="2000" placeholder="How do you see this now? Your earlier wording stays preserved in Strata forever."></textarea>
        <div class="evolve-row">
         <button type="submit" class="primary" disabled={saving||!evolveText.trim()}>{saving?'Sealing new branch…':'Seal new version →'}</button>
        </div>
       </form>
      {/if}
      {#if error}<p class="err">{error}</p>{/if}
     </article>
    {/if}
   {/if}
  {/if}
 </section>
</div>

<style>
 .tree-backdrop{position:fixed;inset:0;z-index:45;background:radial-gradient(circle at 50% 35%,rgba(16,10,34,.95),rgba(4,3,10,.98));backdrop-filter:blur(18px);overflow:auto;display:grid;place-items:center;padding:28px 18px;color:#f2ecff;font:15px/1.55 ui-sans-serif,system-ui,-apple-system,sans-serif}
 .tree-stage{width:min(840px,100%);display:grid;gap:16px}
 .head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
 .eyebrow{margin:0;font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#ffd58a}
 h2{margin:4px 0 0;font:650 clamp(24px,3.6vw,36px)/1.12 ui-sans-serif,system-ui;letter-spacing:-.025em;color:#fff}
 .close{all:unset;cursor:pointer;font:600 13px ui-monospace,Menlo,monospace;color:#b8afd6;padding:4px 2px}
 .close:hover{color:#fff}
 .hint{margin:0;color:#bdb5dc}
 .topics{display:flex;flex-wrap:wrap;gap:6px 18px;border-bottom:1px solid rgba(255,255,255,.1);padding-bottom:10px}
 .topics button{all:unset;cursor:pointer;display:inline-flex;align-items:baseline;gap:6px;font:600 14px ui-sans-serif,system-ui;color:#afa6d0;padding:4px 0;border-bottom:1.5px solid transparent;transition:color .2s,border-color .2s}
 .topics button span{font:500 11px ui-monospace,Menlo,monospace;color:#8e86ad}
 .topics button:hover{color:#fff}
 .topics button.on{color:#ffe6b3;border-color:#ffd58a;text-shadow:0 0 14px rgba(255,213,138,.45)}
 .canvas-wrap{position:relative;width:100%;height:220px}
 canvas{width:100%;height:100%;display:block}
 .span{position:absolute;right:0;bottom:2px;margin:0;font:500 11px ui-monospace,Menlo,monospace;color:#9d94bd}
 .versions{display:flex;flex-wrap:wrap;gap:8px 18px}
 .versions button{all:unset;cursor:pointer;font:500 12px ui-monospace,Menlo,monospace;color:#a59cc7;padding-bottom:3px;border-bottom:1px solid transparent}
 .versions button.on{color:#fff3d6;border-color:#ffd58a}
 .detail{display:grid;gap:10px;padding-top:12px;border-top:1px solid rgba(255,255,255,.1)}
 .ver-meta{margin:0;font:500 11.5px ui-monospace,Menlo,monospace;color:#a69ec9}
 .ver-meta code{color:#ffd58a}
 .ver-text{margin:0;font:italic 400 clamp(18px,2.4vw,24px)/1.45 Georgia,'Times New Roman',serif;color:#fff;text-shadow:0 0 22px rgba(200,165,255,.2)}
 .catalyst{margin:0;font-size:13.5px;color:#ffd98a}
 .ver-actions{display:flex;gap:16px}
 .action{all:unset;cursor:pointer;font:600 13.5px ui-sans-serif,system-ui;color:#d8c8ff;border-bottom:1px solid rgba(216,200,255,.35);padding-bottom:2px}
 .action:hover{color:#fff;border-color:#ffd58a}
 .evolve-form{display:grid;gap:10px;margin-top:4px}
 .evolve-form textarea{width:100%;background:rgba(255,255,255,.04);border:0;border-bottom:1.5px solid rgba(255,213,138,.5);color:#fff;padding:10px 4px;font:15px/1.5 ui-sans-serif,system-ui;outline:none;resize:vertical}
 .primary{all:unset;position:relative;cursor:pointer;padding:6px 2px;color:#fff;font:600 14.5px ui-sans-serif,system-ui;text-shadow:0 0 14px rgba(255,213,138,.6)}
 .primary::after{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;background:linear-gradient(90deg,#ffd58a,#fff3d6 55%,transparent)}
 .err{margin:0;color:#ff9b8a;font-size:13px}
</style>
