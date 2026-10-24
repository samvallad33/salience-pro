import {writable,readonly} from 'svelte/store';
import {reads} from './transport';
const count = writable<number|null>(null);
const retention = writable<number|null>(null);
const events = writable<{type:string;data?:Record<string,unknown>}[]>([]);
export const memoryCount = readonly(count);
export const avgRetention = readonly(retention);
export const eventFeed = readonly(events);
// The recorded report has no event stream. Never synthesize a heartbeat or dream.
export function connectOverview():()=>void {
  let active = true;
  void reads.overview().then(value=>{if(active){count.set(value.memory_count);retention.set(value.average_retention);}}).catch(()=>{if(active){count.set(null);retention.set(null);}});
  return ()=>{active=false;count.set(null);retention.set(null);events.set([]);};
}
