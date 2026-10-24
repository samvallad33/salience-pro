// The sole Tauri import boundary. No arbitrary renderer-selected operation.
import { invoke } from '@tauri-apps/api/core';
import { exactId, message, type DashboardReads, type Overview, type MemoryDetail, type Receipt } from '../contract';
type ReadCommand = 'dashboard_overview'|'memory_get'|'memory_trace'|'receipt_get';
async function read<T>(command:ReadCommand,id?:string):Promise<T> {
  try { return await invoke<T>(command,id === undefined ? {} : {request:{id}}); }
  catch(error) { throw message(error); }
}
export const desktopReads:DashboardReads = Object.freeze({
  overview:()=>read<Overview>('dashboard_overview'),
  memory:(id:string)=>read<MemoryDetail>('memory_get',exactId(id,'mem-')),
  receipt:(id:string)=>read<Receipt>('receipt_get',exactId(id,'eff-')),
  trace:(id:string)=>read<never>('memory_trace',exactId(id,'mem-')),
});
