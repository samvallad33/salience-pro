import {afterEach,describe,expect,it,vi} from 'vitest';
import {exactId} from '../src/lib/contract';
import {desktopReads} from '../src/lib/desktop/runtime';
import {browserReads} from '../src/lib/browser';
import {overview,memory,receipt,auditError} from './fixture-routes';
const invoke=vi.hoisted(()=>vi.fn());
vi.mock('@tauri-apps/api/core',()=>({invoke}));
afterEach(()=>{vi.restoreAllMocks();invoke.mockReset();});

describe('typed desktop reads',()=>{
  it('maps all four operations to fixed command names and DTOs',async()=>{
    invoke.mockResolvedValueOnce(overview).mockResolvedValueOnce(memory).mockResolvedValueOnce(receipt).mockRejectedValueOnce(auditError);
    expect(await desktopReads.overview()).toEqual(overview);
    expect(await desktopReads.memory(memory.id)).toEqual(memory);
    expect(await desktopReads.receipt(receipt.receipt_id)).toEqual(receipt);
    await expect(desktopReads.trace(memory.id)).rejects.toThrow(auditError.message);
    expect(invoke.mock.calls).toEqual([
      ['dashboard_overview',{}],['memory_get',{request:{id:memory.id}}],
      ['receipt_get',{request:{id:receipt.receipt_id}}],['memory_trace',{request:{id:memory.id}}],
    ]);
  });
  it.each(['../../.operator','https://evil.example','mem-000000000000000A','mem-0000000000000001\n','x'.repeat(10000)])('rejects invalid input before IPC: %.40s',id=>{
    expect(()=>desktopReads.memory(id)).toThrow('invalid_id');expect(invoke).not.toHaveBeenCalled();
  });
  it('exposes no arbitrary call or mutation method',()=>{
    expect(Object.keys(desktopReads).sort()).toEqual(['memory','overview','receipt','trace']);
    expect(Object.isFrozen(desktopReads)).toBe(true);
  });
  it('contains unknown IPC errors without leaking raw data',async()=>{
    invoke.mockRejectedValue({token:'do not expose'});
    await expect(desktopReads.overview()).rejects.toThrow('The local read transport is unavailable');
  });
});

describe('browser fixture transport',()=>{
  it('uses only fixed relative GET routes without credentials or redirects',async()=>{
    const fetch=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify(memory)));
    expect(await browserReads.memory(memory.id)).toEqual(memory);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(`/api/memories/${memory.id}`,{method:'GET',redirect:'error',credentials:'omit'});
  });
  it('surfaces unavailable audit truth',async()=>{
    vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify(auditError),{status:503}));
    await expect(browserReads.trace(memory.id)).rejects.toThrow(auditError.message);
  });
  it('does not reinterpret receipt handles as memory handles',()=>{
    expect(()=>exactId(receipt.receipt_id,'mem-')).toThrow();
  });
});
