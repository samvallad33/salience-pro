<script lang="ts">
 import {onMount} from 'svelte';
 import type {MemoryDetail,Receipt} from './lib/contract';
 let {memory,receipt,reason}:{memory:MemoryDetail|null;receipt:Receipt|null;reason:string}=$props();
 let canvas:HTMLCanvasElement;
 function draw(){
  const ctx=canvas?.getContext('2d');if(!ctx)return;
  const box=canvas.getBoundingClientRect();canvas.width=Math.max(1,Math.round(box.width));canvas.height=Math.max(1,Math.round(box.height));
  ctx.fillStyle='#05060a';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#a8ff5e';ctx.font='18px monospace';ctx.fillText('MEMORY · 2D FALLBACK',54,150);
  if(!memory||!receipt)return;
  ctx.fillStyle='#d8ded0';ctx.font='14px monospace';ctx.fillText(memory.content,54,200);
  const width=Math.min(canvas.width-108,500),y=260;
  for(const [i,value] of [receipt.old_score,receipt.new_score].entries()){
   ctx.fillStyle=i?'#5dcaa5':'#536c65';ctx.fillRect(54,y+i*80,width*value/receipt.new_score,20);
   ctx.fillStyle='#eafffb';ctx.fillText(`${i?'After':'Before'}: ${value.toFixed(8)}`,54,y+i*80+46);
  }
  ctx.fillStyle='#8aa9a5';ctx.fillText(receipt.receipt_id,54,470);
 }
 $effect(()=>{void memory;void receipt;if(canvas)draw();});
 onMount(()=>{const resize=new ResizeObserver(draw);resize.observe(canvas);draw();return()=>resize.disconnect();});
</script>
<canvas bind:this={canvas} class="salience-fallback" aria-label="Recorded Maya salience in 2D"></canvas>
<p class="salience-fallback-reason" role="status">{reason}. Showing the same recorded values on a 2D canvas.</p>
