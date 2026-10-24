import {reads} from './transport';
import type {AuditEvent} from '../../../packages/vestige-dashboard/src/lib/components/audit-trail-helpers';
const unavailable = async ():Promise<never> => {throw new Error('This metric is not present in the recorded Maya fixture');};
export const api = Object.freeze({
  stats: async ():Promise<{totalMemories:number;averageRetention:number}> => {
    const value = await reads.overview();
    if(value.average_retention === null) return unavailable();
    return {totalMemories:value.memory_count,averageRetention:value.average_retention};
  },
  retentionDistribution: unavailable as ()=>Promise<{endangered:unknown[];distribution:{range:string;count:number}[]}>,
  intentions: unavailable as (status:string)=>Promise<{total:number;intentions:unknown[]}>,
  sanhedrin:{telemetry:unavailable as (days:number)=>Promise<{byVerdict:Record<string,number>;appeals:number;failOpen:number}>},
  memoryAudit: async (id:string,_limit:number):Promise<{events:AuditEvent[]}> => reads.trace(id),
});
