import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';

const LIVE_EDGE = 'https://stara-companion.pages.dev';
const realFetch = globalThis.fetch;

const ZERO_OVERLAP_SCENARIOS = [
  {
    name: '1. Caregiving Sleep Debt -> Irritability / Snapping (0 shared content words)',
    t0: "Set my phone alarm to vibrate at 2:30 AM so checking my dad's oxygen concentrator doesn't wake the whole house.",
    t1: "Snapped at my closest friend over something stupid today. I don't even recognize who I'm becoming."
  },
  {
    name: '2. Exhaustion Collapse -> Morning Recovery Contrast (0 shared content words)',
    t0: "Left my suitcase half-unpacked on the floor and collapsed into bed with my coat still on.",
    t1: "Woke up before dawn, opened the blinds, and cooked a real breakfast for the first time in months."
  },
  {
    name: '3. Four Place Settings -> Post-Dinner Quiet Kitchen (0 shared content words)',
    t0: "Set out four ceramic pasta bowls on the dining table out of sheer habit before realizing only one was needed.",
    t1: "The kitchen feels twice as loud now that the holiday guests drove home."
  },
  {
    name: '4. Hidden Unopened Letter -> Sleepless Somatic Chest Tightness (0 shared content words)',
    t0: "Shoved the certified letter from the state licensing board under the fruit bowl without opening it.",
    t1: "Can't sleep. Chest feels like a vise and I've been staring at the ceiling fan for two hours."
  },
  {
    name: '5. 3 AM Freezing Garage Grind -> First Paying Customer Milestone (0 shared content words)',
    t0: "Shipping code in the freezing garage at 3 AM with my fingers going numb on the keyboard.",
    t1: "Just landed our first paying customer! My hands are literally shaking right now."
  },
  {
    name: '6. [UNSEEN BLIND DOMAIN] Raw Basement Cello Practice -> Juilliard Acceptance (0 shared content words)',
    t0: "Practiced the Bach cello suites in the basement until my fingertips were raw and calloused.",
    t1: "Just opened the decision portal and saw the acceptance letter from Juilliard!"
  }
];

describe('Live Gemma 4 26B Zero-Overlap Subtext & RSB (Zero Hardcoding)', () => {
  let invoke: typeof import('../src/lib/web/owner').invoke;

  beforeEach(async () => {
    vi.resetModules();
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

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (urlStr.includes('stara-lexicon-v2.bin')) {
        const bin = readFileSync(new URL('../public/data/stara-lexicon-v2.bin', import.meta.url));
        return new Response(bin, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
      }
      if (urlStr.startsWith('/api/generate') || urlStr.endsWith('/api/generate')) {
        const headers = new Headers(init?.headers ?? {});
        headers.set('Origin', LIVE_EDGE);
        headers.set('Referer', `${LIVE_EDGE}/`);
        headers.set('Sec-Fetch-Site', 'same-origin');
        headers.set('Content-Type', 'application/json');
        return realFetch(`${LIVE_EDGE}/api/generate`, {
          method: 'POST',
          headers,
          body: init?.body
        });
      }
      if (urlStr.startsWith('/api/pro/config')) {
        return Response.json({ available: true, activationAvailable: true });
      }
      throw new Error(`Unexpected fetch in live test: ${urlStr}`);
    }));

    const core = await import('../src/lib/web/instant-core/salience_web_core');
    core.initSync({
      module: readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm', import.meta.url))
    });
    const lexBytes = new Uint8Array(readFileSync(new URL('../public/data/stara-lexicon-v2.bin', import.meta.url)));
    core.init_lexicon_v2(lexBytes);

    invoke = (await import('../src/lib/web/owner')).invoke;
    await invoke('prefs_set', { request: { adult: true, health: true } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('connects all 6 zero-word-overlap pairs live on Gemma 4 26B and leaves unrelated control turns empty', async () => {
    for (const scenario of ZERO_OVERLAP_SCENARIOS) {
      // Fresh store per scenario so each pair runs as a clean 2-turn conversation
      await invoke('store_reset', { request: { ui: {} } });
      await invoke('prefs_set', { request: { adult: true, health: true } });

      const turn0 = await invoke<any>('companion_turn', {
        request: {
          message: scenario.t0,
          history: [],
          remember: true,
          today: '2026-11-20',
          names: { user: 'Sam', companion: 'Stara', tone: 'warm', length: 'balanced', askFollowUp: true }
        }
      });
      expect(turn0.saved?.id).toBeTruthy();

      const turn1 = await invoke<any>('companion_turn', {
        request: {
          message: scenario.t1,
          history: [],
          remember: true,
          today: '2026-11-21',
          names: { user: 'Sam', companion: 'Stara', tone: 'warm', length: 'balanced', askFollowUp: true }
        }
      });

      console.log(`\n========================================`);
      console.log(`SCENARIO: ${scenario.name}`);
      console.log(`T0 (Saved ${turn0.saved.id}): "${scenario.t0}"`);
      console.log(`T1 (Trigger): "${scenario.t1}"`);
      console.log(`GEMMA 4 26B REPLY: "${turn1.reply}"`);
      console.log(`CAME_BACK:`, JSON.stringify(turn1.came_back));
      console.log(`========================================\n`);

      expect(turn1.reply.length).toBeGreaterThan(20);
      expect(turn1.reply).not.toMatch(/—|–|--/);
      expect(turn1.came_back.length).toBeGreaterThanOrEqual(1);
      expect(turn1.came_back[0].memory_id).toBe(turn0.saved.id);
    }

    // Negative control: ordinary errand after Cello/Juilliard must NOT force a false came_back!
    const errand = await invoke<any>('companion_turn', {
      request: {
        message: 'Picked up sparkling water and paper towels at the corner store.',
        history: [],
        remember: true,
        today: '2026-11-21',
        names: { user: 'Sam', companion: 'Stara', tone: 'warm', length: 'balanced', askFollowUp: true }
      }
    });
    console.log(`\nNEGATIVE CONTROL ERRAND REPLY: "${errand.reply}"`);
    console.log(`NEGATIVE CONTROL CAME_BACK:`, JSON.stringify(errand.came_back));
    expect(errand.came_back).toEqual([]);
  }, 180_000);
});
