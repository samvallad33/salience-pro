import {mount} from 'svelte';
const target=document.getElementById('app');
if(target){
 if(__WEB__&&location.hash.startsWith('#verify=')){
  const {default:VerifyProof}=await import('./VerifyProof.svelte');mount(VerifyProof,{target,props:{fragment:location.hash}});
 }else if(__WEB__&&new URLSearchParams(location.search).get('setup')==='pro'){
  const {default:ProSetup}=await import('./ProSetup.svelte');mount(ProSetup,{target});
 }else if(__NATIVE__||__WEB__){
  // The app reads the user's live store; the recorded fixture views below
  // remain for the browser-mode test harness only.
  const {default:Home}=await import('./Home.svelte');mount(Home,{target});
 }else if(location.pathname==='/transport-proof'){
  const [{default:App}]=await Promise.all([import('./TransportProof.svelte'),import('./style.css')]);mount(App,{target});
 }else{
  const {default:App}=await import('./App.svelte');mount(App,{target});
 }
}

if(__WEB__ && 'serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js');
