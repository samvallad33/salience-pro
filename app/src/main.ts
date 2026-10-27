import {mount} from 'svelte';
const target=document.getElementById('app');
if(target){
 if(__NATIVE__){
  // The app reads the user's live store; the recorded fixture views below
  // remain for the browser-mode test harness only.
  const {default:Home}=await import('./Home.svelte');mount(Home,{target});
 }else if(location.pathname==='/transport-proof'){
  const [{default:App}]=await Promise.all([import('./TransportProof.svelte'),import('./style.css')]);mount(App,{target});
 }else{
  const {default:App}=await import('./App.svelte');mount(App,{target});
 }
}
