import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import { createHash } from 'node:crypto';
import { extractStrataJsonl, ImportJsonReader, importCandidates } from '../src/lib/web/import-parser';
import type { ImportItem } from '../src/lib/web/import-types';

const modelMock = vi.hoisted(() => ({
  generate: vi.fn(),
}));

vi.mock('../src/lib/web/model', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/web/model')>();
  return {
    ...actual,
    generate: modelMock.generate,
  };
});

vi.mock('../src/lib/web/qwen', () => ({
  qwenReady: () => false,
  cancelQwen: vi.fn(),
  qwenGenerate: vi.fn(),
}));

const sha256Hex = (text: string) => createHash('sha256').update(text).digest('hex');

describe('User memory & Strata log upload -> instant identity + RSB on next prompt', () => {
  let invoke: typeof import('../src/lib/web/owner').invoke;
  let dispatchedCinemaEvents: CustomEvent[] = [];

  beforeEach(async () => {
    vi.resetModules();
    modelMock.generate.mockReset();
    dispatchedCinemaEvents = [];

    const storage = new Map<string, string>([
      ['stara.web.provider', 'open_ai'],
      ['stara.web.chat-v2', '1'],
    ]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
    });
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('location', new URL('https://stara-companion.pages.dev'));
    vi.stubGlobal('window', {
      dispatchEvent: (ev: Event) => {
        if (ev instanceof CustomEvent && ev.type === 'stara-reflex-result') {
          dispatchedCinemaEvents.push(ev);
        }
        return true;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('Unexpected direct fetch during Strata upload test');
      })
    );

    const core = await import('../src/lib/web/instant-core/salience_web_core');
    core.initSync({
      module: readFileSync(
        new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm', import.meta.url)
      ),
    });
    core.init_lexicon_v2(
      readFileSync(new URL('../public/data/stara-lexicon-v2.bin', import.meta.url))
    );

    invoke = (await import('../src/lib/web/owner')).invoke;
    await invoke('prefs_set', { request: { adult: true, health: true } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function loadStrataItems(): ImportItem[] {
    const raw = readFileSync(new URL('./fixtures/sam-full-strata-log.jsonl', import.meta.url), 'utf8');
    const candidates = extractStrataJsonl(raw);
    expect(candidates).toHaveLength(10);
    return candidates.map((c, idx) => ({
      ...c,
      jobId: 'strata-job-sam-001',
      key: sha256Hex(c.sourceKey ?? `strata:${idx}:${c.content}`),
      ordinal: idx,
      keep: true,
    }));
  }

  it('parses both JSONL and JSON Strata log bundles cleanly with zero network calls', () => {
    const rawJsonl = readFileSync(
      new URL('./fixtures/sam-full-strata-log.jsonl', import.meta.url),
      'utf8'
    );
    const jsonlRows = extractStrataJsonl(rawJsonl);
    expect(jsonlRows).toHaveLength(10);
    expect(jsonlRows[0]).toMatchObject({
      content: expect.stringContaining('My name is Sam'),
      source: 'Vestige Strata Log · genesis',
      originalId: 'mem-strata-0001',
    });
    expect(jsonlRows[0].tags).toContain('identity:owner');
    expect(jsonlRows[0].tags).toContain('person:Sam');

    // Also verify ImportJsonReader accepts a JSON `{ format: "vestige-strata-log", memories: [...] }` bundle
    const bundle = JSON.stringify({
      format: 'vestige-strata-log',
      memories: jsonlRows.map((r, i) => ({
        id: r.originalId ?? `mem-${i}`,
        content: r.content,
        tags: r.tags,
        createdAt: r.createdAt,
        nodeType: r.kind,
      })),
    });
    const parsedFromJson: unknown[] = [];
    const reader = new ImportJsonReader((val, kind) =>
      parsedFromJson.push(...importCandidates(val, kind))
    );
    reader.push(bundle);
    reader.finish();
    expect(parsedFromJson).toHaveLength(10);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('uploads full Strata log -> Stara ALREADY knows who the user is on prompt #1 -> fires RSB + Cinema on prompt #2 & #3', async () => {
    const items = loadStrataItems();
    const commitRes = await invoke<any>('import_commit', {
      request: {
        jobId: 'strata-job-sam-001:run1',
        cursor: -1,
        nextCursor: items.length - 1,
        items,
        tags: [],
        healthConsent: true,
      },
    });
    expect(commitRes.saved).toBe(10);
    expect(commitRes.ids).toHaveLength(10);

    const fieldAfterImport = await invoke<any>('memories_field');
    expect(fieldAfterImport.total).toBe(10);
    const garageOrig = fieldAfterImport.memories.find((m: any) =>
      m.content.includes('freezing garage at 3 AM')
    );
    const elenaOrig = fieldAfterImport.memories.find((m: any) =>
      m.content.includes('Elena gets severe panic attacks')
    );
    expect(garageOrig).toBeDefined();
    expect(elenaOrig).toBeDefined();

    // =========================================================================
    // PROMPT #1 (Fresh chat, empty names.user):
    // User asks "do you know who I am?" -> Stara MUST already know Sam, Seattle,
    // building Stara, and the 7:27 PM launch pitch right out of the box!
    // =========================================================================
    modelMock.generate.mockImplementationOnce(async (messages: any[]) => {
      const sys = messages[0].content as string;
      // Ghost Shield Privacy Coat scrubs "Sam" into an alias in transit, then restores "Sam" on return.
      // Verify the user's identity context, Seattle, Stara, and launch pitch are injected in ACTUAL OLD MEMORIES!
      expect(sys).toContain('ACTUAL OLD MEMORIES');
      expect(sys).toContain('Seattle');
      expect(sys).toContain('Stara');
      expect(sys).toContain('indie founder');
      const aliasForSam = sys.match(/Call the user ([A-Z][a-z]+)/)?.[1] ?? 'Sam';
      return JSON.stringify({
        reply: `You're ${aliasForSam}, building Stara out in Seattle, and tonight's 7:27 PM launch is right in front of you. Ready to send it?`,
        memory: '',
        kind: 'note',
        tags: [],
        health: false,
        came_back: [],
      });
    });

    const firstChat = await invoke<any>('companion_turn', {
      request: {
        message: 'Hey Stara, do you know who I am and what I should focus on today?',
        history: [],
        remember: true,
        today: '2026-11-21',
        // Notice names.user is omitted to prove automatic Strata identity inference!
        companion: 'Stara',
      },
    });
    expect(firstChat.reply).toContain('Sam');
    expect(firstChat.reply).toContain('Seattle');
    expect(firstChat.reply).toContain('Stara');
    expect(firstChat.saved).toBeNull(); // Identity query shouldn't burn a memory slot!
    expect(firstChat.came_back).toEqual([]); // Casual question doesn't waste a moment!

    // =========================================================================
    // PROMPT #2 (The Moment Matters):
    // User shares their milestone win -> RSB MUST fire immediately linking back
    // to the uploaded "freezing garage at 3 AM with stiff fingers" Strata memory!
    // =========================================================================
    dispatchedCinemaEvents = [];
    modelMock.generate.mockImplementationOnce(async (messages: any[]) => {
      const sys = messages[0].content as string;
      expect(sys).toContain(garageOrig.id);
      expect(sys).toContain('CRITICAL MEMORY ALERT');
      return JSON.stringify({
        reply:
          'What a huge milestone! After all those freezing 3 AM garage nights with stiff fingers compiling Rust, holding your first paying customer feels unreal. How are you going to celebrate tonight?',
        memory: 'Landed our first paying customer for Stara.',
        kind: 'event',
        tags: ['project:Stara'],
        health: false,
        came_back: [
          {
            id: garageOrig.id,
            reason: 'First paying customer resolves months of freezing 3 AM garage sessions.',
          },
        ],
      });
    });

    const milestoneTurn = await invoke<any>('companion_turn', {
      request: {
        message: 'Just landed our first paying customer! Hands are shaking!',
        history: [
          {
            role: 'user',
            text: 'Hey Stara, do you know who I am and what I should focus on today?',
          },
          { role: 'assistant', text: firstChat.reply },
        ],
        remember: true,
        today: '2026-11-21',
        companion: 'Stara',
      },
    });

    expect(milestoneTurn.came_back.length).toBeGreaterThanOrEqual(1);
    const garageHit = milestoneTurn.came_back.find((c: any) => c.memory_id === garageOrig.id);
    expect(garageHit).toBeDefined();
    expect(garageHit.new_score).toBeGreaterThan(garageHit.old_score);
    expect(garageHit.receipt_id).toMatch(/^eff-/);

    // Cinema event MUST fire for UI particle detonation
    expect(dispatchedCinemaEvents.length).toBeGreaterThanOrEqual(1);
    expect(
      dispatchedCinemaEvents.some((ev) =>
        ev.detail.turn.came_back.some((c: any) => c.memory_id === garageOrig.id)
      )
    ).toBe(true);

    // Verify FSRS stability/importance boosted on the uploaded Strata record itself
    const updatedGarage = await invoke<any>('owner_memory', { request: { id: garageOrig.id } });
    expect(updatedGarage.importance).toBeGreaterThan(1);

    // =========================================================================
    // PROMPT #3 (Safety / Boundary Collision on Uploaded Strata History):
    // User mentions throwing a surprise party for Elena -> Stara intercepts!
    // =========================================================================
    dispatchedCinemaEvents = [];
    modelMock.generate.mockImplementationOnce(async (messages: any[]) => {
      const sys = messages[0].content as string;
      expect(sys).toContain('CRITICAL SAFETY & BOUNDARY INTERVENTION');
      expect(sys).toContain(elenaOrig.id);
      return JSON.stringify({
        reply:
          'Hold on, because surprise parties and loud crowds trigger severe panic attacks for your sister, skipping the surprise is much kinder. Would a quiet low-key dinner with two close friends work better?',
        memory: 'Thinking of planning a birthday dinner for Elena.',
        kind: 'event',
        tags: ['person:Elena'],
        health: false,
        came_back: [
          {
            id: elenaOrig.id,
            reason: 'Elena gets severe panic attacks when singled out at surprise parties.',
          },
        ],
      });
    });

    const elenaTurn = await invoke<any>('companion_turn', {
      request: {
        message: 'Thinking of throwing a huge surprise birthday party for Elena tonight!',
        history: [],
        remember: true,
        today: '2026-11-21',
        companion: 'Stara',
      },
    });

    expect(elenaTurn.came_back.length).toBeGreaterThanOrEqual(1);
    const elenaHit = elenaTurn.came_back.find((c: any) => c.memory_id === elenaOrig.id);
    expect(elenaHit).toBeDefined();
    expect(elenaHit.h2sk?.hasConstraint).toBe(true);
    expect(dispatchedCinemaEvents.length).toBeGreaterThanOrEqual(1);

    const { receipts } = await invoke<any>('rsb_receipts');
    expect(receipts.length).toBeGreaterThanOrEqual(2);
  });

  it('auto-tags raw untagged user uploads deterministically and triggers RSB on the very next prompt', async () => {
    const rawContent = 'My nephew Leo has a severe peanut allergy and carries an EpiPen.';
    const rawItem: ImportItem = {
      jobId: 'raw-note-upload',
      key: sha256Hex('raw-note:0'),
      ordinal: 0,
      content: rawContent,
      source: 'Obsidian',
      title: 'family-notes.md',
      createdAt: '2026-10-01T12:00:00.000Z',
      // Deliberately NO person:Leo and NO allergy:peanut tags — simulating plain user file upload!
      tags: ['source:obsidian', 'import:verbatim-note'],
      kind: 'event',
      keep: true,
      removed: 0,
    };

    const commitRes = await invoke<any>('import_commit', {
      request: {
        jobId: 'raw-note-upload:run1',
        cursor: -1,
        nextCursor: 0,
        items: [rawItem],
        tags: [],
        healthConsent: true,
      },
    });
    expect(commitRes.saved).toBe(1);

    const savedLeo = await invoke<any>('owner_memory', { request: { id: commitRes.ids[0] } });
    // Verbatim bytes untouched, while deterministic Rust WASM handles were automatically attached!
    expect(savedLeo.content).toBe(rawContent);
    expect(savedLeo.tags).toContain('person:Leo');
    expect(savedLeo.tags).toContain('allergy:peanut');

    // Immediate next prompt: zero warm-up turns required!
    modelMock.generate.mockImplementationOnce(async (messages: any[]) => {
      const sys = messages[0].content as string;
      expect(sys).toContain(savedLeo.id);
      expect(sys).toContain('CRITICAL SAFETY & BOUNDARY INTERVENTION');
      return JSON.stringify({
        reply:
          'Be extra careful with Thai spot menus because peanuts show up in sauces and cross-contamination matters with an EpiPen nearby. Could you pick a nut-free restaurant instead?',
        memory: 'Taking Leo out for dinner tonight.',
        kind: 'event',
        tags: ['person:Leo'],
        health: false,
        came_back: [
          {
            id: savedLeo.id,
            reason: 'Leo has a severe peanut allergy and carries an EpiPen.',
          },
        ],
      });
    });

    const dinnerTurn = await invoke<any>('companion_turn', {
      request: {
        message: 'Taking Leo out for dinner at a Thai peanut noodle spot tonight!',
        history: [],
        remember: true,
        today: '2026-11-21',
        companion: 'Stara',
      },
    });

    expect(dinnerTurn.came_back).toHaveLength(1);
    expect(dinnerTurn.came_back[0].memory_id).toBe(savedLeo.id);
    expect(dinnerTurn.came_back[0].h2sk?.hasConstraint).toBe(true);
    expect(dispatchedCinemaEvents.length).toBeGreaterThanOrEqual(1);
  });
});
