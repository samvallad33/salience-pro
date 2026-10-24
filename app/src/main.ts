import {mount} from 'svelte';
const target=document.getElementById('app');
if(target){
 if(location.pathname==='/transport-proof'){
  const [{default:App}]=await Promise.all([import('./TransportProof.svelte'),import('./style.css')]);mount(App,{target});
 }else{
  const {default:App}=await import('./App.svelte');mount(App,{target});
 }
}
