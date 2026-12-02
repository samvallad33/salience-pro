<script lang="ts">
 // #1 Cryptographic "Proof-of-Care" Card & Universal Social Share (Instagram / TikTok / X)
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
 let cardBlob=$state<Blob|null>(null);
 let verifyUrl=$state('');
 let previewUrl=$state('');
 let verifiedLocally=$state(false);
 let copied=$state(false);
 let shareStatus=$state('');
 let error=$state('');

 async function mint(){
  error='';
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
   if(blob){
    if(previewUrl)URL.revokeObjectURL(previewUrl);
    cardBlob=blob;
    previewUrl=URL.createObjectURL(blob);
   }
  }catch(e){error=e instanceof Error?e.message:String(e);}
 }

 async function copyLink(){
  if(!verifyUrl)return;
  try{
   await navigator.clipboard.writeText(verifyUrl);
   copied=true;
   setTimeout(()=>copied=false,2400);
  }catch{
   error='Copy the URL manually.';
  }
 }

 async function downloadPng(){
  if(!receipt)return;
  const blob=cardBlob??(await renderProofCard(receipt));
  if(!blob)return;
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  a.download=`stara-proof-of-care-${receipt.shortHash.slice(1)}.png`;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
 }

 const xShareHref=$derived.by(()=>{
  if(!receipt||!verifyUrl)return '#';
  const snippet=receipt.payload.claim.length>110?`${receipt.payload.claim.slice(0,109)}…`:receipt.payload.claim;
  const text=`✦ Cryptographic Proof-of-Care (${receipt.shortHash}) locked in my local Stara memory:\n“${snippet}”\nVerify offline:`;
  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(verifyUrl)}`;
 });

 async function shareSocial(platform:'instagram'|'tiktok'){
  if(!receipt)return;
  shareStatus='';
  const blob=cardBlob??(await renderProofCard(receipt));
  const snippet=receipt.payload.claim.length>100?`${receipt.payload.claim.slice(0,99)}…`:receipt.payload.claim;
  const caption=`✦ Stara Proof-of-Care (${receipt.shortHash}): “${snippet}” · Verify: ${verifyUrl}`;

  // Mobile native share sheet (sends the actual 1200x675 PNG + link straight into Instagram Stories / TikTok!)
  if(blob && typeof navigator!=='undefined' && typeof navigator.share==='function'){
   const file=new File([blob],`stara-proof-${receipt.shortHash.slice(1)}.png`,{type:'image/png'});
   const canFile=typeof navigator.canShare==='function'&&navigator.canShare({files:[file]});
   if(canFile){
    try{
     await navigator.share({files:[file],title:'Stara · Proof-of-Care',text:caption,url:verifyUrl});
     shareStatus=`Shared to ${platform==='instagram'?'Instagram':'TikTok'}!`;
     return;
    }catch{/* user cancelled or desktop browser: fall through to download + copy + open */}
   }
  }

  // Desktop fallback: download PNG card + copy verifiable caption/link + open Instagram / TikTok!
  await downloadPng();
  try{await navigator.clipboard.writeText(caption);}catch{/* ignore */}
  const dest=platform==='instagram'?'https://www.instagram.com/':'https://www.tiktok.com/upload';
  window.open(dest,'_blank','noopener,noreferrer');
  shareStatus=`Card saved & verifiable link copied — drop it straight into ${platform==='instagram'?'Instagram':'TikTok'}!`;
 }

 onMount(()=>{
  void mint();
  return()=>{if(previewUrl)URL.revokeObjectURL(previewUrl);};
 });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<div class="poc-backdrop" role="dialog" aria-modal="true" aria-label="Cryptographic Proof-of-Care" tabindex="-1" onclick={(e)=>{if(e.target===e.currentTarget)onClose();}}>
 <section class="poc-stage">
  <header class="head">
   <div>
    <p class="eyebrow">✦ CRYPTOGRAPHIC PROOF-OF-CARE · SHARE ANYWHERE</p>
    <h2>Verifiable care receipt</h2>
   </div>
   <button class="close" onclick={onClose}>Back ✕</button>
  </header>

  {#if error}
   <p class="err" role="alert">{error}</p>
   <div class="actions"><button class="primary" onclick={()=>void mint()}>Try again</button></div>
  {:else if !receipt}
   <p class="muted">Signing ECDSA P-256 + SHA-256 receipt locally…</p>
  {:else}
   {#if previewUrl}
    <img class="card-img" src={previewUrl} alt="Shareable Proof-of-Care card with luminous Cosmic Heart"/>
   {/if}
   <p class="meta">
    {verifiedLocally?'✓ Self-verified locally':'Verification pending'} · Locked {new Date(receipt.payload.timestamp).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})} · Hash <code>{receipt.shortHash}</code> ·
    Anyone on Instagram, TikTok, X, or iMessage can verify this card offline via the `#verify` link with zero vault leakage.
   </p>

   <div class="social-bar" role="group" aria-label="Share across social media">
    <a class="social-btn x-btn" href={xShareHref} target="_blank" rel="noopener noreferrer">✦ Post on X ↗</a>
    <button type="button" class="social-btn ig-btn" onclick={()=>void shareSocial('instagram')}>✦ Share to Instagram ↗</button>
    <button type="button" class="social-btn tt-btn" onclick={()=>void shareSocial('tiktok')}>✦ Share to TikTok ↗</button>
   </div>
   {#if shareStatus}<p class="share-ok" role="status">{shareStatus}</p>{/if}

   <div class="actions">
    <button class="primary" onclick={()=>void copyLink()}>{copied?'✓ Verifiable #verify link copied':'✦ Copy stateless #verify link'}</button>
    <button class="action" onclick={()=>void downloadPng()}>↓ Save PNG card</button>
    <a class="action" href={verifyUrl} target="_blank" rel="noopener noreferrer">Open verifier ↗</a>
   </div>
  {/if}
 </section>
</div>

<style>
 /* Translucent over the live WebGPU sky! */
 .poc-backdrop{position:fixed;inset:0;z-index:48;background:radial-gradient(circle at 50% 30%,rgba(24,18,54,.52),rgba(6,8,22,.72));backdrop-filter:blur(10px);overflow:auto;display:grid;place-items:center;padding:20px 16px;color:#f3eeff;font:14.5px/1.55 ui-sans-serif,system-ui,-apple-system,sans-serif}
 .poc-stage{width:min(760px,100%);padding:22px 24px;background:linear-gradient(180deg,rgba(10,12,28,.84),rgba(6,7,18,.92));border:1px solid rgba(255,213,138,.28);border-radius:20px;backdrop-filter:blur(18px);box-shadow:0 24px 70px rgba(0,0,0,.68);display:grid;gap:14px}
 .head{display:flex;justify-content:space-between;align-items:flex-start;gap:14px}
 .eyebrow{margin:0;font:600 10.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;color:#ffd58a}
 h2{margin:4px 0 0;font:650 clamp(22px,3.2vw,32px)/1.12 ui-sans-serif,system-ui;letter-spacing:-.02em;color:#fff}
 .close{all:unset;cursor:pointer;padding:5px 12px;border-radius:999px;border:1px solid rgba(255,213,138,.28);font:600 12px ui-monospace,Menlo,monospace;color:#e5dcf8}
 .close:hover{color:#fff;border-color:#ffd58a}
 .card-img{width:100%;height:auto;border-radius:10px;border:1px solid rgba(255,213,138,.32);box-shadow:0 16px 54px rgba(0,0,0,.65)}
 .meta{margin:0;font-size:13px;color:#cfc7ec}
 .meta code{color:#ffd58a;font-family:ui-monospace,Menlo,monospace}

 .social-bar{display:flex;flex-wrap:wrap;gap:10px}
 .social-btn{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;padding:7px 14px;border-radius:999px;font:600 13px ui-sans-serif,system-ui;color:#fff;text-decoration:none;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.06);transition:transform .18s,border-color .18s,box-shadow .18s}
 .social-btn:hover{transform:translateY(-1px);border-color:#ffd58a;box-shadow:0 0 18px rgba(255,213,138,.32)}
 .ig-btn{border-color:rgba(255,142,190,.45);background:linear-gradient(90deg,rgba(255,112,166,.18),rgba(255,198,112,.16))}
 .tt-btn{border-color:rgba(110,242,226,.45);background:linear-gradient(90deg,rgba(68,232,214,.16),rgba(255,98,148,.16))}
 .x-btn{border-color:rgba(210,224,255,.38);background:rgba(255,255,255,.08)}
 .share-ok{margin:0;font-size:13px;color:#82f9dc}

 .actions{display:flex;flex-wrap:wrap;gap:10px 22px;align-items:baseline;padding-top:4px}
 .primary{all:unset;position:relative;cursor:pointer;padding:6px 2px;color:#fff;font:600 14.5px ui-sans-serif,system-ui;text-shadow:0 0 16px rgba(255,213,138,.6)}
 .primary::after{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;background:linear-gradient(90deg,#ffd58a,#fff3d6 55%,transparent)}
 .action{all:unset;cursor:pointer;color:#d6caf5;font:600 13.5px ui-sans-serif,system-ui;border-bottom:1px solid rgba(214,202,245,.32);padding-bottom:2px;text-decoration:none}
 .action:hover{color:#fff;border-color:#ffd58a}
 .muted{margin:0;color:#afa6d0}
 .err{margin:0;color:#ff9b8a}
</style>
