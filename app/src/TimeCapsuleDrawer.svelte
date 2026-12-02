<script lang="ts">
 // #5 Event-Locked "Time Capsule Stars" — Interactive WebGPU Sapphire Star Forge
 // Translucent over the live WebGPU cosmos so you see your real orbiting stars behind the forge.
 // Typing feeds live glowing stardust particles into the spinning 3D crystalline sapphire star;
 // sealing launches a shooting-star comet straight from the forge into orbit!
 import {onMount} from 'svelte';
 import {
  listTimeCapsules,sealTimeCapsule,decryptTimeCapsule,deleteTimeCapsule,evaluateTimeCapsules,
  type SealedCapsule,type DecryptedCapsule,type CapsuleUnlockMode
 } from './lib/web/time-capsules';
 import {mind} from './lib/mind/bus';
 import {burst,fly} from './lib/mind/flight';

 let {onClose,onCapsulesChanged,onDetonate}:{onClose:()=>void;onCapsulesChanged?:(sealed:SealedCapsule[])=>void;onDetonate?:(cap:DecryptedCapsule)=>void}=$props();

 let capsules=$state<SealedCapsule[]>([]);
 let decryptedMap=$state<Record<string,DecryptedCapsule>>({});
 let title=$state('');
 let message=$state('');
 let unlockMode=$state<CapsuleUnlockMode>('trigger');
 let triggerPhrase=$state('');
 let triggerEntity=$state('');
 let unlockDate=$state('');
 let testPhrase=$state('');
 let statusMsg=$state('');
 let error=$state('');
 let busy=$state(false);
 let forgeCanvas:HTMLCanvasElement|undefined=$state();

 // Interactive 3D Sapphire Star Forge physics
 let forgeSpin=$state(0);
 let forgeEnergy=$state(0.25);
 type Spark={ang:number;rad:number;spd:number;sz:number};
 let forgeSparks:Spark[]=[];

 function feedStardust(){
  forgeEnergy=Math.min(1.4,forgeEnergy+0.14);
  for(let i=0;i<5;i++){
   forgeSparks.push({ang:Math.random()*Math.PI*2,rad:95+Math.random()*45,spd:1.6+Math.random()*1.4,sz:1.4+Math.random()*1.8});
  }
  if(forgeSparks.length>90)forgeSparks=forgeSparks.slice(-90);
  mind.engine?.keystroke(innerHeight*0.35);
 }

 function onForgeMove(e:PointerEvent){
  if(!forgeCanvas)return;
  const r=forgeCanvas.getBoundingClientRect();
  const nx=((e.clientX-r.left)/r.width-0.5)*2;
  forgeSpin+=nx*0.08;
  forgeEnergy=Math.min(1.2,forgeEnergy+0.02);
 }

 $effect(()=>{
  const canvas=forgeCanvas;
  if(!canvas)return;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  let raf=0,alive=true;
  let last=performance.now();

  const draw=(now:number)=>{
   if(!alive)return;
   const dt=Math.min(0.05,(now-last)/1000);last=now;
   const t=now/1000;
   const dpr=Math.min(2,window.devicePixelRatio||1);
   const w=canvas.clientWidth||320,h=canvas.clientHeight||170;
   if(canvas.width!==Math.floor(w*dpr)||canvas.height!==Math.floor(h*dpr)){
    canvas.width=Math.floor(w*dpr);canvas.height=Math.floor(h*dpr);
   }
   ctx.setTransform(dpr,0,0,dpr,0,0);
   ctx.clearRect(0,0,w,h);

   forgeEnergy=Math.max(0.22,forgeEnergy*Math.exp(-dt*1.4));
   const cx=w/2,cy=h/2;
   const fillBoost=Math.min(1,(title.length+message.length)/80);
   const eLvl=forgeEnergy+fillBoost*0.55;

   // Outer sapphire nebula halo
   const halo=ctx.createRadialGradient(cx,cy,4,cx,cy,76+eLvl*22);
   halo.addColorStop(0,`rgba(195,238,255,${0.55+eLvl*0.25})`);
   halo.addColorStop(0.38,`rgba(68,162,255,${0.32+eLvl*0.18})`);
   halo.addColorStop(0.75,'rgba(36,88,215,0.08)');
   halo.addColorStop(1,'rgba(0,0,0,0)');
   ctx.fillStyle=halo;
   ctx.beginPath();ctx.arc(cx,cy,76+eLvl*22,0,Math.PI*2);ctx.fill();

   // Dual 3D tilted astrolabe rings
   for(let ring=0;ring<2;ring++){
    ctx.save();
    ctx.translate(cx,cy);
    ctx.rotate((ring===0?1:-1)*(t*0.55+forgeSpin)+ring*1.1);
    ctx.scale(1,ring===0?0.42:0.54);
    ctx.strokeStyle=ring===0?'rgba(135,215,255,0.58)':'rgba(255,220,148,0.42)';
    ctx.lineWidth=1.3;
    ctx.beginPath();ctx.arc(0,0,46+ring*12,0,Math.PI*2);ctx.stroke();
    ctx.restore();
   }

   // Spiraling keystroke stardust being absorbed into the sapphire core
   const kept:Spark[]=[];
   for(const sp of forgeSparks){
    sp.rad-=dt*78*sp.spd;
    sp.ang+=dt*3.2;
    if(sp.rad>6){
     kept.push(sp);
     const sx=cx+Math.cos(sp.ang)*sp.rad;
     const sy=cy+Math.sin(sp.ang)*sp.rad*0.68;
     ctx.fillStyle=sp.rad<26?'#fff8e2':'#8fd8ff';
     ctx.beginPath();ctx.arc(sx,sy,sp.sz,0,Math.PI*2);ctx.fill();
    }
   }
   forgeSparks=kept;

   // 8-point crystalline diffraction spikes
   const spikeLen=28+eLvl*20+Math.sin(t*3.2)*4;
   ctx.strokeStyle='rgba(225,246,255,0.92)';
   ctx.lineWidth=1.8;
   ctx.beginPath();
   ctx.moveTo(cx-spikeLen,cy);ctx.lineTo(cx+spikeLen,cy);
   ctx.moveTo(cx,cy-spikeLen*0.82);ctx.lineTo(cx,cy+spikeLen*0.82);
   ctx.stroke();

   ctx.strokeStyle='rgba(135,210,255,0.62)';
   ctx.lineWidth=1.1;
   const dLen=spikeLen*0.52;
   ctx.beginPath();
   ctx.moveTo(cx-dLen,cy-dLen);ctx.lineTo(cx+dLen,cy+dLen);
   ctx.moveTo(cx+dLen,cy-dLen);ctx.lineTo(cx-dLen,cy+dLen);
   ctx.stroke();

   // Molten white-sapphire diamond core
   ctx.fillStyle='#ffffff';
   ctx.beginPath();ctx.arc(cx,cy,6.5+eLvl*2.4,0,Math.PI*2);ctx.fill();

   raf=requestAnimationFrame(draw);
  };
  raf=requestAnimationFrame(draw);
  return()=>{alive=false;cancelAnimationFrame(raf);};
 });

 async function refresh(){
  capsules=listTimeCapsules();
  onCapsulesChanged?.(capsules.filter(c=>c.status==='sealed'));
  const dec:Record<string,DecryptedCapsule>={};
  for(const c of capsules){
   if(c.status==='unlocked'){
    try{dec[c.id]=await decryptTimeCapsule(c);}catch{/* skip */}
   }
  }
  decryptedMap=dec;
 }

 async function seal(){
  error='';statusMsg='';busy=true;
  try{
   await sealTimeCapsule({title,message,unlockMode,triggerPhrase,triggerEntity,unlockDate});
   if(forgeCanvas){
    const r=forgeCanvas.getBoundingClientRect();
    const fx=r.left+r.width/2,fy=r.top+r.height/2;
    burst({x:fx,y:fy,r:26},'teal','big');
    void fly({
     from:{x:fx,y:fy,r:7},
     to:()=>({x:innerWidth*0.24,y:innerHeight*0.28,r:5}),
     tone:'teal',
     duration:1050,
     impact:'small',
     label:'✦ Sapphire star in orbit',
    });
   }
   title='';message='';triggerPhrase='';triggerEntity='';unlockDate='';
   statusMsg='Sealed with local AES-GCM-256. Watch your sapphire star orbiting in the WebGPU sky behind you.';
   await refresh();
  }catch(e){error=e instanceof Error?e.message:String(e);}
  finally{busy=false;}
 }

 async function runSyntheticTrigger(){
  if(!testPhrase.trim())return;
  error='';statusMsg='';
  const hits=await evaluateTimeCapsules({message:testPhrase.trim()});
  await refresh();
  if(hits.length){
   statusMsg=`✦ ${hits.length} sapphire star${hits.length===1?'':'s'} unlocked via deterministic trigger!`;
   testPhrase='';
   onDetonate?.(hits[0]);
  }else{
   statusMsg='No sealed capsule matched that phrase — every sapphire star stayed encrypted.';
  }
 }

 function remove(id:string){
  deleteTimeCapsule(id);
  void refresh();
 }

 onMount(()=>{
  mind.engine?.setRoom('universe');
  void refresh();
 });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<div class="forge-backdrop" role="dialog" aria-modal="true" aria-label="Seal a Time Capsule Star" tabindex="-1" onclick={(e)=>{if(e.target===e.currentTarget)onClose();}}>
 <section class="forge-stage">
  <header class="head">
   <div>
    <p class="eyebrow">✦ INTERACTIVE SAPPHIRE STAR FORGE · LOCAL AES-GCM-256</p>
    <h2>Seal a star for future-you</h2>
   </div>
   <button class="close" onclick={onClose}>Back ✕</button>
  </header>

  <!-- Interactive 60fps Crystalline Sapphire Star Forge over the live WebGPU sky -->
  <div class="forge-orb-wrap">
   <canvas bind:this={forgeCanvas} onpointermove={onForgeMove} onclick={()=>{feedStardust();}}
    aria-label="Interactive 3D Sapphire Star Forge — type below or tap to feed stardust"></canvas>
   <p class="forge-caption">{capsules.filter(c=>c.status==='sealed').length} dormant sapphire {capsules.filter(c=>c.status==='sealed').length===1?'star':'stars'} orbiting your live sky</p>
  </div>

  <form class="seal-form" onsubmit={(e)=>{e.preventDefault();void seal();}}>
   <input bind:value={title} oninput={feedStardust} maxlength="80" placeholder="Star title (e.g., Read this before you doubt yourself)"/>
   <textarea bind:value={message} oninput={feedStardust} rows="3" maxlength="2000" placeholder="Write the letter from past-you… every word feeds stardust into the sapphire core above."></textarea>

   <div class="mode-row">
    <button type="button" class:on={unlockMode==='trigger'} onclick={()=>unlockMode='trigger'}>✦ Causal state trigger</button>
    <button type="button" class:on={unlockMode==='date'} onclick={()=>unlockMode='date'}>◷ Calendar date</button>
   </div>

   {#if unlockMode==='trigger'}
    <div class="trigger-grid">
     <input bind:value={triggerPhrase} oninput={feedStardust} maxlength="120" placeholder="Trigger words (e.g., terrified launch)"/>
     <input bind:value={triggerEntity} oninput={feedStardust} maxlength="60" placeholder="Optional person/topic (e.g., person:Elena)"/>
    </div>
   {:else}
    <input type="date" bind:value={unlockDate}/>
   {/if}

   <div class="actions">
    <button type="submit" class="primary" disabled={busy||!message.trim()||(unlockMode==='trigger'&&!triggerPhrase.trim()&&!triggerEntity.trim())||(unlockMode==='date'&&!unlockDate)}>{busy?'Encrypting…':'✦ Launch sapphire star into orbit'}</button>
   </div>
  </form>

  {#if statusMsg}<p class="ok" role="status">{statusMsg}</p>{/if}
  {#if error}<p class="err" role="alert">{error}</p>{/if}

  {#if capsules.some(c=>c.status==='sealed')}
   <form class="test-bar" onsubmit={(e)=>{e.preventDefault();void runSyntheticTrigger();}}>
    <input bind:value={testPhrase} placeholder="Test live detonation now (type matching trigger words)…"/>
    <button type="submit">Ignite trigger →</button>
   </form>
  {/if}

  {#if capsules.length}
   <div class="list">
    {#each capsules as cap (cap.id)}
     <article class="item" class:unlocked={cap.status==='unlocked'}>
      <div class="item-top">
       <span class="star-dot" class:open={cap.status==='unlocked'} aria-hidden="true"></span>
       <div class="item-info">
        <p class="item-label">{cap.status==='unlocked' ? (decryptedMap[cap.id]?.title || 'Unlocked star') : cap.label}</p>
        <p class="item-meta">
         {cap.status==='sealed' ? `AES-GCM SEALED · ${new Date(cap.createdAt).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})} · ${cap.ciphertext.slice(0,18)}…` : `UNLOCKED${cap.unlockedAt?` · ${new Date(cap.unlockedAt).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})}`:''} · ${cap.unlockedBy || ''}`}
        </p>
       </div>
       <button class="rm" onclick={()=>remove(cap.id)}>remove</button>
      </div>
      {#if cap.status==='unlocked' && decryptedMap[cap.id]}
       <blockquote class="revealed">“{decryptedMap[cap.id].message}”</blockquote>
      {/if}
     </article>
    {/each}
   </div>
  {/if}
 </section>
</div>

<style>
 /* Translucent sapphire veil over the live WebGPU galaxy — never an opaque wall! */
 .forge-backdrop{position:fixed;inset:0;z-index:45;background:radial-gradient(circle at 50% 22%,rgba(16,38,88,.42),rgba(5,10,28,.64));backdrop-filter:blur(8px);overflow:auto;display:grid;place-items:center;padding:24px 16px;color:#f0f5ff;font:15px/1.55 ui-sans-serif,system-ui,-apple-system,sans-serif}
 .forge-stage{width:min(720px,100%);padding:22px 26px;background:linear-gradient(180deg,rgba(8,15,38,.76),rgba(5,9,24,.86));border:1px solid rgba(135,205,255,.28);border-radius:20px;backdrop-filter:blur(16px);box-shadow:0 20px 64px rgba(0,0,0,.6);display:grid;gap:14px}
 .head{display:flex;justify-content:space-between;align-items:flex-start;gap:14px}
 .eyebrow{margin:0;font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#84d0ff}
 h2{margin:4px 0 0;font:650 clamp(24px,3.4vw,34px)/1.12 ui-sans-serif,system-ui;letter-spacing:-.025em;color:#fff}
 .close{all:unset;cursor:pointer;padding:5px 12px;border-radius:999px;border:1px solid rgba(155,205,255,.28);font:600 12px ui-monospace,Menlo,monospace;color:#cfe4ff}
 .close:hover{color:#fff;border-color:#ffd58a}

 .forge-orb-wrap{display:grid;justify-items:center;gap:2px}
 .forge-orb-wrap canvas{width:min(360px,100%);height:156px;display:block;cursor:pointer}
 .forge-caption{margin:0;font:500 11.5px ui-monospace,Menlo,monospace;color:#9bc8f5}

 .seal-form{display:grid;gap:12px}
 input,textarea{width:100%;background:rgba(255,255,255,.04);border:0;border-bottom:1.5px solid rgba(132,208,255,.38);color:#fff;padding:8px 6px;font:14.5px/1.45 ui-sans-serif,system-ui;outline:none}
 input:focus,textarea:focus{border-color:#84d0ff;background:rgba(132,208,255,.07)}
 input::placeholder,textarea::placeholder{color:#8fa6cf}
 .mode-row{display:flex;flex-wrap:wrap;gap:20px}
 .mode-row button{all:unset;cursor:pointer;font:600 13px ui-sans-serif,system-ui;color:#9ab2dc;padding-bottom:3px;border-bottom:1.5px solid transparent}
 .mode-row button.on{color:#e2f3ff;border-color:#84d0ff;text-shadow:0 0 12px rgba(132,208,255,.6)}
 .trigger-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
 @media(max-width:600px){.trigger-grid{grid-template-columns:1fr}.forge-stage{padding:18px 16px}}
 .primary{all:unset;position:relative;cursor:pointer;padding:7px 2px;color:#fff;font:600 15px ui-sans-serif,system-ui;text-shadow:0 0 18px rgba(132,208,255,.8)}
 .primary::after{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;background:linear-gradient(90deg,#6ec2ff,#fff3d6 60%,transparent);box-shadow:0 0 14px #52b2ff}
 .ok{margin:0;color:#82f9dc;font-size:13.5px}
 .err{margin:0;color:#ff9b8a;font-size:13.5px}
 .test-bar{display:flex;gap:12px;align-items:center;padding-top:8px;border-top:1px solid rgba(132,208,255,.2)}
 .test-bar button{all:unset;cursor:pointer;white-space:nowrap;font:600 13px ui-monospace,Menlo,monospace;color:#ffd98a}
 .test-bar button:hover{color:#fff}
 .list{display:grid;gap:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,.12);max-height:220px;overflow-y:auto}
 .item{display:grid;gap:6px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.07)}
 .item-top{display:flex;align-items:center;gap:12px}
 .star-dot{width:10px;height:10px;border-radius:50%;background:#5ab2ff;box-shadow:0 0 14px #5ab2ff,0 0 28px rgba(90,178,255,.65);flex:none}
 .star-dot.open{background:#ffd58a;box-shadow:0 0 14px #ffd58a,0 0 28px rgba(255,190,85,.65)}
 .item-info{flex:1;min-width:0}
 .item-label{margin:0;font-weight:600;color:#f5f9ff}
 .item-meta{margin:2px 0 0;font:11px ui-monospace,Menlo,monospace;color:#9cb8e8}
 .rm{all:unset;cursor:pointer;font:500 11.5px ui-monospace,Menlo,monospace;color:#8ca2cb}
 .rm:hover{color:#ff9b8a}
 .revealed{margin:4px 0 0 22px;font:italic 400 16px/1.5 Georgia,'Times New Roman',serif;color:#fff4dc}
</style>
