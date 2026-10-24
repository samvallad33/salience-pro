<script lang="ts">
 import {onMount} from 'svelte';
 import Field from '../../packages/vestige-dashboard/src/routes/(app)/field/+page.svelte';
 import Cinema from '../../packages/vestige-dashboard/src/routes/(app)/cinema/+page.svelte';
 import Importance from '../../packages/vestige-dashboard/src/routes/(app)/importance/+page.svelte';
 import Explore from '../../packages/vestige-dashboard/src/routes/(app)/explore/+page.svelte';
 import Feed from '../../packages/vestige-dashboard/src/routes/(app)/feed/+page.svelte';
 import Blackbox from '../../packages/vestige-dashboard/src/routes/(app)/blackbox/+page.svelte';
 import Patterns from '../../packages/vestige-dashboard/src/routes/(app)/patterns/+page.svelte';
 import Activation from '../../packages/vestige-dashboard/src/routes/(app)/activation/+page.svelte';
 import AppLayout from '../../packages/vestige-dashboard/src/routes/(app)/+layout.svelte';
 import ObservatoryStage from '../../packages/vestige-dashboard/src/lib/observatory/ObservatoryStage.svelte';
 import HandoffVeil from '../../packages/vestige-dashboard/src/lib/trace/HandoffVeil.svelte';
 import Fallback from './Fallback.svelte';
 import ShellScreen from './ShellScreen.svelte';
 import {page,goto,refreshLocation} from './lib/navigation';
 import {reads} from './lib/transport';
 import {connectOverview} from './lib/telemetry';
 import type {MemoryDetail,Receipt,ShellStatus} from './lib/contract';
 import './host.css';
 const routes={field:Field,cinema:Cinema,importance:Importance,explore:Explore,feed:Feed,blackbox:Blackbox,patterns:Patterns,activation:Activation};
 let capability=$state<'checking'|'webgpu'|'canvas2d'>('checking');
 let capabilityReason=$state('');
 let memory=$state<MemoryDetail|null>(null),receipt=$state<Receipt|null>(null),error=$state('');
 let replayed=$state(false);
 let shell=$state<ShellStatus|null>(null);
 const route=$derived($page.url.searchParams.get('view')??$page.url.pathname.split('/').filter(Boolean).at(-1)??'field');
 const shellRoute=$derived(['setup','memory-review','permits'].includes(route)||shell?.mode==='disconnected');
 const Route=$derived(routes[route as keyof typeof routes]??Field);
 onMount(()=>{
  let active=true;
  const dispose=connectOverview();
  window.addEventListener('popstate',refreshLocation);
  // Independent host capability check. No upstream root layout was copied.
  // The unchanged ObservatoryCanvas owns its engine/device after this probe.
  void(async()=>{
   try{
    if(!__LOCAL_ATLAS__)throw new Error('Font atlas is excluded from packaged previews pending distribution clearance');
    if(new URLSearchParams(location.search).get('webgpu')==='off')throw new Error('WebGPU forced off for fallback verification');
    if(!navigator.gpu)throw new Error('WebGPU is unavailable');
    const adapter=await navigator.gpu.requestAdapter();
    if(!adapter)throw new Error('No WebGPU adapter');
    const device=await adapter.requestDevice();device.destroy();
    if(active)capability='webgpu';
   }catch(e){if(active){capability='canvas2d';capabilityReason=e instanceof Error?e.message:'GPU unavailable';}}
  })();
  void reads.overview().then(async overview=>{
   if(!active)return; shell=overview.shell??null;
   if(shell?.mode==='disconnected')return;
   const [m,r]=await Promise.all([reads.memory('mem-0000000000000001'),reads.receipt('eff-0000000000000017')]);
   if(active){memory=m;receipt=r;}
  }).catch(e=>{if(active)error=e.message;});
  const timer=setTimeout(()=>{if(active)replayed=true;},4500);
  return()=>{active=false;clearTimeout(timer);dispose();window.removeEventListener('popstate',refreshLocation);};
 });
</script>
<svelte:head><title>Salience Pro · Vestige Observatory</title></svelte:head>
<div class="salience-root" data-renderer={capability} data-adapter={__DESKTOP__?'desktop':'browser'}>
 <nav class="salience-nav" aria-label="Salience views">
  <a href="/dashboard/field" onclick={(e)=>{e.preventDefault();void goto('/dashboard/field');}}>Salience Pro</a>
  {#each ['observatory',...Object.keys(routes),'memory-review','permits'] as name}<a aria-current={route===name?'page':undefined} href={'/dashboard/'+name} onclick={(e)=>{e.preventDefault();void goto('/dashboard/'+name);}}>{name}</a>{/each}
 </nav>
 {#if shellRoute}<ShellScreen view={route} {memory} {receipt} {shell}/>
 {:else if capability==='checking'}<p class="salience-status">Checking graphics capability…</p>
 {:else if capability==='canvas2d'}<Fallback {memory} {receipt} reason={capabilityReason}/>
 {:else}
  {#key route}<AppLayout>{#if route==='observatory'}<ObservatoryStage demo="recall-path" seed="maya-dinner" chrome="full"/>{:else}<Route/>{/if}</AppLayout>{/key}
  <HandoffVeil/>
 {/if}
 {#if error}<p class="salience-error" role="alert">{error}</p>{/if}
 {#if memory && receipt && !shellRoute}
  <aside class="salience-evidence" aria-label="Recorded Maya Backfill" data-receipt={receipt.receipt_id}>
   <p class="salience-kicker">RECORDED MAYA FIXTURE · READ ONLY</p>
   <h1>{memory.content}</h1>
   <div class="salience-scores"><span>{receipt.old_score.toFixed(8)}</span><span>→</span><strong class:raised={replayed}>{receipt.new_score.toFixed(8)}</strong></div>
   <p>{receipt.reason}</p><code>{receipt.receipt_id}</code>
   <p class="salience-limit">Fixture display: the original field's “retained” label shows normalized salience here, not measured retention.</p>
   <details><summary>Evidence limits</summary><p>One recorded memory is available from the five-memory test. The field's visual weight is salience / (1 + salience), not measured retention. No invented graph edges, ingredient claims, live events or store writes. This replays the recorded adjustment.</p></details>
  </aside>
 {/if}
 <div class="salience-footer">{capability==='webgpu'?'WebGPU · original v5.0.1 renderer':capability==='canvas2d'?'2D fallback':'Starting'} · {__DESKTOP__?'desktop read adapter':'browser adapter'} · ef95ca71 · {shell?.mode==='disconnected'?'Not connected': 'Recorded fixture'} · distribution gates open</div>
</div>
