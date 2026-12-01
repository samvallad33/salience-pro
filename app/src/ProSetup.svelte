<script lang="ts">
 import {onMount} from 'svelte';
 import {invoke} from './lib/web/owner';
 import type {PlanStatus,ProUnlocked} from './lib/desktop/runtime';
 import {swapBrowserStore} from './lib/web/store-reset';
 let key=$state(''),working=$state(false),error=$state(''),plan=$state<PlanStatus|null>(null);
 onMount(()=>{
  key=new URLSearchParams(location.hash.slice(1)).get('license')??'';
  if(location.hash)history.replaceState(null,'',location.pathname+location.search);
  void invoke<PlanStatus>('plan_status').then(value=>plan=value).catch(()=>{});
 });
 async function reset(){
  if(working)return;working=true;error='';
  try{
   if(key.trim())plan=(await invoke<ProUnlocked>('pro_activate',{request:{key:key.trim()}})).status;
   if(plan?.tier!=='pro')throw new Error('Paste your active Polar Pro license key first. Your test data has not changed.');
   key='';
   // The existing reset preserves the verified key and atomically saves a
   // recovery copy before clearing chats, memories and usage counters.
   history.replaceState(null,'','/?v=pro-reset');
   await swapBrowserStore();
  }catch(e){error=e instanceof Error?e.message:String(e);working=false;}
 }
</script>
<main>
 <p class="eyebrow">SALIENCE PRO</p>
 <h1>A fresh space to test Stara.</h1>
 <p>Activate your Polar license and reset chats, memories and moment counts on this browser. A recovery copy keeps your previous store available in Settings.</p>
 <p>Your downloaded model, settings and verified Pro access stay in place.</p>
 <form onsubmit={event=>{event.preventDefault();void reset();}}>
  <label for="license">Your Polar Pro license key</label>
  <input id="license" type="password" bind:value={key} autocomplete="off" spellcheck="false" maxlength="128" placeholder={plan?.tier==='pro'?'Pro is already active on this browser':'Paste your Pro key'}/>
  <button class:busy={working} disabled={working||(!key.trim()&&plan?.tier!=='pro')}>{working?'Activating and saving your recovery copy…':'Activate Pro and reset test data'}</button>
 </form>
 {#if error}<p role="alert">{error}</p>{/if}
 <a href="/">Back to Stara</a>
</main>
<style>
 :global(body){margin:0;background:#090615;color:#f7f0ff;font:16px/1.6 system-ui,-apple-system,sans-serif}
 main{box-sizing:border-box;max-width:640px;min-height:100svh;margin:auto;padding:clamp(28px,8vw,72px) 24px;background:radial-gradient(ellipse at 50% 0,#7c3aed24,transparent 65%)}
 .eyebrow{color:#ffda92;letter-spacing:.15em;font-size:12px}h1{font-size:clamp(30px,7vw,44px);line-height:1.12}p{color:#d4c9e8}form{display:grid;gap:14px;margin:32px 0}input,button{box-sizing:border-box;width:100%;font:inherit;font-size:16px;border-radius:12px;padding:14px}input{background:#171025;border:1px solid #7b60a9;color:white}button{background:#ead9ff;color:#22112f;border:0;font-weight:650;cursor:pointer}button:disabled{opacity:.5;cursor:default}button.busy:disabled{cursor:wait}a{color:#d6b7ff}[role=alert]{color:#ffb8ae;overflow-wrap:anywhere}
</style>
