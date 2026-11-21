import {invoke} from './owner';
const keys=['vestige.chats.v2','vestige.talk.v1','vestige.came.seen.v1'];
export async function swapBrowserStore(restore=false){
 const ui=Object.fromEntries(keys.map(key=>[key,localStorage.getItem(key)]));
 const result=await invoke<{backup:string;ui:Record<string,string|null>}>(restore?'store_restore':'store_reset',{request:{ui}});
 for(const key of keys){const value=result.ui[key];if(typeof value==='string')localStorage.setItem(key,value);else localStorage.removeItem(key);}
 location.reload();
}
export const recoveryAvailable=()=>invoke<{available:boolean}>('store_reset_status');
