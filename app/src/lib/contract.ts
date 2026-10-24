export interface StopReview {digest:string; action_digest:string; decision:string; ts:string; action_preview:string; cwd:string; rule:string}
export interface ShellStatus {mode:'disconnected'|'recorded_fixture'; updater:'disabled'; operator:string; stops:StopReview[]}
export interface Overview {schema_version:1; source:'recorded_maya_fixture'|'disconnected'; memory_count:number; average_retention:number|null; shell?:ShellStatus}
export interface MemoryDetail {schema_version:1; source:'recorded_maya_fixture'; id:string; content:string; salience:number}
export interface Receipt {
  schema_version:1; source:'recorded_maya_fixture';
  memory_id:string; trigger_id:string; receipt_id:string;
  old_score:number; new_score:number; old_stability_q:string; new_stability_q:string;
  shared_entity:string; reason:string; timestamp:string; timestamp_ms:number; undo_of:string|null;
}
export interface DashboardReads {
  overview():Promise<Overview>;
  memory(id:string):Promise<MemoryDetail>;
  receipt(id:string):Promise<Receipt>;
  trace(id:string):Promise<never>;
}
export function exactId(id:string,prefix:'mem-'|'eff-'):string {
  if(typeof id !== 'string' || !new RegExp(`^${prefix}[0-9a-f]{16}$`).test(id)) throw new Error('invalid_id');
  return id;
}
export function message(error:unknown):Error {
  if(error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') return new Error(error.message.slice(0,512));
  return new Error('The local read transport is unavailable');
}
