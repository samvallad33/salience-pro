import {exactId, message, type DashboardReads, type Overview, type MemoryDetail, type Receipt} from './contract';
// Same-origin HTTP fixture transport mirrors the selected public endpoint shapes.
// No caller supplies URLs; the dev harness binds only synthetic fixture routes.
async function get<T>(path:string):Promise<T> {
  const response = await fetch(path,{method:'GET',redirect:'error',credentials:'omit'});
  if(!response.ok) throw message(await response.json());
  return response.json() as Promise<T>;
}
export const browserReads:DashboardReads = Object.freeze({
  overview:()=>get<Overview>('/api/spike/overview'),
  memory:(id:string)=>get<MemoryDetail>(`/api/memories/${exactId(id,'mem-')}`),
  receipt:(id:string)=>get<Receipt>(`/api/spike/receipts/${exactId(id,'eff-')}`),
  trace:(id:string)=>get<never>(`/api/memories/${exactId(id,'mem-')}/audit`),
});
