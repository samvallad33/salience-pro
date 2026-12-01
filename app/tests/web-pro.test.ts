import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { getTestKeyPair, mintTestLease } from './pro-test-keys';

const organization = '82639ac0-7bc6-466f-b952-aa7bfb315d9b';
const benefit = '03568285-2112-4808-ade2-7de51446976d';

vi.mock('../src/lib/web/pro-lease', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/lib/web/pro-lease')>();
  return {
    ...actual,
    verifyProLease: async (token: string | undefined | null, opts?: Parameters<typeof actual.verifyProLease>[1]) => {
      const { publicJwk } = await getTestKeyPair();
      return actual.verifyProLease(token, { ...opts, publicJwk: opts?.publicJwk ?? publicJwk });
    },
  };
});

let invoke: typeof import('../src/lib/web/owner').invoke;
let revoked = false;
let answer: Record<string, unknown>;

beforeEach(async () => {
  vi.resetModules();
  revoked = false;
  vi.stubGlobal('localStorage', { getItem: () => 'hosted' });
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('location', new URL('https://stara.test'));
  answer = { reply: 'I understand.', memory: 'A saved fact.', kind: 'fact', tags: ['person:Mia'], health: false, came_back: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/pro/config') {
        return Response.json({ available: true, activationAvailable: true, organization, benefit, api: 'https://api.polar.sh', sandbox: false });
      }
      if (url === '/api/pro/validate') {
        if (revoked) return Response.json({ error: 'Revoked', code: 'pro_refused' }, { status: 403 });
        const body = JSON.parse(String(init?.body ?? '{}')) as { key: string };
        const leaseToken = await mintTestLease({ key: body.key, org: organization, ben: benefit });
        return Response.json({ displayKey: '****-TEST', checkedAt: Date.now(), expiresAtMs: null, leaseToken });
      }
      return Response.json({ text: JSON.stringify(answer) });
    })
  );
  invoke = (await import('../src/lib/web/owner')).invoke;
  await invoke('prefs_set', { request: { adult: true, health: false } });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const call = () => invoke<any>('companion_turn', { request: { message: 'A fictional test fact.', history: [], today: '2026-11-05', remember: true } });
const unlock = () => invoke<any>('pro_activate', { request: { key: 'SALIENCE-TEST-KEY' } });

describe('real web Free and Pro behavior', () => {
  it('preserves verified Pro through reset and restore with zero usage after reset', async () => {
    await call();
    await unlock();
    // New purchases may remain closed without disabling an existing valid key.
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ available: false, activationAvailable: true, organization, benefit })));
    invoke = (await import('../src/lib/web/owner')).invoke;
    await invoke('store_reset', { request: { ui: {} } });
    const clean = await invoke<any>('plan_status');
    expect(clean).toMatchObject({ tier: 'pro', messagesUsed: 0, memories: 0, moments: 0, proAvailable: false, activationAvailable: true });
    expect(clean.messagesLimit).toBe(Number.MAX_SAFE_INTEGER);
    expect(clean.memoriesLimit).toBe(Number.MAX_SAFE_INTEGER);
    expect(clean.momentsLimit).toBe(Number.MAX_SAFE_INTEGER);
    await invoke('store_restore', { request: { ui: {} } });
    expect(await invoke('plan_status')).toMatchObject({ tier: 'pro', messagesUsed: 1, memories: 1 });
  });

  it('keeps a validated offline lease after reopening, while an explicit closed launch gate remains Free', async () => {
    await call();
    await unlock();
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Offline'); }));
    invoke = (await import('../src/lib/web/owner')).invoke;
    expect((await invoke<any>('plan_status')).tier).toBe('pro');
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ available: false })));
    invoke = (await import('../src/lib/web/owner')).invoke;
    expect((await invoke<any>('plan_status')).tier).toBe('free');
  });

  it('never includes an activated license in a memory download', async () => {
    await call();
    await unlock();
    const copy = await invoke<any>('memory_export');
    expect(copy.memories).toHaveLength(1);
    expect(JSON.stringify(copy)).not.toContain('SALIENCE-TEST-KEY');
    expect(copy).not.toHaveProperty('license');
  });

  it('allows uncapped memory storage past 25 on Free (RSB moments remain the only Pro gate)', async () => {
    for (let i = 0; i < 30; i++) {
      const turn = await call();
      expect(turn.saved).not.toBeNull();
      expect(turn.held).toBeUndefined();
    }
    expect((await invoke<any>('memories_field')).total).toBe(30);
    const status = await invoke<any>('plan_status');
    expect(status.tier).toBe('free');
    expect(status.memoriesLimit).toBe(Number.MAX_SAFE_INTEGER);
    expect(status.momentsLimit).toBe(5);
  });

  it('holds a sixth recall without leaking recalled content, blocks Undo/reset quota farming, and writes a real linked receipt on unlock', async () => {
    const savedIds: string[] = [];
    for (let i = 0; i < 6; i++) {
      answer = { reply: `Saved fact ${i}.`, memory: `Fictional fact number ${i} about Mia.`, kind: 'fact', tags: ['person:Mia'], health: false, came_back: [] };
      const t = await call();
      savedIds.push(t.saved.id);
    }
    // Trigger 5 distinct Free RSB moments
    for (let i = 0; i < 5; i++) {
      answer = {
        reply: `Recalled fact ${i}.`,
        memory: `Follow up ${i} for Mia.`,
        kind: 'fact',
        tags: ['person:Mia'],
        health: false,
        came_back: [{ id: savedIds[i], reason: `Fact ${i} matters now.` }],
      };
      const raised = await call();
      expect(raised.came_back).toHaveLength(1);
    }
    expect((await invoke<any>('plan_status')).moments).toBe(5);

    // Undo MUST reverse FSRS-7 stability without refunding the Free RSB moment slot!
    const beforeUndo = (await invoke<any>('rsb_receipts')).receipts;
    await invoke('rsb_undo', { request: { id: beforeUndo[0].receipt_id } });
    expect((await invoke<any>('owner_memory', { request: { id: beforeUndo[0].memory_id } })).importance).toBeLessThan(beforeUndo[0].new_score);
    expect((await invoke<any>('plan_status')).moments).toBe(5);

    // Sixth recall MUST be held, clear `used`, and NOT leak the recalled reply text for Free!
    answer = {
      reply: 'SECRET RECALLED CONTENT THAT MUST NOT LEAK ON FREE.',
      memory: 'Sixth recall trigger for Mia.',
      kind: 'fact',
      tags: ['person:Mia'],
      health: false,
      came_back: [{ id: savedIds[5], reason: 'Sixth fact matters now.' }],
    };
    const held = await call();
    expect(held.came_back).toEqual([]);
    expect(held.used).toEqual([]);
    expect(held.reply).not.toContain('SECRET RECALLED CONTENT');
    expect(held.held.limit).toBe('moments');

    // Resetting the store on Free MUST NOT reset cumulative RSB moments either!
    await invoke('store_reset', { request: { ui: {} } });
    expect((await invoke<any>('plan_status')).moments).toBe(5);
    await invoke('store_restore', { request: { ui: {} } });
    expect((await invoke<any>('plan_status')).moments).toBe(5);

    // Unlocking Pro releases the held 6th moment with a real linked receipt!
    const unlocked = await unlock();
    const { receipts } = await invoke<any>('rsb_receipts');
    const raises = receipts.filter((r: any) => r.direction === 'raise');
    expect(raises).toHaveLength(6);
    expect(raises[0].trigger_id).toBe(unlocked.released.saved[0]);
  });

  it('a revoked license returns to Free without removing saved memories', async () => {
    await call();
    await unlock();
    revoked = true;
    const later = Date.now() + 13 * 3600000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    expect((await invoke<any>('pro_refresh')).tier).toBe('free');
    expect((await invoke<any>('memories_field')).total).toBe(1);
  });

  it('stops Free after 50 turns before another model request, and Pro can continue', async () => {
    answer.memory = '';
    for (let i = 0; i < 50; i++) await call();
    const before = vi.mocked(fetch).mock.calls.length;
    await expect(call()).rejects.toMatchObject({ code: 'free_limit_messages' });
    expect(vi.mocked(fetch).mock.calls.length).toBe(before);
    await unlock();
    await expect(call()).resolves.toHaveProperty('reply', 'I understand.');
  });
});
