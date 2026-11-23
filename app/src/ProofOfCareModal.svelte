<script lang="ts">
 // #1 Cryptographic "Proof-of-Care" Card & Stateless `#verify=...` Generator
 import {onMount} from 'svelte';
 import type {OwnerMemory} from './lib/desktop/runtime';
 import {owner} from './lib/desktop/runtime';
 import {persona} from './lib/persona.svelte';
 import {
  createProofOfCare,buildVerifyUrl,renderProofCard,verifyProofOfCare,
  type ProofOfCareReceipt
 } from './lib/web/proof-of-care';

 let {memory,onClose}:{memory:OwnerMemory;onClose:()=>void}=$props();

 let receipt=$state<ProofOfCareReceipt|null>(null);
 let verifyUrl=$state('');
 let previewUrl=$state('');
 let verifiedLocally=$state(false);
 let copied=$state(false);
 let error=$state('');

 async function mint(){
  try{
   const hist=await owner.history().catch(()=>({memories:[],chainRoot:'strata-genesis'}));
   const rec=await createProofOfCare({
    memoryId:memory.id,
    claim:memory.content,
    timestamp:memory.validFrom??memory.createdAt,
    prevChainRoot:hist.chainRoot,
    author:persona.user||undefined,
   });
   const check=await verifyProofOfCare(rec);
   verifiedLocally=check.valid;
   receipt=rec;
   verifyUrl=buildVerifyUrl(rec);
   const blob=await renderProofCard(rec);
   if(blob)previewUrl=URL.createObjectURL(blob);
  }catch(e){error=e instanceof Error?e.message:String(e);}
 }

 async function copyLink(){
  if(!verifyUrl)return;
  try{
   await navigator.clipboard.writeText(verifyUrl);
   copied=true;
   setTimeout(()=>copied=false,2400);
  }catch{
   error='Copy the URL below manually.';
  }
 }

 async function downloadPng(){
  if(!receipt)return;
  const blob=await renderProofCard(receipt);
  if(!blob)return;
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  a.download=`stara-proof-of-care-${receipt.shortHash.slice(1)}.png`;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
 }

 onMount(()=>{
  void mint();
  return()=>{if(previewUrl)URL.revokeObjectURL(previewUrl);};
 });
</script>

<div class="poc-backdrop" role="dialog" aria-modal="true" aria-label="Cryptographic Proof-of-Care">
 <section class="poc-stage">
  <header class="head">
   <div>
    <p class="eyebrow">✦ CRYPTOGRAPHIC PROOF-OF-CARE · ZERO VAULT LEAKAGE</p>
    <h2>Verifiable care receipt</h2>
   </div>
   <button class="close" onclick={onClose}>close ✕</button>
  </header>

  {#if error}
   <p class="err">{error}</p>
  {:else if !receipt}
   <p class="muted">Signing ECDSA P-256 + SHA-256 receipt locally…</p>
  {:else}
   {#if previewUrl}
    <img class="card-img" src={previewUrl} alt="Shareable Proof-of-Care card"/>
   {/if}
   <p class="meta">
    {verifiedLocally?'✓ Self-verified locally':'Verification pending'} · Hash <code>{receipt.shortHash}</code> ·
    Signed in browser via WebCrypto ECDSA P-256. The `#verify=...` fragment never touches Cloudflare servers and exposes zero other memories.
   </p>

   <div class="actions">
    <button class="primary" onclick={()=>void copyLink()}>{copied?'✓ Verifiable link copied':'✦ Copy stateless #verify link'}</button>
    <button class="action" onclick={()=>void downloadPng()}>↓ Download PNG card</button>
    <a class="action" href={verifyUrl} target="_blank" rel="noopener noreferrer">Open verifier ↗</a>
   </div>
  {/if}
 </section>
</div>

<style>
 .poc-backdrop{position:fixed;inset:0;z-index:48;background:radial-gradient(circle at 50% 30%,rgba(22,12,42,.95),rgba(4,3,10,.98));backdrop-filter:blur(18px);overflow:auto;display:grid;place-items:center;padding:24px 16px;color:#f3eeff;font:14.5px/1.55 ui-sans-serif,system-ui,-apple-system,sans-serif}
 .poc-stage{width:min(740px,100%);display:grid;gap:16px}
 .head{display:flex;justify-content:space-between;align-items:flex-start;gap:14px}
 .eyebrow{margin:0;font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#ffd58a}
 h2{margin:4px 0 0;font:650 clamp(22px,3.2vw,32px)/1.12 ui-sans-serif,system-ui;letter-spacing:-.02em;color:#fff}
 .close{all:unset;cursor:pointer;font:600 13px ui-monospace,Menlo,monospace;color:#b8afd6}
 .close:hover{color:#fff}
 .card-img{width:100%;height:auto;border:1px solid rgba(255,213,138,.22);box-shadow:0 16px 60px rgba(0,0,0,.65)}
 .meta{margin:0;font-size:13px;color:#c2b9e2}
 .meta code{color:#ffd58a;font-family:ui-monospace,Menlo,monospace}
 .actions{display:flex;flex-wrap:wrap;gap:12px 24px;align-items:baseline}
 .primary{all:unset;position:relative;cursor:pointer;padding:6px 2px;color:#fff;font:600 14.5px ui-sans-serif,system-ui;text-shadow:0 0 16px rgba(255,213,138,.6)}
 .primary::after{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;background:linear-gradient(90deg,#ffd58a,#fff3d6 55%,transparent)}
 .action{all:unset;cursor:pointer;color:#d6caf5;font:600 13.5px ui-sans-serif,system-ui;border-bottom:1px solid rgba(214,202,245,.32);padding-bottom:2px;text-decoration:none}
 .action:hover{color:#fff;border-color:#ffd58a}
 .muted{margin:0;color:#afa6d0}
 .err{margin:0;color:#ff9b8a}
</style>
