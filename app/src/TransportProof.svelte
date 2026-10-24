<script lang="ts">
  import {onMount} from 'svelte';
  import AmbientAwarenessStrip from '@salience-pro/vestige-dashboard/overview';
  import MemoryAuditTrail from '@salience-pro/vestige-dashboard/memory-audit';
  import PickReceipt from '@salience-pro/vestige-dashboard/receipt';
  import {reads} from './lib/transport';
  import {connectOverview} from './lib/telemetry';
  import type {MemoryDetail,Receipt} from './lib/contract';
  let memory=$state<MemoryDetail|null>(null), receipt=$state<Receipt|null>(null), error=$state('');
  let show=$state(true), picked=$state(false), ready=$state(false);
  const mode=__DESKTOP__?'Desktop IPC':'Browser HTTP';
  onMount(()=>{
    let active=true;
    const dispose=connectOverview();
    Promise.all([reads.memory('mem-0000000000000001'),reads.receipt('eff-0000000000000017')])
      .then(([m,r])=>{if(active){memory=m;receipt=r;}})
      .catch(e=>{if(active) error=e.message;})
      .finally(()=>{if(active) ready=true;});
    return ()=>{active=false;dispose();};
  });
</script>

<svelte:head><meta name="color-scheme" content="dark"/></svelte:head>
<div class="host" data-ready={ready} data-mode={mode}>
  <header><a href="/" class="brand">salience<span>pro</span></a><span class="badge">TRANSPORT SPIKE · {mode}</span></header>
  <div class="fixture-note">RECORDED MAYA FIXTURE · v5.0.1 · read only · no live store connected</div>
  {#if show}<AmbientAwarenessStrip/>{/if}
  <main>
    <div class="eyebrow">ONE MEMORY, NEW RELEVANCE</div>
    <h1>A small moment.<br/><span>A reason to remember.</span></h1>
    <p class="intro">The same Vestige components. A private desktop transport. Every claim stays attached to its record.</p>
    {#if error}<p role="alert">Read unavailable: {error}</p>{/if}
    {#if memory && receipt}
      <section class="memory" aria-label="Recorded memory detail">
        <div class="eyebrow">{receipt.shared_entity}</div>
        <h2>{memory.content}</h2>
        <p class="scores"><span>{receipt.old_score.toFixed(8)}</span><b aria-label="increased to">→</b><strong>{receipt.new_score.toFixed(8)}</strong></p>
        <p>{receipt.reason}</p>
        <div class="actions"><button onclick={()=>picked=true}>Inspect the receipt ↗</button><code>{memory.id}</code></div>
      </section>
      <section class="audit"><h2>Recorded sources</h2>{#if show}<MemoryAuditTrail memoryId={memory.id}/>{/if}</section>
      {#if picked}<PickReceipt pick={{kind:'receipt',id:receipt.receipt_id,label:`${receipt.old_score.toFixed(8)} → ${receipt.new_score.toFixed(8)}`,detail:receipt.reason}} onclose={()=>picked=false}/>{/if}
    {/if}
    <button class="test-control" onclick={()=>show=!show}>{show?'Unmount shared views':'Mount shared views'}</button>
    <p class="footnote">This proof replays an existing synthetic result. It does not run Backfill or infer ingredients at Bangkok Garden. Undo and permit actions are outside this spike.</p>
  </main>
</div>
