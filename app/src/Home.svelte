<script lang="ts">
 // The app's home, one place in two rooms. Talk sits on glass over the Engram
 // Field: the user's own memories as light around a beating heart. What came
 // back holds every raise from any AI, with what to do about it. Light carries
 // every real event between them; nothing here is staged or simulated.
 import {onMount} from 'svelte';
 import {fade} from 'svelte/transition';
 import Talk from './Talk.svelte';
 import Live from './Live.svelte';
 import Menu from './Menu.svelte';
 import Onboarding from './Onboarding.svelte';
 import Import from './Import.svelte';
 import Pro from './Pro.svelte';
 import Orientation from './Orientation.svelte';
 import Settings from './Settings.svelte';
 import {persona,savePersona} from './lib/persona.svelte';
 import {voice} from './lib/voice';
 import {owner,type OwnerMemory} from './lib/desktop/runtime';
 import {changes,score,isHandle,type Change} from './lib/rsb';
 import {machine} from './lib/universe';
 import {MindEngine} from './lib/mind/engine';
 import {fly} from './lib/mind/flight';
 import {mind,asField,panelLeft,NARROW,on,emit,cache,memories,seedSeen,pruneSeen,isSeen,markSeen,tabAnchor,isTalkSave,type CameBackMoment} from './lib/mind/bus';

 type Room={tab:'talk'|'came';receiptId?:string;memoryId?:string};
 // First open (or ?onboard=1): meet Vestige and the companion before Talk.
 if(new URLSearchParams(location.search).get('onboard')==='1')savePersona({onboarded:false,oriented:false});
 const welcome=$derived(!persona.onboarded);
 let room=$state<Room>({tab:new URLSearchParams(location.search).get('view')==='came'?'came':'talk'});
 let stars:HTMLCanvasElement;
 let field:HTMLCanvasElement;
 let gpu=$state(true);
 let narrow=$state(false);
 let unseen=$state<string[]>([]);
 let ignite=$state(0);
 // Off the record: Talk saves nothing until the person turns remembering back on.
 let offRecord=$state(false);
 // Whether this Mac's Vestige answers, read from the owner every few seconds: the ribbon's status light.
 let linked=$state<boolean|null>(null);
 $effect(()=>{
  let alive=true;let timer:ReturnType<typeof setTimeout>;
  const check=()=>owner.status().then(s=>{if(alive)linked=s.connected;}).catch(()=>{if(alive)linked=false;}).finally(()=>{if(alive)timer=setTimeout(check,8000);});
  void check();
  return()=>{alive=false;clearTimeout(timer);};
 });
 // Bring your memories home, opened from the menu over the chat side.
 let bring=$state(false);
 // Salience Pro, opened from Talk's limits, a waiting moment, an import or the menu.
 let pro=$state(false);
 // Settings, opened from the menu, over the chat side.
 let settings=$state(false);
 // The small gold words of a moment ("✦ Tessa came back"), sitting on the orb until its light flies.
 let tag=$state<{key:number;m:CameBackMoment;text:string;x:number;y:number}|null>(null);
 const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const wait=(ms:number)=>new Promise(r=>setTimeout(r,ms));
 const keyOf=(c:{receiptId:string|null;memoryId:string;triggerId:string})=>c.receiptId??`${c.memoryId}:${c.triggerId}`;
 const pretty=(tag:string)=>tag.includes(':')?tag.slice(tag.indexOf(':')+1):tag;
 // Stara's handle joins a raise she picked and names nobody, so her moments say "A memory came back".
 const came=(tag:string)=>isHandle(tag)?'A memory':pretty(tag);

 function goto(next:Room){
  room=next;
  if(next.tab==='came'&&unseen.length){markSeen(unseen);unseen=[];}
 }
 // One universe: changing room moves the camera, the sky never goes away.
 // (The room is read first: an optional call skips its argument while the engine is still loading.)
 $effect(()=>{const r=room.tab==='talk'?'talk':'universe';mind.engine?.setRoom(r);});

 function boostsOf(rows:Change[]){
  const b=new Map<string,number>();
  for(const c of rows)if(c.direction==='raise'&&c.before&&c.after)b.set(c.memoryId,Math.min(1,(b.get(c.memoryId)??0)+(c.after-c.before)/c.before));
  return b;
 }
 const lookup=async(id:string)=>memories.get(id)??await owner.memory(id).then(m=>{cache([m]);return m;}).catch(()=>null);

 // ---------- the moment runner: one came-back at a time ----------
 const queue:CameBackMoment[]=[];
 let running=false;
 /** Another AI's save brought things back: the chat says so in one quiet line per save, however many came back. */
 async function announce(cs:Change[]){
  const ids=[...new Set(cs.map(c=>c.memoryId))];
  const trigger=await lookup(cs[0].triggerId);
  const who=trigger?.source||'Another AI';
  let text=`${who}'s save brought back ${ids.length} memories${isHandle(cs[0].entity)?'':` about ${pretty(cs[0].entity)}`}`;
  if(ids.length===1){const what=(await lookup(ids[0]))?.content??ids[0];text=`${who}'s save brought back "${what.length>60?what.slice(0,59)+'…':what}"`;}
  emit('event',{kind:'raised',text,memoryId:ids[0],receiptId:cs[0].receiptId??undefined});
 }
 function dock(m:CameBackMoment){
  const k=keyOf(m);
  if(room.tab==='came'){markSeen([k]);emit('arrival',m);return;}
  if(!unseen.includes(k))unseen=[...unseen,k];
  ignite++;
 }
 async function play(m:CameBackMoment){
  const [old,trigger]=await Promise.all([m.old??lookup(m.memoryId),m.trigger??lookup(m.triggerId)]);
  const e=mind.engine;
  if(old)e?.place(asField(old));
  const key=Date.now();
  const talk=room.tab==='talk';
  // No field to play in (no WebGPU, hidden window, reduced motion, a narrow Talk): no swell and
  // no flight; the light settles in gold and the moment still reaches the tab or the overview.
  if(!e||document.hidden||still||(narrow&&talk)){
   if(trigger&&m.source==='other')e?.place(asField(trigger));
   e?.settle(m.memoryId);
   // Moment words belong on the sky beside the chat, never over Talk's header (Sam, 2026-10-24).
   const left=panelLeft();
   if(talk&&left>0){tag={key,m,text:`✦ ${came(m.entity)} came back`,x:left/2,y:Math.round(innerHeight*0.22)};setTimeout(()=>{if(tag?.key===key)tag=null;},3000);}
   dock(m);
   return;
  }
  if(m.source==='other'&&trigger){e.comet(asField(trigger));await wait(1100);}
  e.swell(m.memoryId,m.entity);
  await wait(700);
  // In the overview the words are already on the page: the light goes to its hero orb instead.
  if(room.tab==='came'){
   await wait(1500);
   const from=e.release(m.memoryId);
   const hero=()=>{const r=document.querySelector('.horb')?.getBoundingClientRect();return r?{x:r.left+r.width/2,y:r.top+r.height/2,r:r.width/2}:tabAnchor();};
   // A shooting star that dives down onto the hero orb and lands with a burst.
   if(from)await fly({from,to:hero,tone:'gold',duration:1400,impact:'big',
    via:(f,t)=>[{x:f.x+(t.x-f.x)*0.15,y:Math.min(f.y,t.y)-120},{x:t.x+(f.x-t.x)*0.35,y:t.y-160}]});
   dock(m);
   return;
  }
  const words=`✦ ${came(m.entity)} came back`;
  const spot=e.where(m.memoryId);
  if(spot)tag={key,m,text:words,x:spot.x,y:spot.y-spot.r-30};
  // Talk's own card for this exact receipt, when it shows one, is joined to the orb in gold.
  setTimeout(()=>{
   const el=m.source==='talk'&&m.receiptId?document.querySelector(`.talk [data-receipt="${m.receiptId}"]`)?.getBoundingClientRect():null;
   if(el)e.thread({id:m.memoryId},[panelLeft(),el.top+el.height/2],'gold',0.95,0.6);
  },400);
  await wait(1900);
  const from=e.release(m.memoryId);
  if(tag?.key===key)tag=null;
  // The words ride the light to the tab, and it lands with the big burst.
  if(from)await fly({from,to:()=>tabAnchor(),tone:'gold',duration:1100,impact:'big',label:words,
   via:(f,t)=>[{x:f.x,y:Math.max(4,t.y-32)},{x:t.x-70,y:Math.max(4,t.y-32)}]});
  dock(m);
 }
 let playing:CameBackMoment|null=null;
 async function run(){
  if(running)return;
  running=true;
  while(queue.length){playing=queue.shift()!;await play(playing);playing=null;await wait(600);}
  running=false;
 }
 /** A raise that does not get its own moment: its light settles in gold and the tab counts it. */
 function quiet(m:CameBackMoment){
  const t=memories.get(m.triggerId);
  if(t&&m.source==='other')mind.engine?.place(asField(t));
  const o=memories.get(m.memoryId);
  if(o)mind.engine?.place(asField(o));
  mind.engine?.settle(m.memoryId);
  dock(m);
 }
 onMount(()=>{
  const offs=[
   on('offRecord',v=>{offRecord=v;}),
   on('cameBack',m=>{
    // One save gets one moment, however many memories it brought back; the rest settle quietly.
    if(playing?.triggerId===m.triggerId||queue.some(q=>q.triggerId===m.triggerId)){quiet(m);return;}
    queue.push(m);
    // A storm of saves (another AI bulk-saving) plays the newest; the rest go straight to the tab.
    if(queue.length>3)for(const skipped of queue.splice(0,queue.length-1))quiet(skipped);
    void run();
   }),
   on('goto',r=>goto(r)),
   on('bring',()=>{bring=true;settings=false;}),
   on('pro',()=>{pro=true;bring=false;settings=false;}),
   on('settings',()=>{settings=true;bring=false;pro=false;}),
   // History moved in: one light on the tab and the new orbs in the sky, never a flight per memory.
   on('imported',n=>{
    if(!n)return;
    ignite++;
    void owner.field().then(l=>{cache(l.memories);mind.engine?.setMemories(l.memories.map(asField));mind.engine?.wake();}).catch(()=>{});
    emit('event',{kind:'raised',text:`${n} ${n===1?'memory':'memories'} came home`});
   }),
  ];
  const place=()=>{
   const left=panelLeft();
   narrow=innerWidth<NARROW;
   document.documentElement.style.setProperty('--panel-w',`${innerWidth-left}px`);
   document.documentElement.style.setProperty('--field-w',`${left||innerWidth}px`);
   mind.engine?.setPanel(left,narrow);
  };
  place();addEventListener('resize',place);

  // The Engram Field: raw WebGPU. Without it, a quiet starfield stays and every moment still reaches the tab.
  const engine=new MindEngine(field,{reduced:still});
  void engine.ok.then(async ok=>{
   if(!ok){gpu=false;return;}
   document.documentElement.classList.add('gpu');
   mind.attach(engine);place();
   const [list,receipts]=await Promise.all([owner.field().catch(()=>({memories:[] as OwnerMemory[]})),owner.receipts().catch(()=>({receipts:[]}))]);
   cache(list.memories);
   const rows=changes(receipts.receipts);
   const raises=rows.filter(c=>c.direction==='raise');
   engine.setMemories(list.memories.map(asField));
   engine.setBoosts(boostsOf(rows));
   engine.setRoom(room.tab==='talk'?'talk':'universe');engine.wake();engine.loop();
   // Welcome back: what came back while the person was away wears gold and is waiting on the tab.
   seedSeen(raises.map(keyOf));
   const away=raises.filter(c=>!isSeen(keyOf(c)));
   if(away.length){
    unseen=away.map(keyOf);
    setTimeout(()=>engine.flare(away.map(c=>c.memoryId)),2600);
    emit('event',{kind:'away',text:`${away.length} ${away.length===1?'memory':'memories'} came back while you were away`});
   }
  });

  // Field → chat: the orb under the cursor shows in the chat; a click pins it there.
  let hover:string|null=null;
  const move=(e:PointerEvent)=>{
   // In Your universe the whole sky answers the cursor; in Talk only the open side beside the chat.
   const inside=room.tab!=='talk'||(!narrow&&e.clientX<panelLeft());
   mind.engine?.setCursor(e.clientX,e.clientY,inside);
   if(room.tab!=='talk')return;
   const id=inside?mind.engine?.pick(e.clientX,e.clientY)??null:null;
   if(id===hover)return;
   hover=id;
   mind.engine?.focus(id);
   field.style.cursor=id?'pointer':'';
   emit('hover',id);
   const m=id?memories.get(id):undefined;
   emit('peek',m?{memory:m,pinned:false}:null);
  };
  const click=()=>{const m=hover?memories.get(hover):undefined;if(m)emit('peek',{memory:m,pinned:true});};
  addEventListener('pointermove',move);
  field.addEventListener('click',click);

  // Presence: after a minute without input the heart rests; any input wakes it with a beat.
  let idle:ReturnType<typeof setTimeout>;
  const poke=()=>{mind.engine?.setIdle(false);clearTimeout(idle);idle=setTimeout(()=>mind.engine?.setIdle(true),60000);};
  poke();addEventListener('pointermove',poke);addEventListener('keydown',poke);

  // A quiet 2D starfield, only when this Mac can't run the WebGPU sky.
  const ctx=stars.getContext('2d');let frame=0;
  const dots=Array.from({length:220},()=>({x:Math.random(),y:Math.random(),r:Math.random()*1.3+.2,p:Math.random()*6.28}));
  const draw=(t:number)=>{
   frame=0;
   if(!ctx||gpu){frame=requestAnimationFrame(draw);return;}
   const w=stars.width=innerWidth*devicePixelRatio,h=stars.height=innerHeight*devicePixelRatio;
   ctx.clearRect(0,0,w,h);
   for(const s of dots){ctx.globalAlpha=.25+.55*(still?.6:(.5+.5*Math.sin(t/1400+s.p)));ctx.fillStyle='#dfe6ff';ctx.beginPath();ctx.arc(s.x*w,s.y*h,s.r*devicePixelRatio,0,6.29);ctx.fill();}
   if(!still)frame=requestAnimationFrame(draw);
  };
  frame=requestAnimationFrame(draw);

  // Every change in the store. Talk plays its own raises; anything else came from another AI.
  let knownReceipts:Set<string>|null=null,knownMemories:Set<string>|null=null,newestAt=0,alive=true,timer:ReturnType<typeof setTimeout>;
  const watch=async()=>{
   try{
    if(!mind.busy){
     const [r,f]=await Promise.all([owner.receipts(),owner.field()]);
     const rows=changes(r.receipts);
     cache(f.memories);
     pruneSeen(rows.map(keyOf));
     // Raises Talk already played are skipped; a Talk save whose reply failed still plays, as Talk's, never as another AI's.
     const fresh=knownReceipts?rows.filter(c=>c.direction==='raise'&&!knownReceipts!.has(keyOf(c))&&!mind.isOwn(c.triggerId)).reverse():[];
     const triggers=new Set(fresh.map(c=>c.triggerId));
     const at=(m:OwnerMemory)=>Date.parse(m.createdAt)||0;
     if(knownMemories){
      // A plain save from another AI: teal light in from the edge, and a quiet line in the chat.
      // Only memories newer than any seen before count, so the newest-200 window shifting never announces an old one.
      // The gate's own receipts are bookkeeping, never something to tell the person about.
      for(const m of f.memories.filter(m=>!knownMemories!.has(m.id)&&at(m)>newestAt&&!isTalkSave(m.id)&&!triggers.has(m.id)&&!machine(m)).slice(0,3).reverse()){
       if(room.tab==='talk')mind.engine?.comet(asField(m));else mind.engine?.place(asField(m));
       emit('event',{kind:'other',text:`${m.source||'Another AI'} just remembered: ${((t:string)=>t.length>90?t.slice(0,89)+'…':t)(voice(m.content,persona.user))}`,memoryId:m.id});
      }
     }
     const bySave=new Map<string,Change[]>();
     for(const c of fresh)if(!isTalkSave(c.triggerId))bySave.set(c.triggerId,[...(bySave.get(c.triggerId)??[]),c]);
     for(const cs of bySave.values())void announce(cs);
     for(const c of fresh)emit('cameBack',{memoryId:c.memoryId,triggerId:c.triggerId,entity:c.entity,before:c.before,after:c.after,receiptId:c.receiptId,source:isTalkSave(c.triggerId)?'talk':'other'});
     if(knownReceipts)mind.engine?.setBoosts(boostsOf(rows));
     knownReceipts=new Set(rows.map(keyOf));
     knownMemories=new Set(f.memories.map(m=>m.id));
     newestAt=Math.max(newestAt,...f.memories.map(at));
    }
   }catch{/* owner offline: the rooms say so */}
   if(alive)timer=setTimeout(watch,4000);
  };
  void watch();
  return()=>{offs.forEach(off=>off());alive=false;clearTimeout(timer);clearTimeout(idle);cancelAnimationFrame(frame);removeEventListener('resize',place);removeEventListener('pointermove',move);removeEventListener('pointermove',poke);removeEventListener('keydown',poke);mind.detach();engine.destroy();};
 });
</script>

<svelte:head><title>Vestige</title></svelte:head>
<svelte:window onkeydown={e=>{if(e.key==='Escape'&&(settings||bring||pro)&&!e.defaultPrevented){e.preventDefault();settings=false;bring=false;pro=false;}}}/>
<canvas class="sky" bind:this={stars} aria-hidden="true"></canvas>
<div class="nebula" aria-hidden="true"></div>
<canvas class="field" class:off={!gpu} bind:this={field} aria-hidden="true"></canvas>

<nav aria-label="Vestige" class:hidden={welcome} inert={welcome}>
 <Menu bind:offRecord/>
 <button class="tab-came" class:calling={unseen.length>0} class:on={room.tab==='came'} aria-current={room.tab==='came'?'page':undefined}
  aria-label={unseen.length?`Universe, ${unseen.length} came back`:'Universe'} onclick={()=>goto({tab:'came'})}>
  {#key ignite}<span class="tab-orb" class:ignite={ignite>0} aria-hidden="true"></span>{/key}
  Universe
  {#if unseen.length}<span class="badge" aria-hidden="true">{unseen.length}</span>{/if}
 </button>
 <button class:on={room.tab==='talk'} aria-current={room.tab==='talk'?'page':undefined} onclick={()=>goto({tab:'talk'})}>Talk</button>
 <button onclick={()=>{goto({tab:'came'});emit('section','ais');}}>Connections</button>
 <button class="gear" class:on={settings} aria-label="Settings" title="Settings" onclick={()=>{settings=!settings;bring=false;pro=false;}}>
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9M4 12h3M11 12h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/><circle cx="9" cy="12" r="2"/></svg>
 </button>
 <span class="live" class:on={linked===true} class:off={linked===false} role="status"
  aria-label={linked===null?'Checking your Vestige':linked?'Your Vestige is connected':'Your Vestige is not answering'}
  title={linked===null?'Checking your Vestige':linked?'Your Vestige is connected':'Your Vestige is not answering'}></span>
</nav>

<!-- Talk stays mounted so a turn in flight keeps its reply while the person looks at What came back. -->
<div class="room talkroom" class:away={room.tab!=='talk'||welcome} inert={room.tab!=='talk'||welcome||bring||pro||settings}><Talk/></div>
{#if bring&&!welcome}<div class="bringroom" role="dialog" aria-modal="true" aria-label="Bring your memories home" transition:fade={{duration:still?0:220}}><button class="x" aria-label="Close" onclick={()=>bring=false}>×</button><div class="roomscroll"><Import onDone={()=>bring=false}/></div></div>{/if}
 {#if settings&&!welcome}<div class="bringroom" role="dialog" aria-modal="true" aria-label="Settings" transition:fade={{duration:still?0:220}}><button class="x" aria-label="Close" onclick={()=>settings=false}>×</button><div class="roomscroll"><Settings recording={!offRecord} onDone={()=>settings=false}/></div></div>{/if}
 {#if pro&&!welcome}<div class="bringroom" role="dialog" aria-modal="true" aria-label="Salience Pro" transition:fade={{duration:still?0:220}}><button class="x" aria-label="Close" onclick={()=>pro=false}>×</button><div class="roomscroll"><Pro onDone={()=>pro=false}/></div></div>{/if}
{#if welcome}<div out:fade={{duration:still?0:400}}><Onboarding/></div>{/if}
<!-- Once, after the welcome: what the heart, Your universe and Talk are, each pointed at by a thread of light. -->
{#if !welcome&&!persona.oriented&&room.tab==='talk'&&!narrow&&!bring&&!pro&&!settings}<Orientation/>{/if}
{#if room.tab==='came'}
 <div class="room" in:fade={{duration:still?0:260,delay:still?0:120}} out:fade={{duration:still?0:120}}><Live focusReceipt={room.receiptId} focusMemory={room.memoryId}/></div>
{/if}

{#if tag&&room.tab==='talk'}
 {#key tag.key}
  <button class="cameword" style:left={`${tag.x}px`} style:top={`${tag.y}px`} aria-live="polite"
   onclick={()=>goto({tab:'came',receiptId:tag?.m.receiptId??undefined})}>{tag.text}</button>
 {/key}
{/if}

<style>
 :global(html),:global(body){margin:0;background:#04040a;color:#e8e6f4;font:15px/1.6 ui-sans-serif,system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
 .sky{position:fixed;inset:0;width:100vw;height:100vh;z-index:0}
 .field{position:fixed;inset:0;width:100vw;height:100vh;z-index:0;background:#04040a;transition:opacity .32s ease}
 .field.off{opacity:0;pointer-events:none}
 .nebula{position:fixed;inset:0;z-index:0;pointer-events:none;background:
  radial-gradient(ellipse 60% 45% at 78% 18%,#3a1f6b55,transparent 70%),
  radial-gradient(ellipse 50% 40% at 12% 85%,#0f4a5a44,transparent 70%)}
 .room{position:relative;z-index:1}
 /* The close mark keeps its own band above the scrolling page, so nothing ever slides under it. */
 .bringroom{position:fixed;top:0;right:0;bottom:0;width:min(600px,42vw);z-index:25;box-sizing:border-box;display:flex;flex-direction:column;background:linear-gradient(180deg,#070510f2,#050409f7);backdrop-filter:blur(18px);border-left:1px solid #2e2450}
 .roomscroll{flex:1;min-height:0;overflow-y:auto;padding:12px 40px 40px}
 .bringroom .x{all:unset;flex:none;align-self:flex-end;margin:14px 18px 0 0;padding:4px 6px;cursor:pointer;font-size:22px;line-height:1;color:#cdb8ff;transition:color .2s,text-shadow .2s}
 .bringroom .x:hover,.bringroom .x:focus-visible{color:#fff;text-shadow:0 0 12px #b48cff}
 @media (max-width:900px){.bringroom{width:100%}.roomscroll{padding:12px 20px 32px}.bringroom .x{margin-right:10px}}
 .talkroom{transition:opacity .2s ease,visibility 0s}
 .talkroom.away{opacity:0;visibility:hidden;transition:opacity .12s ease,visibility 0s .12s}
 /* The navigation ribbon: a band of violet light that belongs to the sky, not a black pill. */
 nav.hidden{opacity:0;pointer-events:none}
 nav{transition:opacity .4s;position:fixed;top:14px;right:calc(var(--panel-w,600px) / 2);transform:translateX(min(50%,calc(var(--panel-w,600px) / 2 - 12px)));z-index:10;display:flex;align-items:center;gap:2px;padding:4px 12px 4px 4px;border-radius:999px;background:linear-gradient(100deg,#2a1c5a59,#5b3fb040 45%,#2a1c5a59);border:1px solid #b9a3ff2e;backdrop-filter:blur(18px) saturate(1.4);box-shadow:0 0 40px #8a5cff26,inset 0 1px 0 #ffffff14;animation:ribbon 9s ease-in-out infinite}
 @keyframes ribbon{50%{box-shadow:0 0 56px #8a5cff40,inset 0 1px 0 #ffffff1f}}
 nav .gear{padding:8px 10px}
 nav .gear svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 4px #b48cff66)}
 nav .gear:hover svg,nav .gear.on svg{filter:drop-shadow(0 0 7px #d9c6ff)}
 nav .live{width:7px;height:7px;margin-left:8px;border-radius:50%;background:#77729a}
 nav .live.on{background:#6ff3d6;box-shadow:0 0 10px #6ff3d6}
 nav .live.off{background:#ff9b8a;box-shadow:0 0 10px #ff9b8a}
 nav button{all:unset;cursor:pointer;display:flex;align-items:center;padding:8px 16px;border-radius:999px;font:600 12.5px ui-sans-serif,system-ui;color:#a9a5c2;white-space:nowrap}
 nav button:hover,nav button:focus-visible{color:#fff}
 nav button{position:relative}
 nav button.on{color:#fff;background:radial-gradient(ellipse at 50% 120%,#b48cff55,transparent 70%);text-shadow:0 0 14px #d9c6ff}
 nav button.on::after{content:'';position:absolute;left:22%;right:22%;bottom:3px;height:2px;border-radius:2px;background:linear-gradient(90deg,transparent,#e2d6ff,transparent);box-shadow:0 0 8px #c69aff}
 /* The ✦ of What came back is an orb: light that came back docks here. */
 .tab-orb{display:inline-block;width:10px;height:10px;margin-right:8px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff 0,#b48cff 45%,#3a2470 100%);box-shadow:0 0 8px #b48cff99}
 .calling{color:#ffe2a8!important;text-shadow:0 0 14px #ffd58a;animation:call 2.4s ease-in-out 25}
 .calling .tab-orb{background:radial-gradient(circle at 35% 30%,#fff 0,#ffd58a 45%,#7a5418 100%);box-shadow:0 0 12px #ffd58a}
 .tab-orb.ignite{animation:ignite .6s cubic-bezier(.2,.7,.1,1)}
 @keyframes ignite{40%{transform:scale(1.8);box-shadow:0 0 26px #ffd58a,0 0 60px #ffb04a88}}
 .badge{margin-left:8px;color:#ffd58a;font:700 10px/16px ui-monospace,Menlo,monospace;text-shadow:0 0 10px #ffb04a;animation:pop .3s cubic-bezier(.3,1.6,.5,1)}
 @keyframes pop{from{transform:scale(0)}}
 /* Light that travels between field and chat (lib/mind/flight.ts). */
 :global(.flight){position:fixed;left:0;top:0;z-index:40;border-radius:50%;pointer-events:none;will-change:transform}
 :global(.flight.gold){background:radial-gradient(circle at 35% 30%,#fff 0,#ffd58a 30%,#ffb04a00 72%);box-shadow:0 0 18px #ffd58a,0 0 40px #ffb04a55}
 :global(.flight.violet){background:radial-gradient(circle at 35% 30%,#fff 0,#c9b0ff 32%,#8a5cff00 72%);box-shadow:0 0 16px #b48cff}
 :global(.flight.teal){background:radial-gradient(circle at 35% 30%,#fff 0,#6ff3d6 32%,#0b2e2800 72%);box-shadow:0 0 16px #6ff3d6}
 :global(.flight.ghost){box-shadow:none}
 :global(.flight-label){position:fixed;left:0;top:0;z-index:41;pointer-events:none;white-space:nowrap;font:600 12px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;color:#ffe2a8;text-shadow:0 0 12px #ffb04a,0 0 2px #000;will-change:transform,opacity}
 /* The words of a moment, gold light on the sky: no plate behind them. */
 .cameword{all:unset;position:fixed;z-index:6;transform:translate(-50%,-50%);color:#ffe2a8;font:600 12px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;text-shadow:0 0 14px #ffb04a,0 0 2px #000;cursor:pointer;animation:wordin .5s cubic-bezier(.2,.7,.2,1) both}
 .cameword:hover,.cameword:focus-visible{color:#fff3d6;text-shadow:0 0 20px #ffb04a}
 @keyframes wordin{from{opacity:0;transform:translate(-50%,-30%) scale(.9)}}
 /* A landing comet's tail: soft, so the ghosts read as one streak of light. */
 :global(.flight.ghost.tail){filter:blur(3px)}
 /* The landing burst (flight.ts burst): a flash, rings and sparks, all local to the spot it hit. */
 :global(.flight-flash),:global(.flight-ring),:global(.flight-spark){position:fixed;left:0;top:0;z-index:41;border-radius:50%;pointer-events:none;will-change:transform,opacity}
 :global(.flight-flash.gold){background:radial-gradient(circle,#fff 0,#ffe7b0 25%,#ffb04a88 50%,#ffb04a00 72%);mix-blend-mode:screen}
 :global(.flight-ring.gold){border:2px solid #ffd58a;box-shadow:0 0 18px #ffb04a,inset 0 0 12px #ffd58a88}
 :global(.flight-spark.gold){background:#fff3d6;box-shadow:0 0 8px #ffd58a,0 0 16px #ffb04a}
 :global(.flight-flash.violet),:global(.flight-flash.teal){background:radial-gradient(circle,#fff 0,#d9c6ff88 40%,#8a5cff00 72%);mix-blend-mode:screen}
 :global(.flight-ring.violet),:global(.flight-ring.teal){border:2px solid #c9b0ff;box-shadow:0 0 14px #8a5cff}
 :global(.flight-spark.violet),:global(.flight-spark.teal){background:#efe8ff;box-shadow:0 0 8px #b48cff}
 @media (prefers-reduced-motion:reduce){.cameword,.calling,.badge,.tab-orb.ignite{animation:none}}

</style>
