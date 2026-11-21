import {invoke} from './owner';
import {load} from '../chats';
import {persona} from '../persona.svelte';
import {prefs} from '../prefs.svelte';
import {motion} from '../motion.svelte';
import {listImports} from './import-store';

export async function makeCopy(){
 const memory=await invoke('memory_export');
 const sourceArchives=(await listImports()).map(({id,name,bytes,items,selected,phase,tags,createdAt,vaultHash,rolledBack})=>({id,name,bytes,items,selected,phase,tags,createdAt,vaultHash,rolledBack,download:'Import your history → Download original archive'}));
 return {format:'stara-personal-copy',version:1,exportedAt:new Date().toISOString(),
  scope:'Saved active memory and chats in this browser only. Off-the-record and unsaved messages are not included. Source archive files are separate downloads from Import your history; their inventory is included here.',
  persona:{...persona},customization:{...prefs,motion:motion.choice},chats:load().chats,memory,sourceArchives};
}
export async function downloadCopy(){
 const data=await makeCopy();
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 const link=document.createElement('a');link.href=url;link.download=`stara-copy-${new Date().toISOString().slice(0,10)}.json`;
 document.body.append(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
