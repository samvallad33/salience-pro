import {writable,readonly,derived} from 'svelte/store';
import {reads} from './transport';
import type {VestigeEvent} from '$types';
const count=writable<number|null>(null),retention=writable<number|null>(null);
const events=writable<VestigeEvent[]>([]);
export const memoryCount=readonly(count),avgRetention=readonly(retention),eventFeed=readonly(events);
export const isConnected=readonly(writable(false)),isReconnecting=readonly(writable(false));
export const uptimeSeconds=readonly(writable(0)),suppressedCount=readonly(writable(0));
export const heartbeat=readonly(writable(null)),liveRunId=readonly(writable<string|null>(null));
export const traceEvents=derived(events,():VestigeEvent[]=>[]),lastTraceEvent=readonly(writable<VestigeEvent|null>(null));
export const websocket={clearEvents:()=>events.set([])};
export function formatUptime(_secs:number){return 'recorded fixture';}
export function connectOverview():()=>void {
 let active=true;
 void reads.overview().then(value=>{if(active){count.set(value.memory_count);retention.set(value.average_retention);}}).catch(()=>{if(active){count.set(null);retention.set(null);}});
 return ()=>{active=false;count.set(null);retention.set(null);events.set([]);};
}
