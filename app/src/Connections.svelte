<script lang="ts">
 import {onMount} from 'svelte';
 import {owner,type OwnerStatus,type AgentLink} from './lib/desktop/runtime';
 import {emit,on} from './lib/mind/bus';
 import {persona} from './lib/persona.svelte';
 let status=$state<OwnerStatus|null>(null);
 let agents=$state<AgentLink[]>([]);
 let error=$state('');
 let working=$state<string|null>(null);
 let copied=$state<string|null>(null);
 async function load(){
  try{status=await owner.status();if(!__WEB__)agents=await owner.agents();}
  catch(e){error=e instanceof Error?e.message:String(e);}
 }
 async function connect(a:AgentLink){
  working=a.id;error='';
  try{await owner.connectAgent(a.id);await load();}
  catch(e){error=e instanceof Error?e.message:String(e);}
  finally{working=null;}
 }
 async function copy(a:AgentLink){
  try{await navigator.clipboard.writeText(a.how);copied=a.id;}
  catch{error='Select the setup command and copy it manually.';}
 }
 onMount(()=>{void load();return on('aiChanged',s=>{status=s;});});
</script>

<svelte:head><title>Stara · Connections</title></svelte:head>
<main class="connections" aria-labelledby="connections-title">
 <header>
  <p class="eyebrow">✦ CONNECTIONS</p>
  <h1 id="connections-title">Your AIs</h1>
  <p class="intro">The services you use with {persona.companion}.</p>
 </header>
 <section aria-labelledby="companion-connection">
  <div class="heading"><span class="light" class:connected={status?.connected&&status?.ai}></span><h2 id="companion-connection">{persona.companion}</h2><span class="state">{status?.ai?'Connected':'Checking…'}</span></div>
  <p>{__WEB__?(!status?.provider?'Checking your selected AI…':status.provider.kind==='browser'?'Your selected model runs on this device after preparation. Your conversations stay here.':status.provider.kind==='ollama'?'Connected directly to your local Ollama / LM Studio daemon on this device.':status.provider.hasKey?'Using your own API key (BYOK) with Ghost Shield personal-identifier scrubbing before transit.':'Hosted AI is ready in your browser with Ghost Shield protection. No model download or personal API key is needed.'):'Your companion uses the AI provider you choose.'}</p>
  {#if status?.provider}<p class="detail">{status.provider.model}</p>{/if}
  <button onclick={()=>emit('goto',{tab:'talk'})}>Talk to {persona.companion} <span aria-hidden="true">↗</span></button>
  <button onclick={()=>{emit('goto',{tab:'talk'});emit('choose',true);}}>Choose your AI</button>
 </section>
 <section aria-labelledby="shared-memory">
  <div class="heading"><span class="light" class:connected={status?.connected}></span><h2 id="shared-memory">Your memory</h2></div>
  <p>{__WEB__?'Saved in this browser, and carried between your chats here. Other devices and AI apps do not share it yet.':'Connected AI apps save into the same Vestige on this device.'}</p>
  <button onclick={()=>emit('goto',{tab:'came'})}>Open Your Universe <span aria-hidden="true">↗</span></button>
 </section>
 {#if !__WEB__}
  <section aria-label="Other AI apps">
   <h2>Other AI apps</h2>
   {#each agents.filter(a=>a.installed||a.connected) as a (a.id)}
    <article>
     <h3>{a.name}</h3>
     {#if a.connected}<p class="detail">Connected to your Vestige</p>
     {:else if a.how!=='write'}<pre>{a.how}</pre><button onclick={()=>void copy(a)}>{copied===a.id?'Copied':'Copy setup command'}</button>
     {:else}<p class="detail">Adds Vestige to {a.config}, with a backup first.</p><button disabled={working!==null} onclick={()=>void connect(a)}>{working===a.id?'Connecting…':`Connect ${a.name}`}</button>{/if}
    </article>
   {:else}<p>No other AI apps have been detected on this device.</p>{/each}
  </section>
 {/if}
 {#if error}<p role="alert" class="error">{error}</p>{/if}
</main>

<style>
 .connections{position:fixed;top:30vh;bottom:0;left:0;right:0;z-index:1;overflow-y:auto;overscroll-behavior:contain;box-sizing:border-box;padding:24px max(24px,calc((100vw - 820px)/2)) 64px;background:linear-gradient(#08061255,#05040bcc 42%);color:#e8e6f4}
 header{margin-bottom:32px}.eyebrow{font:11px ui-monospace,monospace;letter-spacing:.16em;color:#bda3ff}
 h1{font-size:36px;line-height:1.1;letter-spacing:-.03em;margin:10px 0}h2{font-size:18px;margin:0;font-weight:600}h3{font-size:16px}
 .intro,p{color:#b9b1d2;font-size:15px;line-height:1.6;max-width:55ch}.intro{margin:0}.detail{font:12px ui-monospace,monospace;color:#958aaf}
 section{padding:22px 0;border-top:1px solid #b48cff33}.heading{display:flex;align-items:center;gap:10px}.state{margin-left:auto;font-size:12px;color:#a0ddc9}
 .light{width:7px;height:7px;border-radius:50%;background:#706a83}.light.connected{background:#8be7cb;box-shadow:0 0 12px #6ff3d6}
 button{all:unset;cursor:pointer;color:#d4bbff;font-size:14px;padding:6px 0;margin-right:20px;text-decoration:underline;text-decoration-color:#b48cff55;text-underline-offset:5px}button:hover,button:focus-visible{color:#fff;text-shadow:0 0 14px #b48cff}button:disabled{opacity:.5}
 pre{font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere}article{margin:20px 0}.error{color:#ffb3a6}
 @media(max-width:767px){.connections{top:calc(var(--view-top,0px) + var(--sky-h,38svh));bottom:auto;height:calc(var(--view-h,100dvh) - var(--sky-h,38svh));padding:16px 22px 40px}h1{font-size:30px}header{margin-bottom:22px}}
</style>
