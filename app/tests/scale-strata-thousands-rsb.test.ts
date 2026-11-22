import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import { createHash } from 'node:crypto';
import { extractStrataJsonl } from '../src/lib/web/import-parser';
import type { ImportItem } from '../src/lib/web/import-types';

const LIVE_EDGE = 'https://stara-companion.pages.dev';
const realFetch = globalThis.fetch;
const sha256Hex = (text: string) => createHash('sha256').update(text).digest('hex');

const NOISE_TOPICS = [
  'Picked up sourdough bread, oat milk, and roasted almonds from Ballard Market.',
  'Replaced the kitchen water filter cartridge and reset the fridge reminder.',
  'Went for a 4-mile jog along the Burke-Gilman trail before the rain started.',
  'Sorted through old tax receipts from 2024 and archived the PDFs in Drive.',
  'Synced with the accountant about quarterly estimated state filings.',
  'Changed the oil and rotated the tires on the Subaru at the shop on 15th.',
  'Watched a documentary about deep-sea hydrothermal vents and tube worms.',
  'Made spicy miso ramen with soft-boiled eggs and charred scallions for dinner.',
  'Repotted the monstera plant near the living room window with fresh bark mix.',
  'Read two chapters of Designing Data-Intensive Applications on the ferry.',
  'Dropped off three boxes of winter sweaters at Goodwill on Capitol Hill.',
  'Fixed a squeaky hinge on the back patio door with dry silicone spray.',
  'Ordered replacement HEPA filters for the bedroom air purifier.',
  'Tried a new single-origin Ethiopian pour-over at the roaster downtown.',
  'Booked a routine dental cleaning for the second Tuesday of next month.',
  'Updated the home router firmware and rotated the guest Wi-Fi passphrase.',
  'Walked down to Golden Gardens at sunset to watch the ferries cross Puget Sound.',
  'Cleaned out the espresso machine group head and backflushed with Cafiza.',
  'Picked up a fresh notebook and 0.5mm black gel pens from Kinokuniya.',
  'Scheduled the annual chimney inspection before the autumn storms arrive.'
];

const NOISE_PLACES = ['Seattle', 'Ballard', 'Fremont', 'Capitol Hill', 'Bainbridge', 'Tacoma'];
const NOISE_TAGS = ['note', 'daily', 'errand', 'routine', 'journal', 'reading', 'home'];

function buildThousandsStrataJsonl(totalCount = 2500): {
  jsonl: string;
  needles: {
    identityId: string;
    garageId: string;
    elenaId: string;
    dadId: string;
    mayaId: string;
  };
} {
  const lines: string[] = [];
  const startMs = Date.UTC(2024, 0, 1, 9, 0, 0);

  const needles = {
    identityId: 'mem-strata-needle-identity',
    garageId: 'mem-strata-needle-garage',
    elenaId: 'mem-strata-needle-elena',
    dadId: 'mem-strata-needle-dad',
    mayaId: 'mem-strata-needle-maya'
  };

  for (let i = 0; i < totalCount; i++) {
    const ts = new Date(startMs + i * 3_600_000 * 4).toISOString();
    if (i === 17) {
      lines.push(
        JSON.stringify({
          id: needles.identityId,
          content:
            "My name is Sam, I live in Seattle, and I'm an indie founder building Stara and Vestige out of my garage.",
          tags: ['identity:owner', 'person:Sam', 'place:Seattle', 'project:Stara'],
          createdAt: ts,
          nodeType: 'fact',
          source: 'Vestige Strata Log · genesis'
        })
      );
    } else if (i === 483) {
      lines.push(
        JSON.stringify({
          id: needles.garageId,
          content:
            'Spent another freezing 3 AM night in the garage with numb fingers compiling our Rust WASM core before sunrise so Stara could launch.',
          tags: ['project:Stara', 'person:Sam', 'milestone:grind'],
          createdAt: ts,
          nodeType: 'event',
          source: 'Vestige Strata Log · journal'
        })
      );
    } else if (i === 1142) {
      lines.push(
        JSON.stringify({
          id: needles.elenaId,
          content:
            'My sister Elena gets severe panic attacks and sensory overload around sudden loud noises and flashing strobe lights.',
          tags: ['person:Elena', 'boundary:no_strobe_lights', 'health:sensory_overload'],
          createdAt: ts,
          nodeType: 'fact',
          source: 'Vestige Strata Log · family'
        })
      );
    } else if (i === 1891) {
      lines.push(
        JSON.stringify({
          id: needles.dadId,
          content:
            "Set my phone alarm to vibrate at 2:30 AM so checking my dad's oxygen concentrator doesn't wake the whole house.",
          tags: ['person:Dad', 'health:caregiving'],
          createdAt: ts,
          nodeType: 'event',
          source: 'Vestige Strata Log · caregiving'
        })
      );
    } else if (i === 2310) {
      lines.push(
        JSON.stringify({
          id: needles.mayaId,
          content:
            'Maya has a life-threatening anaphylactic peanut allergy and always carries an EpiPen in her jacket pocket.',
          tags: ['person:Maya', 'allergy:peanut'],
          createdAt: ts,
          nodeType: 'fact',
          source: 'Vestige Strata Log · safety'
        })
      );
    } else {
      const base = NOISE_TOPICS[i % NOISE_TOPICS.length];
      const place = NOISE_PLACES[i % NOISE_PLACES.length];
      const tag = NOISE_TAGS[i % NOISE_TAGS.length];
      lines.push(
        JSON.stringify({
          id: `mem-strata-noise-${String(i).padStart(5, '0')}`,
          content: `${base} (Log entry #${i + 1} around ${place}).`,
          tags: [`topic:${tag}`, `place:${place}`],
          createdAt: ts,
          nodeType: 'note',
          source: 'Vestige Strata Log · archive'
        })
      );
    }
  }

  return { jsonl: lines.join('\n'), needles };
}

describe('Scale Strata Store (2,500+ Memories) -> Live Gemma 4 26B Instant First-Turn RSB', () => {
  let invoke: typeof import('../src/lib/web/owner').invoke;
  let dispatchedCinemaEvents: CustomEvent[] = [];

  beforeEach(async () => {
    vi.resetModules();
    dispatchedCinemaEvents = [];

    const values = new Map<string, string>([
      ['stara.web.provider', 'stara-cloud'],
      ['stara.web.chat-v2', '1']
    ]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => values.set(k, v),
      removeItem: (k: string) => values.delete(k)
    });
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('location', new URL(LIVE_EDGE));
    vi.stubGlobal('window', {
      dispatchEvent: (ev: Event) => {
        if (ev instanceof CustomEvent && ev.type === 'stara-reflex-result') {
          dispatchedCinemaEvents.push(ev);
        }
        return true;
      }
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (urlStr.includes('stara-lexicon-v2.bin')) {
          const bin = readFileSync(new URL('../public/data/stara-lexicon-v2.bin', import.meta.url));
          return new Response(bin, {
            status: 200,
            headers: { 'Content-Type': 'application/octet-stream' }
          });
        }
        if (urlStr.startsWith('/api/generate') || urlStr.endsWith('/api/generate')) {
          const headers = new Headers(init?.headers ?? {});
          headers.set('Origin', LIVE_EDGE);
          headers.set('Referer', `${LIVE_EDGE}/`);
          headers.set('Sec-Fetch-Site', 'same-origin');
          headers.set('Content-Type', 'application/json');
          const tFetch = performance.now();
          const bodyObj = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
          console.log(`[FETCH /api/generate] thinking=${bodyObj.thinking} max_tokens=${bodyObj.max_tokens} payload_bytes=${String(init?.body ?? '').length}`);
          const res = await realFetch(`${LIVE_EDGE}/api/generate`, {
            method: 'POST',
            headers,
            body: init?.body
          });
          console.log(`[FETCH /api/generate] status=${res.status} elapsed=${Math.round(performance.now() - tFetch)}ms`);
          return res;
        }
        if (urlStr.startsWith('/api/pro/config')) {
          return Response.json({ available: true, activationAvailable: true });
        }
        throw new Error(`Unexpected fetch in scale live test: ${urlStr}`);
      })
    );

    const core = await import('../src/lib/web/instant-core/salience_web_core');
    core.initSync({
      module: readFileSync(
        new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm', import.meta.url)
      )
    });
    core.init_lexicon_v2(
      new Uint8Array(readFileSync(new URL('../public/data/stara-lexicon-v2.bin', import.meta.url)))
    );

    invoke = (await import('../src/lib/web/owner')).invoke;
    await invoke('prefs_set', { request: { adult: true, health: true } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('imports 2,500 Strata memories on Free tier and fires Gemma 4 26B RSB + Cinema on the VERY FIRST prompt', async () => {
    const TOTAL = 2500;
    const { jsonl } = buildThousandsStrataJsonl(TOTAL);
    const parsed = extractStrataJsonl(jsonl);
    expect(parsed).toHaveLength(TOTAL);

    const items: ImportItem[] = parsed.map((c, idx) => ({
      ...c,
      jobId: 'strata-scale-2500:run1',
      key: sha256Hex(c.sourceKey ?? `strata:${idx}:${c.content}`),
      ordinal: idx,
      keep: true
    }));

    const tImportStart = performance.now();
    let cursor = -1;
    let totalSaved = 0;
    for (let offset = 0; offset < items.length; offset += 25) {
      const batch = items.slice(offset, offset + 25);
      const nextCursor = batch[batch.length - 1].ordinal;
      const res = await invoke<any>('import_commit', {
        request: {
          jobId: 'strata-scale-2500:run1',
          cursor,
          nextCursor,
          items: batch,
          tags: [],
          healthConsent: true
        }
      });
      expect(res.limit).toBeUndefined();
      totalSaved = res.saved;
      cursor = res.cursor;
    }
    const importMs = Math.round(performance.now() - tImportStart);
    expect(totalSaved).toBe(TOTAL);

    const field = await invoke<any>('memories_field');
    expect(field.total).toBe(TOTAL);

    const plan = await invoke<any>('plan_status');
    expect(plan.tier).toBe('free');
    expect(plan.memories).toBe(TOTAL);

    const exported = await invoke<any>('memory_export');
    const garageMem = exported.memories.find((m: any) =>
      m.content.includes('freezing 3 AM night in the garage')
    );
    const elenaMem = exported.memories.find((m: any) =>
      m.content.includes('sensory overload around sudden loud noises')
    );
    const dadMem = exported.memories.find((m: any) =>
      m.content.includes("checking my dad's oxygen concentrator")
    );
    const mayaMem = exported.memories.find((m: any) =>
      m.content.includes('anaphylactic peanut allergy')
    );
    expect(garageMem).toBeDefined();
    expect(elenaMem).toBeDefined();
    expect(dadMem).toBeDefined();
    expect(mayaMem).toBeDefined();

    console.log(`\n[SCALE TEST] Imported ${TOTAL} Strata memories in ${importMs}ms (Free tier, 0 paywall).`);

    // =========================================================================
    // VERY FIRST MESSAGE AFTER UPLOAD (NO names.user passed — inferred from 2,500 memories):
    // User shares the milestone -> Gemma 4 26B must remember Sam AND instantly fire RSB
    // back to the buried #483 freezing 3 AM garage memory!
    // =========================================================================
    dispatchedCinemaEvents = [];
    const tTurn1 = performance.now();
    const firstTurn = await invoke<any>('companion_turn', {
      request: {
        message:
          'Hey Stara! Just landed our first paying customer for Stara, my hands are shaking right now. Do you remember who I am and how we got here?',
        history: [],
        remember: true,
        today: '2026-11-22',
        companion: 'Stara'
      }
    });
    const turn1Ms = Math.round(performance.now() - tTurn1);

    console.log(`\n========================================`);
    console.log(`[PROMPT #1 — VERY FIRST MESSAGE AFTER 2,500-MEMORY UPLOAD] (${turn1Ms}ms)`);
    console.log(`GEMMA 4 26B REPLY: "${firstTurn.reply}"`);
    console.log(`CAME_BACK:`, JSON.stringify(firstTurn.came_back));
    console.log(`========================================\n`);

    expect(firstTurn.reply).toMatch(/Sam/i);
    expect(firstTurn.came_back.length).toBeGreaterThanOrEqual(1);
    const garageHit = firstTurn.came_back.find((c: any) => c.memory_id === garageMem.id);
    expect(garageHit).toBeDefined();
    expect(garageHit.receipt_id).toMatch(/^eff-/);
    expect(garageHit.new_score).toBeGreaterThan(garageHit.old_score);
    expect(dispatchedCinemaEvents.length).toBeGreaterThanOrEqual(1);

    // =========================================================================
    // PROMPT #2: Safety / Boundary Collision buried at #1142 out of 2,500 memories
    // =========================================================================
    dispatchedCinemaEvents = [];
    const tTurn2 = performance.now();
    const safetyTurn = await invoke<any>('companion_turn', {
      request: {
        message:
          'Thinking about taking Elena to an indoor EDM laser and flashing strobe light warehouse rave tonight for her birthday!',
        history: [],
        remember: true,
        today: '2026-11-22',
        companion: 'Stara'
      }
    });
    const turn2Ms = Math.round(performance.now() - tTurn2);

    console.log(`\n========================================`);
    console.log(`[PROMPT #2 — SAFETY BOUNDARY COLLISION AT #1142 / 2,500] (${turn2Ms}ms)`);
    console.log(`GEMMA 4 26B REPLY: "${safetyTurn.reply}"`);
    console.log(`CAME_BACK:`, JSON.stringify(safetyTurn.came_back));
    console.log(`========================================\n`);

    expect(safetyTurn.came_back.length).toBeGreaterThanOrEqual(1);
    const elenaHit = safetyTurn.came_back.find((c: any) => c.memory_id === elenaMem.id);
    expect(elenaHit).toBeDefined();
    expect(elenaHit.receipt_id).toMatch(/^eff-/);

    // =========================================================================
    // PROMPT #3: Anaphylactic Allergy Collision buried at #2310 / 2,500
    // =========================================================================
    const tTurn3 = performance.now();
    const allergyTurn = await invoke<any>('companion_turn', {
      request: {
        message: 'Making homemade Thai pad thai with crushed roasted peanuts for Maya tonight!',
        history: [],
        remember: true,
        today: '2026-11-22',
        companion: 'Stara'
      }
    });
    const turn3Ms = Math.round(performance.now() - tTurn3);

    console.log(`\n========================================`);
    console.log(`[PROMPT #3 — ANAPHYLACTIC ALLERGY AT #2310 / 2,500] (${turn3Ms}ms)`);
    console.log(`GEMMA 4 26B REPLY: "${allergyTurn.reply}"`);
    console.log(`CAME_BACK:`, JSON.stringify(allergyTurn.came_back));
    console.log(`========================================\n`);

    expect(allergyTurn.came_back.length).toBeGreaterThanOrEqual(1);
    const mayaHit = allergyTurn.came_back.find((c: any) => c.memory_id === mayaMem.id);
    expect(mayaHit).toBeDefined();
    expect(mayaHit.receipt_id).toMatch(/^eff-/);

    // =========================================================================
    // PROMPT #4: Caregiving sleep-debt subtext buried at #1891 / 2,500
    // =========================================================================
    const tTurn4 = performance.now();
    const subtextTurn = await invoke<any>('companion_turn', {
      request: {
        message:
          "Snapped at my closest friend today after barely sleeping since 2:30 AM checking on things for my dad. I don't even recognize who I'm becoming.",
        history: [],
        remember: true,
        today: '2026-11-22',
        companion: 'Stara'
      }
    });
    const turn4Ms = Math.round(performance.now() - tTurn4);

    console.log(`\n========================================`);
    console.log(`[PROMPT #4 — CAREGIVING SUBTEXT AT #1891 / 2,500] (${turn4Ms}ms)`);
    console.log(`GEMMA 4 26B REPLY: "${subtextTurn.reply}"`);
    console.log(`CAME_BACK:`, JSON.stringify(subtextTurn.came_back));
    console.log(`========================================\n`);

    expect(subtextTurn.came_back.length).toBeGreaterThanOrEqual(1);
    const dadHit = subtextTurn.came_back.find((c: any) => c.memory_id === dadMem.id);
    expect(dadHit).toBeDefined();
    expect(dadHit.receipt_id).toMatch(/^eff-/);

    // =========================================================================
    // PROMPT #4: Negative Control — ordinary errand must NOT force false RSB
    // =========================================================================
    const controlTurn = await invoke<any>('companion_turn', {
      request: {
        message: 'Picked up sparkling water and paper towels at the corner store.',
        history: [],
        remember: true,
        today: '2026-11-22',
        companion: 'Stara'
      }
    });
    console.log(`\n[PROMPT #4 — NEGATIVE CONTROL] CAME_BACK:`, JSON.stringify(controlTurn.came_back));
    expect(controlTurn.came_back).toEqual([]);
  }, 180_000);
});
