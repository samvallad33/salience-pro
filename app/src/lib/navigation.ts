import {onMount} from 'svelte';
import {writable} from 'svelte/store';
export const page = writable({url: new URL(typeof location === 'undefined' ? 'http://localhost/dashboard/field' : location.href), params:{}, data:{}});
export const navigating = writable(null);
export const updated = {subscribe: writable(false).subscribe, check: async()=>false};
export function refreshLocation(){page.set({url:new URL(location.href),params:{},data:{}});}
export async function goto(href:string|URL):Promise<void>{
  const url=new URL(href,location.href);
  if(url.origin!==location.origin || !url.pathname.startsWith('/dashboard/')) throw new Error('Navigation outside the private dashboard is disabled');
  history.pushState({},'',url);refreshLocation();
}
export function replaceState(href:string|URL,state:unknown){
  const url=new URL(href,location.href);
  if(url.origin!==location.origin)throw new Error('External navigation disabled');
  history.replaceState(state,'',url);refreshLocation();
}
export function afterNavigate(callback:()=>void){onMount(()=>{callback();return page.subscribe(()=>callback());});}
export async function preloadCode(_path:string):Promise<void>{/* Local modules are already bundled. */}
