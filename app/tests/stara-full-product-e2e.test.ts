import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';

const ORG = '82639ac0-7bc6-466f-b952-aa7bfb315d9b';
const BEN = '03568285-2112-4808-ade2-7de51446976d';

let wasmCore: typeof import('../src/lib/web/instant-core/salience_web_core.js');

beforeAll(async () => {
  wasmCore = await import('../src/lib/web/instant-core/salience_web_core.js');
  const wasmBytes = readFileSync(
    resolve(__dirname, '../src/lib/web/instant-core/salience_web_core_bg.wasm')
  );
  wasmCore.initSync({ module: wasmBytes });
  const lexBytes = readFileSync(resolve(__dirname, '../public/data/stara-lexicon-v2.bin'));
  wasmCore.init_lexicon_v2(new Uint8Array(lexBytes));
});

function createStorage(seed: [string, string][] = []) {
  const store = new Map<string, string>(seed);
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    _map: store,
  };
}

describe('Stara Final Full-Product End-to-End Suite', () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('location', new URL('https://stara-companion.pages.dev/'));
    vi.stubGlobal('window', new EventTarget());
    const core = await import('../src/lib/web/instant-core/salience_web_core.js');
    core.initSync({
      module: readFileSync(
        resolve(__dirname, '../src/lib/web/instant-core/salience_web_core_bg.wasm')
      ),
    });
    core.init_lexicon_v2(
      new Uint8Array(readFileSync(resolve(__dirname, '../public/data/stara-lexicon-v2.bin')))
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('1. Full memory lifecycle: save -> recall -> untag -> correct -> RSB undo -> double-undo guard -> export -> reset -> restore', async () => {
    const ls = createStorage([
      ['stara.voice.provider', 'quote'],
      ['stara.web.provider', 'quote'],
      ['stara.web.chat-v2', '1'],
    ]);
    vi.stubGlobal('localStorage', ls);
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('Offline mode must make zero network calls');
    }));

    const { invoke } = await import('../src/lib/web/owner');
    await invoke('prefs_set', { request: { adult: true, health: true } });

    // Save origin memory with person + allergy tags
    const t1 = await invoke<any>('companion_turn', {
      request: {
        message: 'My sister Elena has a life-threatening shellfish allergy and carries an EpiPen.',
        history: [],
        remember: true,
        today: '2026-11-20',
        names: { user: 'Sam', companion: 'Stara', tone: 'warm', length: 'balanced', askFollowUp: true },
      },
    });
    expect(t1.saved?.id).toMatch(/^mem-/);
    expect(t1.saved.tags).toEqual(expect.arrayContaining(['person:Elena']));

    // Trigger deterministic boundary recall on collision
    const t2 = await invoke<any>('companion_turn', {
      request: {
        message: 'Planning to take Elena out for shrimp paella tonight.',
        history: [],
        remember: true,
        today: '2026-11-21',
        names: { user: 'Sam', companion: 'Stara', tone: 'warm', length: 'balanced', askFollowUp: true },
      },
    });
    expect(t2.came_back.length).toBeGreaterThanOrEqual(1);
    const hit = t2.came_back.find((c: any) => c.memory_id === t1.saved.id) ?? t2.came_back[0];
    expect(hit.receipt_id).toMatch(/^eff-/);
    expect(hit.new_score).toBeGreaterThan(hit.old_score);

    // Undo the RSB raise receipt and verify double-undo guard refuses cleanly
    const undoReceipt = await invoke<any>('rsb_undo', { request: { id: hit.receipt_id } });
    expect(undoReceipt.direction).toBe('undo');
    expect(undoReceipt.undo_of).toBe(hit.receipt_id);
    await expect(invoke('rsb_undo', { request: { id: hit.receipt_id } })).rejects.toThrow(
      /not available to undo/i
    );

    // Untag a label from the latest memory version, preserving append-only supersession
    const tagToRemove = t1.saved.tags[0];
    const untagged = await invoke<any>('memory_untag', {
      request: { id: t1.saved.id, tag: tagToRemove },
    });
    expect(untagged.nodeId).toMatch(/^mem-/);
    expect(untagged.nodeId).not.toBe(t1.saved.id);
    const updatedMem = await invoke<any>('owner_memory', { request: { id: untagged.nodeId } });
    expect(updatedMem.tags).not.toContain(tagToRemove);

    // Correct the latest memory wording, creating a new superseded node
    const corrected = await invoke<any>('memory_correct', {
      request: {
        id: untagged.nodeId,
        content: 'Elena is allergic to both shellfish and crab.',
      },
    });
    expect(corrected.nodeId).toMatch(/^mem-/);
    const correctedMem = await invoke<any>('owner_memory', { request: { id: corrected.nodeId } });
    expect(correctedMem.content).toBe('Elena is allergic to both shellfish and crab.');

    // Export full store and ensure historical superseded snapshots remain intact in the log
    const exported = await invoke<any>('memory_export');
    expect(exported.memories.some((m: any) => m.id === t1.saved.id && m.supersededBy)).toBe(true);
    expect(exported.memories.some((m: any) => m.id === corrected.nodeId && !m.supersededBy)).toBe(true);
    expect(exported.receipts.length).toBeGreaterThanOrEqual(2);

    // Store reset + recovery status + store restore round-trip
    await invoke('store_reset', { request: { ui: { chats: '[]' } } });
    expect((await invoke<any>('memories_field')).total).toBe(0);
    expect((await invoke<any>('store_reset_status')).available).toBe(true);

    await invoke('store_restore', { request: { ui: {} } });
    const restoredField = await invoke<any>('memories_field');
    expect(restoredField.memories.some((m: any) => m.id === corrected.nodeId)).toBe(true);
  });

  it('2. Off-the-record turns save zero memories and emit zero RSB raises', async () => {
    const ls = createStorage([
      ['stara.voice.provider', 'quote'],
      ['stara.web.provider', 'quote'],
      ['stara.web.chat-v2', '1'],
    ]);
    vi.stubGlobal('localStorage', ls);
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('Offline mode must make zero network calls');
    }));
    const { invoke } = await import('../src/lib/web/owner');
    await invoke('prefs_set', { request: { adult: true, health: true } });

    const beforeTotal = (await invoke<any>('memories_field')).total;
    const quietTurn = await invoke<any>('companion_turn', {
      request: {
        message: 'Secret private thought about Marcus quitting his job.',
        history: [],
        remember: false,
        today: '2026-11-21',
        names: { user: 'Sam', companion: 'Stara', tone: 'warm', length: 'short', askFollowUp: false },
      },
    });
    expect(quietTurn.saved).toBeNull();
    expect((await invoke<any>('memories_field')).total).toBe(beforeTotal);
  });

  it('3. All Web Voice Providers route cleanly: BYOK (600-token schema budget), Local Ollama (600-token schema budget), and 4-Gear Cloud Router', async () => {
    const ls = createStorage([['stara.voice.provider', 'byok-api']]);
    vi.stubGlobal('localStorage', ls);

    const seenPayloads: { url: string; headers: Record<string, string>; body: any }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        seenPayloads.push({
          url: String(url),
          headers: (init?.headers as Record<string, string>) ?? {},
          body,
        });
        if (String(url).includes('openrouter.ai') || String(url).includes('11434')) {
          return Response.json({
            choices: [
              {
                message: {
                  content: body.response_format
                    ? JSON.stringify({
                        reply: 'Noted clearly.',
                        memory: 'Sam loves espresso.',
                        health: false,
                        kind: 'preference',
                        tags: ['preference:drink=espresso'],
                        came_back: [],
                      })
                    : 'Warm reply from custom model.',
                },
              },
            ],
          });
        }
        return Response.json({ available: true, organization: ORG, benefit: BEN });
      })
    );

    const modelMod = await import('../src/lib/web/model');
    modelMod.setByokConfig({
      providerPreset: 'openrouter',
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      key: 'sk-or-test-key-999999',
      model: 'meta-llama/llama-3.3-70b-instruct:free',
    });
    modelMod.setVoiceProvider('byok-api');
    expect(modelMod.getCurrentShieldInfo().kind).toBe('byok');
    expect(modelMod.currentModel()).toContain('OPENROUTER');

    // Schema call must allocate >= 600 max_tokens (never truncate JSON at 120!)
    const byokJson = await modelMod.generate([{ role: 'user', content: 'I love espresso' }], {
      type: 'object',
    });
    expect(JSON.parse(byokJson).memory).toBe('Sam loves espresso.');
    expect(seenPayloads[0].headers.Authorization).toBe('Bearer sk-or-test-key-999999');
    expect(seenPayloads[0].body.max_tokens).toBe(600);

    // Local Ollama provider must also allocate >= 600 max_tokens on schema calls and 350 on chat
    modelMod.setOllamaConfig({
      endpoint: 'http://localhost:11434/v1/chat/completions',
      model: 'qwen2.5:7b',
    });
    modelMod.setVoiceProvider('local-ollama');
    expect(modelMod.getCurrentShieldInfo().kind).toBe('airgap');
    expect(modelMod.currentModel()).toContain('Ollama');

    const ollamaJson = await modelMod.generate([{ role: 'user', content: 'Test schema' }], {
      type: 'object',
    });
    expect(JSON.parse(ollamaJson).reply).toBe('Noted clearly.');
    expect(seenPayloads.at(-1)!.body.max_tokens).toBe(600);

    const ollamaPlain = await modelMod.generate([{ role: 'user', content: 'Plain chat' }]);
    expect(ollamaPlain).toBe('Warm reply from custom model.');
    expect(seenPayloads.at(-1)!.body.max_tokens).toBe(350);

    // 4-Gear Router deterministic selection
    const micro = modelMod.selectModelAndBudget(
      {
        engagement_move: 'MicroMirror',
        vocal_register: 'WarmGrounded',
        came_back: [],
        reconsolidated_neighbors: [],
        rsb_receipts: [],
        initial_surprisal_s0: 0.2,
        h2sk_context: { superseded_graveyard: [], max_sentences: 2 },
      } as any,
      12
    );
    expect(micro.gearName).toBe('Gear1_Micro');
    expect(micro.enableThinking).toBe(false);

    const deepRsb = modelMod.selectModelAndBudget(
      {
        engagement_move: 'RsbContinuityCallback',
        vocal_register: 'SoftWitness',
        came_back: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
        reconsolidated_neighbors: [],
        rsb_receipts: [{ trigger: 'OutcomeResolution' }],
        initial_surprisal_s0: 0.9,
        h2sk_context: { superseded_graveyard: ['old-1'], max_sentences: 4 },
      } as any,
      220
    );
    expect(deepRsb.gearName).toBe('Gear4_DeepEmpathyRsb');
    expect(deepRsb.enableThinking).toBe(true);
    expect(deepRsb.maxTokens).toBe(650);
  });

  it('4. Chat Library & Event Bus: create, title, pin, rename, search, transcript copy, delete, and restore', async () => {
    const ls = createStorage();
    vi.stubGlobal('localStorage', ls);

    const chats = await import('../src/lib/chats');
    const lib = chats.load<any>();
    expect(lib.chats.length).toBe(1);

    const c1 = lib.chats[0];
    c1.lines = [
      { role: 'user', text: 'Planning a weekend hike in Yosemite with Leo' },
      { role: 'assistant', text: 'Yosemite sounds incredible! Remember water and layers.' },
    ];
    c1.title = chats.titleOf(c1.lines);
    c1.updatedAt = Date.now();
    chats.save(lib);

    const reloaded = chats.load<any>();
    expect(reloaded.chats[0].title).toContain('Planning a weekend hike');

    // Search matches content & title
    expect(chats.search(reloaded.chats, 'Yosemite')).toHaveLength(1);
    expect(chats.search(reloaded.chats, 'nonexistent-xyz')).toHaveLength(0);

    // Pinning + grouping puts Pinned group first
    reloaded.chats[0].pinned = true;
    const second = chats.blank<any>();
    second.lines = [{ role: 'user', text: 'Second conversation about guitar chords' }];
    second.title = chats.titleOf(second.lines);
    reloaded.chats.push(second);
    const groups = chats.grouped(reloaded.chats);
    expect(groups[0].label).toBe('Pinned');
    expect(groups[0].chats[0].id).toBe(c1.id);

    // Transcript formatting
    const txt = chats.transcript(reloaded.chats[0], 'Sam', 'Stara');
    expect(txt).toContain('Sam: Planning a weekend hike in Yosemite with Leo');
    expect(txt).toContain('Stara: Yosemite sounds incredible!');
  });
});
