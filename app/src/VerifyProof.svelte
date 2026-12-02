<script lang="ts">
 // Stateless Cryptographic Proof-of-Care Verifier (#verify=...)
 // Runs 100% locally in the visitor's browser via WebCrypto ECDSA P-256 + SHA-256.
 // Zero server calls, zero cookies, zero vault leakage.
 import {onMount} from 'svelte';
 import {verifyProofOfCare,renderProofCard,type ProofVerificationResult} from './lib/web/proof-of-care';

 let {fragment}:{fragment?:string}=$props();
 let result=$state<ProofVerificationResult|null>(null);
 let checking=$state(true);
 let downloading=$state(false);

 async function runVerify(){
  checking=true;
  const raw=fragment||location.hash;
  result=await verifyProofOfCare(raw);
  checking=false;
 }

 async function downloadCard(){
  if(!result?.receipt||downloading)return;
  downloading=true;
  try{
   const blob=await renderProofCard(result.receipt);
   if(!blob)return;
   const url=URL.createObjectURL(blob);
   const a=document.createElement('a');
   a.href=url;
   a.download=`stara-proof-${result.receipt.shortHash.slice(1)}.png`;
   a.click();
   setTimeout(()=>URL.revokeObjectURL(url),4000);
  }finally{downloading=false;}
 }

 function openStara(){
  location.href=`${location.origin}${location.pathname}`;
 }

 onMount(()=>{
  void runVerify();
  const onHash=()=>{void runVerify();};
  window.addEventListener('hashchange',onHash);
  return()=>window.removeEventListener('hashchange',onHash);
 });
</script>

<main class="verify-sky" aria-label="Cryptographic Proof-of-Care Verification">
 <div class="halo" aria-hidden="true"></div>
 <article class="stage">
  <p class="eyebrow">✦ STARA · STATELESS PROOF-OF-CARE VERIFIER</p>
  <span class="beam" aria-hidden="true"></span>

  {#if checking}
   <h1>Verifying ECDSA P-256 signature…</h1>
  {:else if result?.valid && result.receipt}
   {@const p=result.receipt.payload}
   <p class="badge valid">✓ SIGNATURE &amp; STRATA HASH VERIFIED LOCALLY</p>
   <blockquote class="quote">“{p.claim}”</blockquote>
   <p class="meta">
    Locked into local Strata on <b>{new Date(p.timestamp).toLocaleString(undefined,{month:'long',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})}</b>
    {#if p.author} · signed by <b>{p.author}</b>{/if}
   </p>

   <dl class="proofs">
    <div><dt>Node Hash</dt><dd>{p.node_hash}</dd></div>
    <div><dt>Chain Root</dt><dd>{p.prev_chain_root}</dd></div>
    <div><dt>Salted Claim Hash</dt><dd>{p.claim_hash}</dd></div>
    <div><dt>Memory Handle</dt><dd>{p.memory_id}</dd></div>
    <div><dt>Verification</dt><dd>ECDSA P-256 + SHA-256 · verified offline in this browser · zero cloud vault access</dd></div>
   </dl>

   <div class="actions">
    <button class="primary" onclick={()=>void downloadCard()} disabled={downloading}>{downloading?'Rendering card…':'↓ Save proof card (PNG)'}</button>
    <a class="ghost" href={`https://x.com/intent/tweet?text=${encodeURIComponent(`✦ Verified Stara Proof-of-Care (${result.receipt.shortHash}): “${p.claim.slice(0,100)}”`)}&url=${encodeURIComponent(location.href)}`} target="_blank" rel="noopener noreferrer">Post on X ↗</a>
    <a class="ghost" href="https://www.instagram.com/" target="_blank" rel="noopener noreferrer">Instagram ↗</a>
    <a class="ghost" href="https://www.tiktok.com/" target="_blank" rel="noopener noreferrer">TikTok ↗</a>
    <button class="ghost" onclick={openStara}>Meet Stara →</button>
   </div>
  {:else}
   <p class="badge bad">✕ VERIFICATION FAILED</p>
   <h1>This proof receipt could not be verified.</h1>
   <p class="meta">{result?.reason || 'The link may have been truncated or altered in transit.'}</p>
   <div class="actions">
    <button class="primary" onclick={openStara}>Open Stara →</button>
   </div>
  {/if}
 </article>
</main>

<style>
 .verify-sky{position:fixed;inset:0;overflow:auto;background:radial-gradient(circle at 72% 24%,#1b0f36 0%,#080514 48%,#030208 100%);color:#f2edff;display:grid;place-items:center;padding:32px 20px;font:15.5px/1.6 ui-sans-serif,system-ui,-apple-system,sans-serif}
 .halo{position:fixed;inset:0;pointer-events:none;background:radial-gradient(circle at 50% 18%,rgba(255,213,138,.12),transparent 52%)}
 .stage{position:relative;max-width:680px;width:100%;display:grid;gap:18px}
 .eyebrow{margin:0;font:600 11px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.18em;color:#ffd58a}
 .beam{display:block;height:1px;width:min(360px,100%);background:linear-gradient(90deg,#ffd58a,#fff3d6 50%,transparent);box-shadow:0 0 12px #ffb04a}
 .badge{margin:0;font:600 11.5px ui-monospace,Menlo,monospace;letter-spacing:.14em}
 .badge.valid{color:#7af7d8;text-shadow:0 0 14px rgba(122,247,216,.4)}
 .badge.bad{color:#ff8f8f}
 h1{margin:0;font:600 clamp(24px,4vw,36px)/1.18 ui-sans-serif,system-ui;letter-spacing:-.02em;color:#fff}
 .quote{margin:8px 0 0;font:italic 400 clamp(22px,3.6vw,34px)/1.38 Georgia,'Times New Roman',serif;color:#fff;text-shadow:0 0 28px rgba(255,213,138,.25)}
 .meta{margin:0;color:#cfc6eb;font-size:15px}
 .meta b{color:#fff3d6;font-weight:600}
 .proofs{margin:10px 0 0;padding:16px 0 0;border-top:1px solid rgba(255,255,255,.1);display:grid;gap:10px}
 .proofs div{display:grid;gap:2px}
 .proofs dt{font:600 10px ui-monospace,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;color:#9d94bd}
 .proofs dd{margin:0;font:12px/1.45 ui-monospace,Menlo,monospace;color:#dfd7f7;word-break:break-all}
 .actions{display:flex;flex-wrap:wrap;gap:14px 26px;margin-top:8px;align-items:baseline}
 .primary{all:unset;position:relative;cursor:pointer;padding:8px 2px;color:#fff;font:600 15px ui-sans-serif,system-ui;text-shadow:0 0 18px rgba(255,205,112,.6)}
 .primary::after{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;background:linear-gradient(90deg,#ffd58a,#fff3d6 55%,transparent);box-shadow:0 0 10px #ffb04a}
 .ghost{all:unset;cursor:pointer;padding:8px 2px;color:#c9bfe8;font:600 14.5px ui-sans-serif,system-ui}
 .ghost:hover{color:#fff}
</style>
