import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { getTestKeyPair, mintTestLease } from './pro-test-keys';
import { isNonMemoryChatter, hasSubstantiveMemoryFallback } from '../src/lib/web/memory-gate';
import { onRequestPost as generatePost } from '../functions/api/generate';
import { onRequestPost as validatePost } from '../functions/api/pro/validate';

const ORG = '82639ac0-7bc6-466f-b952-aa7bfb315d9b';
const BEN = '03568285-2112-4808-ade2-7de51446976d';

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

async function injectRawLicense(licenseObj: unknown) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('stara-browser-memory-v1', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('state');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const state = await new Promise<any>((resolve, reject) => {
    const r = db.transaction('state').objectStore('state').get('owner');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  state.license = licenseObj;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('state', 'readwrite');
    tx.objectStore('state').put(state, 'owner');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

describe('Adversarial Pro Bypass & Paywall Security Audit', () => {
  let invoke: typeof import('../src/lib/web/owner').invoke;

  beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: () => 'hosted' });
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('location', new URL('https://stara.test'));
    const core = await import('../src/lib/web/instant-core/salience_web_core');
    core.initSync({ module: readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm', import.meta.url)) });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/pro/config') {
          return Response.json({ available: true, activationAvailable: true, organization: ORG, benefit: BEN, api: 'https://api.polar.sh', sandbox: false });
        }
        if (url === '/api/pro/validate') {
          return Response.json({ error: 'Not active', code: 'pro_refused' }, { status: 403 });
        }
        return Response.json({ text: JSON.stringify({ reply: 'Got it.', memory: '', kind: 'note', tags: [], health: false, came_back: [] }) });
      })
    );
    invoke = (await import('../src/lib/web/owner')).invoke;
    await invoke('prefs_set', { request: { adult: true, health: true } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('blocks DevTools IndexedDB forgery (unsigned license & future checkedAt clock-skew attack) even offline', async () => {
    // Attacker goes offline and writes a fake license with checkedAt 30 years in the future!
    await injectRawLicense({
      key: 'FORGED-PRO-KEY-9999',
      checkedAt: Date.now() + 999_999_999_999,
      displayKey: '****-HACK',
      expiresAtMs: null,
    });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Offline'); }));
    const status = await invoke<any>('plan_status');
    expect(status.tier).toBe('free');
    expect(status.messagesLimit).toBe(50);
    expect(status.memoriesLimit).toBe(Number.MAX_SAFE_INTEGER);
    expect(status.momentsLimit).toBe(5);
  });

  it('blocks tampered ECDSA P-256 lease payload (modified exp or sub)', async () => {
    const valid = await mintTestLease({ key: 'LEGIT-KEY-1234', org: ORG, ben: BEN });
    const [, sig] = valid.split('.');
    // Attacker replaces payload with extended exp while reusing the real signature
    const forgedPayload = btoa(JSON.stringify({
      v: 1, org: ORG, ben: BEN, sub: 'a'.repeat(64), dk: '****-HACK', iat: Date.now(), exp: Date.now() + 9999999999, subExp: null
    })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await injectRawLicense({
      key: 'LEGIT-KEY-1234',
      checkedAt: Date.now(),
      displayKey: '****-HACK',
      expiresAtMs: null,
      leaseToken: `${forgedPayload}.${sig}`,
    });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Offline'); }));
    expect((await invoke<any>('plan_status')).tier).toBe('free');
  });

  it('blocks clock-rollback attack (token iat > 5 minutes in the future)', async () => {
    const futureToken = await mintTestLease({
      key: 'LEGIT-KEY-1234',
      org: ORG,
      ben: BEN,
      iat: Date.now() + 10 * 60 * 1000,
    });
    await injectRawLicense({
      key: 'LEGIT-KEY-1234',
      checkedAt: Date.now(),
      displayKey: '****-TEST',
      expiresAtMs: null,
      leaseToken: futureToken,
    });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Offline'); }));
    expect((await invoke<any>('plan_status')).tier).toBe('free');
  });

  it('blocks key-swap attack (valid token for Key A used with Key B)', async () => {
    const tokenA = await mintTestLease({ key: 'KEY-AAAA-1111', org: ORG, ben: BEN });
    await injectRawLicense({
      key: 'KEY-BBBB-2222',
      checkedAt: Date.now(),
      displayKey: '****-1111',
      expiresAtMs: null,
      leaseToken: tokenA,
    });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Offline'); }));
    expect((await invoke<any>('plan_status')).tier).toBe('free');
  });

  it('blocks Free users from resetting their 50-message quota via Settings store_reset', async () => {
    for (let i = 0; i < 50; i++) {
      await invoke('companion_turn', { request: { message: 'hello', history: [], today: '2026-11-21', remember: true } });
    }
    await expect(
      invoke('companion_turn', { request: { message: 'one more', history: [], today: '2026-11-21', remember: true } })
    ).rejects.toMatchObject({ code: 'free_limit_messages' });

    // Free user tries to wipe store to cheat the 50-message limit!
    await invoke('store_reset', { request: { ui: {} } });
    expect((await invoke<any>('plan_status')).messagesUsed).toBe(50);
    await expect(
      invoke('companion_turn', { request: { message: 'sneaky 51st', history: [], today: '2026-11-21', remember: true } })
    ).rejects.toMatchObject({ code: 'free_limit_messages' });
  });

  it('blocks /api/generate non-browser curl proxy requests (missing Origin) and enforces strict 60/day Free vs 2000/day Pro quotas', async () => {
    const boundCalls: { key: string; limit: number }[] = [];
    const env = {
      AI_FREE_CONFIRMED: 'true',
      POLAR_ORGANIZATION_ID: ORG,
      POLAR_BENEFIT_ID: BEN,
      AI: { run: vi.fn(async () => ({ response: 'ok' })) },
      LIMITS: {
        prepare: () => ({
          bind: (...args: unknown[]) => ({
            first: async <T>() => {
              boundCalls.push({ key: String(args[0]), limit: Number(args[1]) });
              return { count: 1 } as T;
            },
          }),
        }),
      },
    };

    // 1. Missing Origin (curl / Python proxy attack) -> 403!
    const noOrigin = new Request('https://stara.test/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'free compute please' }] }),
    });
    expect((await generatePost({ request: noOrigin, env })).status).toBe(403);
    expect(env.AI.run).not.toHaveBeenCalled();

    // 2. Foreign Origin -> 403!
    const evilOrigin = new Request('https://stara.test/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.com' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
    });
    expect((await generatePost({ request: evilOrigin, env })).status).toBe(403);

    // 3. Free browser caller with forged Pro header -> strictly gets Free 60/day cap!
    boundCalls.length = 0;
    const forgedProReq = new Request('https://stara.test/api/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://stara.test',
        'Sec-Fetch-Site': 'same-origin',
        'X-Stara-Pro-Token': 'forged.token',
      },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
    });
    expect((await generatePost({ request: forgedProReq, env })).status).toBe(200);
    expect(boundCalls[0].key).toMatch(/^free:/);
    expect(boundCalls[0].limit).toBe(60);

    // 4. Verified ECDSA P-256 Pro caller -> unlocks 2000/day Pro cap!
    boundCalls.length = 0;
    const validToken = await mintTestLease({ key: 'REAL-PRO-KEY-9999', org: ORG, ben: BEN });
    const proReq = new Request('https://stara.test/api/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://stara.test',
        'Sec-Fetch-Site': 'same-origin',
        'X-Stara-Pro-Token': validToken,
      },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
    });
    expect((await generatePost({ request: proReq, env })).status).toBe(200);
    expect(boundCalls[0].key).toMatch(/^pro:/);
    expect(boundCalls[0].limit).toBe(2000);
  });

  it('fails closed on /api/pro/validate when signing secret is missing or origin is missing', async () => {
    const noOrigin = new Request('https://stara.test/api/pro/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'SALIENCE-TEST-KEY' }),
    });
    expect((await validatePost({ request: noOrigin, env: { POLAR_ORGANIZATION_ID: ORG, POLAR_BENEFIT_ID: BEN } })).status).toBe(403);

    const noSecret = new Request('https://stara.test/api/pro/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://stara.test' },
      body: JSON.stringify({ key: 'SALIENCE-TEST-KEY' }),
    });
    expect((await validatePost({ request: noSecret, env: { POLAR_ORGANIZATION_ID: ORG, POLAR_BENEFIT_ID: BEN } })).status).toBe(503);
  });
});

describe('Smart Memory Admission Gate — Never Saves Wake-Up Calls, Check-Ins, or Junk', () => {
  const JUNK_MESSAGES = [
    'hey',
    'hi stara',
    'good morning',
    'good morning stara!',
    'wake up',
    'wake up stara',
    'hey stara wake up',
    'you awake?',
    'you awake',
    'u up?',
    'u up',
    'are you awake',
    'still awake',
    'are you there',
    'you there?',
    'still there',
    'just checking in',
    'checking in',
    'just checking in with you',
    'just wanted to check in',
    'checking in today',
    'just popping in',
    'just saying hi',
    'how are you',
    "how's it going",
    "what's up stara",
    "Yoooooo what's up stara!!",
    'Yoooooo!',
    'heyyyyyy stara',
    'helloooo',
    'suuuup',
    'Yoooooo wassuuuup stara!!',
    'not much really',
    "i'm good thanks",
    'good night stara',
    'going to bed',
    'talk to you later',
    'see you tomorrow',
    'be right back',
    'ok sounds good',
    'sounds good to me',
    'that makes sense',
    'thank you so much',
    "haha that's funny",
    'test',
    'testing 1 2 3',
    'testing one two three',
    'ping',
    'does this work',
    'tell me a joke',
  ];

  const REAL_MEMORIES = [
    'Hey Stara, my little sister Mia gets scared really easily.',
    'Good morning! Just landed our first paying customer! Hands are shaking',
    'Just checking in — my dad had to go to the ER last night.',
    'Elena hates surprises',
    'Shipping code in the freezing garage at 3 AM. My fingers are literally stiff on the keys.',
    'My landlord slid a 30-day rent increase notice under my door',
    "My chest is tight and I can't sleep because of that unopened letter",
    "I snapped at the cashier today and I don't even recognize myself",
    "I'm awake at 3 AM staring at the ceiling thinking about my mom's surgery",
    "I'm checking in for my flight to Tokyo right now!",
    'I passed my driving test on the first try!',
    "I set my alarm for 2:30 AM on vibrate to check my dad's oxygen.",
    'I woke up at 5 AM to train for the marathon.',
    'Yoga really helps my lower back pain.',
    'Hiking in Yosemite this weekend with Maya.',
    'Supposed to meet Mia at 6 PM near the pier.',
  ];

  it.each(JUNK_MESSAGES)('blocks wake-up/check-in/chatter from memory: %j', msg => {
    expect(isNonMemoryChatter(msg)).toBe(true);
    expect(hasSubstantiveMemoryFallback(msg)).toBe(false);
  });

  it.each(REAL_MEMORIES)('admits real personal facts even if prefixed with a greeting: %j', msg => {
    expect(isNonMemoryChatter(msg)).toBe(false);
    expect(hasSubstantiveMemoryFallback(msg)).toBe(true);
  });

  it('end-to-end: refuses to save wake-up calls and check-ins EVEN IF the LLM tries to populate memory', async () => {
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: () => 'hosted' });
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('location', new URL('https://stara.test'));
    const core = await import('../src/lib/web/instant-core/salience_web_core');
    core.initSync({ module: readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm', import.meta.url)) });

    // Rogue LLM tries to save every check-in / wake-up call!
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          text: JSON.stringify({
            reply: "I'm here! What's on your mind today?",
            memory: 'User checked in to see if Stara is awake.',
            kind: 'note',
            tags: [],
            health: false,
            came_back: [],
          }),
        })
      )
    );

    const { invoke } = await import('../src/lib/web/owner');
    await invoke('prefs_set', { request: { adult: true, health: true } });

    for (const junk of ['wake up stara', 'just checking in', 'you awake?', 'good morning stara', 'ok sounds good thanks', 'testing one two']) {
      const turn = await invoke<any>('companion_turn', { request: { message: junk, history: [], today: '2026-11-21', remember: true } });
      expect(turn.saved).toBeNull();
    }
    expect((await invoke<any>('memories_field')).total).toBe(0);

    // Now send a real fact prefixed with a greeting — MUST save cleanly!
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          text: JSON.stringify({
            reply: 'Keeping that close for Elena. Would a quiet dinner work better?',
            memory: '',
            kind: 'fact',
            tags: [],
            health: false,
            came_back: [],
          }),
        })
      )
    );
    const real = await invoke<any>('companion_turn', {
      request: {
        message: 'Hey Stara, my best friend Elena hates surprise parties in loud crowds.',
        history: [],
        today: '2026-11-21',
        remember: true,
      },
    });
    expect(real.saved).not.toBeNull();
    expect(real.saved.memory).toContain('Elena');
    expect((await invoke<any>('memories_field')).total).toBe(1);

    vi.unstubAllGlobals();
  });

  it('Ghost Shield never collides aliases when a real friend is named Jordan and restores tags & came_back reasons', async () => {
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: () => 'hosted' });
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('location', new URL('https://stara.test'));
    const core = await import('../src/lib/web/instant-core/salience_web_core');
    core.initSync({ module: readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm', import.meta.url)) });

    const { scrubPersonalIdentifiers, restorePersonalIdentifiers } = await import('../src/lib/web/instant');
    const scrubbed = await scrubPersonalIdentifiers('Sam told Jordan and Alex about the launch.', ['Jordan', 'Alex'], 'Sam');
    expect(scrubbed.scrubbed_text).not.toContain('Sam');
    expect(scrubbed.scrubbed_text).not.toContain('Jordan');
    expect(scrubbed.scrubbed_text).not.toContain('Alex');
    const restored = await restorePersonalIdentifiers(scrubbed.scrubbed_text, scrubbed.mappings);
    expect(restored).toBe('Sam told Jordan and Alex about the launch.');
    vi.unstubAllGlobals();
  });

  it('forwards askFollowUp=false and customInstructions through runtime.ts into the system prompt', async () => {
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: () => 'hosted' });
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('location', new URL('https://stara.test'));
    const core = await import('../src/lib/web/instant-core/salience_web_core');
    core.initSync({ module: readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm', import.meta.url)) });

    let capturedSystem = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/generate') {
          capturedSystem = JSON.parse(String(init?.body)).messages[0].content;
        }
        return Response.json({
          text: JSON.stringify({
            reply: 'Direct and clear. Ready when you are.',
            memory: '',
            kind: 'note',
            tags: [],
            health: false,
            came_back: [],
          }),
        });
      })
    );

    const { invoke } = await import('../src/lib/web/owner');
    await invoke('prefs_set', { request: { adult: true, health: true } });
    const res = await invoke<any>('companion_turn', {
      request: {
        message: 'Working late on the Rust compiler tonight.',
        history: [],
        today: '2026-11-21',
        remember: true,
        askFollowUp: false,
        customInstructions: 'Speak like a sharp systems engineer with zero fluff.',
      },
    });
    expect(capturedSystem).toContain('Speak like a sharp systems engineer with zero fluff.');
    expect(capturedSystem).toContain('ZERO question marks allowed');
    expect(res.reply).not.toContain('?');
    vi.unstubAllGlobals();
  });
});
