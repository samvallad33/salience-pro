import {afterEach,describe,expect,it,vi} from 'vitest';
import {withDeadline,withActivityDeadline} from '../src/lib/web/deadline';
afterEach(()=>vi.useRealTimers());
describe('stalled provider recovery',()=>{
 it('aborts a non-returning provider, releases resources, and rejects to clear the busy UI',async()=>{
  vi.useFakeTimers();const release=vi.fn();let signal:AbortSignal|undefined;
  const pending=withDeadline(s=>{signal=s;return new Promise<never>(()=>{});},30000,'Timed out',release);
  const rejected=expect(pending).rejects.toThrow('Timed out');
  await vi.advanceTimersByTimeAsync(30000);await rejected;
  expect(signal?.aborted).toBe(true);expect(release).toHaveBeenCalledTimes(1);
 });
 it('does not later terminate a provider that answered successfully',async()=>{
  vi.useFakeTimers();const release=vi.fn();
  expect(await withDeadline(async()=> 'hello',30000,'Timed out',release)).toBe('hello');
  await vi.advanceTimersByTimeAsync(60000);expect(release).not.toHaveBeenCalled();
 });
 it('preserves an immediate provider error and clears its pending timeout',async()=>{
  vi.useFakeTimers();const release=vi.fn();
  await expect(withDeadline(async()=>{throw new Error('Offline');},30000,'Timed out',release)).rejects.toThrow('Offline');
  await vi.advanceTimersByTimeAsync(60000);expect(release).not.toHaveBeenCalled();
 });
});
describe('active download and inference watchdog',()=>{
 it('allows a slow model to continue while tokens or bytes keep arriving',async()=>{
  vi.useFakeTimers();let pulse=()=>{};let finish:(text:string)=>void=()=>{};const stop=vi.fn();
  const pending=withActivityDeadline(async(_signal,progress)=>{pulse=progress;return await new Promise<string>(r=>finish=r);},1000,'Stalled',stop);
  for(let i=0;i<10;i++){await vi.advanceTimersByTimeAsync(900);pulse();}
  finish('a complete reply');await expect(pending).resolves.toBe('a complete reply');expect(stop).not.toHaveBeenCalled();
 });
 it('terminates a worker that stops making progress',async()=>{
  vi.useFakeTimers();const stop=vi.fn();
  const pending=withActivityDeadline(()=>new Promise<never>(()=>{}),1000,'Stalled',stop);
  const rejected=expect(pending).rejects.toThrow('Stalled');await vi.advanceTimersByTimeAsync(1000);await rejected;
  expect(stop).toHaveBeenCalledTimes(1);
 });
 it('cancel releases the worker immediately even when the worker ignores abort',async()=>{
  vi.useFakeTimers();const abort=new AbortController(),stop=vi.fn();
  const pending=withActivityDeadline(()=>new Promise<never>(()=>{}),1000,'Stalled',stop,abort.signal);
  const rejected=expect(pending).rejects.toThrow('Cancelled');abort.abort();await rejected;
  await vi.advanceTimersByTimeAsync(2000);expect(stop).toHaveBeenCalledTimes(1);
 });
});
