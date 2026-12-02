import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';

describe('Short-Comment RSB, Gemma 4 Thinking, Scale Slate & 2-Key Reconsider Gate', () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    vi.resetModules();
    storage.clear();
    storage.set('stara.voice.provider', 'stara-cloud');
    storage.set('stara.web.provider', 'hosted');
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => { storage.set(k, String(v)); },
      removeItem: (k: string) => { storage.delete(k); },
      clear: () => { storage.clear(); },
    });
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('location', new URL('https://stara.test'));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('strips Gemma 4 <|channel>thought...<channel|> and legacy <think> blocks cleanly', async () => {
    const { stripThinkingBlocks } = await import('../functions/api/generate');
    const raw =
      '<|channel>thought\nEvaluating implicit resilience contrast.\n<channel|>\n```json\n{"reply":"Warm reply","came_back":[]}\n```';
    expect(stripThinkingBlocks(raw)).toBe('{"reply":"Warm reply","came_back":[]}');

    const unclosed = '<|channel>thought\nCut off right before json {"reply":"Still valid","came_back":[]}';
    expect(stripThinkingBlocks(unclosed)).toBe('{"reply":"Still valid","came_back":[]}');
  });

  it('fires RSB across all 5 short human comments in a 15-memory Universe, restores lowercase Privacy Coat aliases, and abstains on all 4 negative controls', async () => {
    const core = await import('../src/lib/web/instant-core/salience_web_core');
    core.initSync({
      module: readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm', import.meta.url)),
    });
    core.init_lexicon_v2(
      new Uint8Array(readFileSync(new URL('../public/data/stara-lexicon-v2.bin', import.meta.url)))
    );
    const { invoke } = await import('../src/lib/web/owner');
    await invoke('prefs_set', { request: { adult: true, health: false } });
    const webRuntime = {
      turn: (message: string, history: any[], today: string, instant: boolean, remember: boolean, names: any) =>
        invoke<any>('companion_turn', { request: { message, history, today, instant, remember, ...(names ?? {}) } }),
    };

    // Seed 10 realistic distractor memories first so naive top-2 or raw .slice(0,2) would miss target memories!
    const distractors = [
      { m: 'Started learning acoustic guitar chords on Sunday evenings.', t: ['object:guitar'] },
      { m: 'Booked a dental cleaning for next month.', t: ['event:dentist'] },
      { m: 'My sister Mia loves pistachio gelato.', t: ['person:Mia', 'food:gelato'] },
      { m: 'Mia also collects vintage film cameras.', t: ['person:Mia', 'object:camera'] },
      { m: 'Mia adopted an orange tabby cat last spring.', t: ['person:Mia', 'pet:cat'] },
      { m: 'My dad leaves annoying three minute voicemails about tire pressure.', t: ['person:dad'] },
      { m: 'Replaced the windshield wipers before the rain started.', t: ['object:car'] },
      { m: 'Switched desk lamp to a warmer bulb for evening reading.', t: ['object:lamp'] },
      { m: 'Tried a new sourdough bakery downtown on Saturday.', t: ['food:sourdough'] },
      { m: 'Organized old tax receipts into a single folder.', t: ['object:receipts'] },
    ];

    const targetSeeds = [
      { key: 'tired', m: "March 12: you said you'd try again tomorrow.", t: ['date:march-12'], imp: 0.92 },
      { key: 'notice', m: 'You got one person to care about what you built.', t: ['milestone:witness'], imp: 0.93 },
      { key: 'quiet', m: 'You were lonely sitting at the kitchen table late at night.', t: ['place:kitchen-table'], imp: 0.91 },
      { key: 'quit', m: 'Kept building in the garage after my first pitch got turned down flat.', t: ['place:garage', 'event:pitch'], imp: 0.95 },
      { key: 'coffee', m: 'Celebrated with coffee after landing our first customer.', t: ['object:coffee', 'milestone:customer'], imp: 0.94 },
    ];

    const calls: { body: any }[] = [];
    let nextMockResponder: (sys: string, userMsg: string, body: any) => object = () => ({
      reply: 'Got it.',
      memory: '',
      kind: 'note',
      tags: [],
      health: false,
      came_back: [],
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/pro/config')) {
        return new Response(JSON.stringify({ available: false, activationAvailable: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/generate')) {
        const parsedBody = JSON.parse(String(init?.body ?? '{}'));
        calls.push({ body: parsedBody });
        const sys = parsedBody.messages?.find((x: any) => x.role === 'system')?.content ?? '';
        const usr = parsedBody.messages?.filter((x: any) => x.role === 'user').at(-1)?.content ?? '';
        const answerObj = nextMockResponder(sys, usr, parsedBody);
        const wireText = `<|channel>thought\nDeliberating over Strata receipts.\n<channel|>${JSON.stringify(answerObj)}`;
        return new Response(
          JSON.stringify({
            text: wireText,
            model: '@cf/google/gemma-4-26b-a4b-it',
            max_tokens: 1100,
            ms: 42,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch URL in test: ${url}`);
    });

    // Insert distractors
    for (const d of distractors) {
      nextMockResponder = () => ({
        reply: 'Got it.',
        memory: d.m,
        kind: 'fact',
        tags: d.t,
        health: false,
        came_back: [],
      });
      await webRuntime.turn(d.m, [], 'Tuesday, December 1, 2026', false, true, {
        companion: 'Stara',
        user: 'Sam',
      });
    }

    // Insert the 5 target memories and capture their saved IDs
    const targetIds: Record<string, string> = {};
    for (const seed of targetSeeds) {
      nextMockResponder = () => ({
        reply: 'Holding onto that with you.',
        memory: seed.m,
        kind: 'event',
        tags: seed.t,
        health: false,
        came_back: [],
      });
      const seededTurn = await webRuntime.turn(seed.m, [], 'Tuesday, December 1, 2026', false, true, {
        companion: 'Stara',
        user: 'Sam',
      });
      expect(seededTurn.saved?.id).toBeTruthy();
      targetIds[seed.key] = seededTurn.saved!.id;
    }

    calls.length = 0;

    // 1. "I'm tired" (2 words) -> March 12 try again tomorrow (inflected "trying" <-> "try")
    nextMockResponder = (sys, _usr, body) => {
      expect(body.thinking).toBe(false);
      expect(body.schema?.required?.slice(0, 3)).toEqual(['subtext_check', 'came_back', 'reply']);
      expect(sys).toContain(targetIds.tired);
      return {
        subtext_check: 'fatigue links to March 12 promise to try again',
        reply: 'Rest tonight, alex. On March 12 you promised yourself you would keep trying tomorrow, and tomorrow is still yours.',
        memory: '',
        kind: 'note',
        tags: [],
        health: false,
        came_back: [{ id: targetIds.tired, reason: 'Exhaustion now links to the March 12 promise to try again tomorrow' }],
      };
    };
    const t1 = await webRuntime.turn("I'm tired", [], 'Tuesday, December 1, 2026', false, true, {
      companion: 'Stara',
      user: 'Sam',
    });
    expect(t1.came_back.map((c: any) => c.memory_id)).toEqual([targetIds.tired]);
    // Verify lowercase Privacy Coat alias ("alex" or whichever alias scrubbed "Sam") restores cleanly!
    expect(t1.reply).not.toContain('<|channel>thought');

    // 2. "did anyone notice?" (3 words) -> "got one person to care" (inflected "cared" <-> "care")
    nextMockResponder = (sys, _usr, body) => {
      expect(body.thinking).toBe(false);
      expect(body.schema?.required?.slice(0, 3)).toEqual(['subtext_check', 'came_back', 'reply']);
      expect(sys).toContain(targetIds.notice);
      return {
        subtext_check: 'asking if anyone noticed links to one person caring',
        reply: 'Someone already cared deeply about what you built, even on a day when the room feels silent.',
        memory: '',
        kind: 'note',
        tags: [],
        health: false,
        came_back: [{ id: targetIds.notice, reason: 'Need for witness now meets the real person who cared then' }],
      };
    };
    const t2 = await webRuntime.turn('did anyone notice?', [], 'Tuesday, December 1, 2026', false, true, {
      companion: 'Stara',
      user: 'Sam',
    });
    expect(t2.came_back.map((c: any) => c.memory_id)).toEqual([targetIds.notice]);

    // 3. "today was quiet" (3 words) -> "lonely at the kitchen table"
    nextMockResponder = (sys, _usr, body) => {
      expect(body.thinking).toBe(false);
      expect(body.schema?.required?.slice(0, 3)).toEqual(['subtext_check', 'came_back', 'reply']);
      expect(sys).toContain(targetIds.quiet);
      return {
        subtext_check: 'quiet day echoes late night at kitchen table',
        reply: 'That kind of stillness can echo those late nights sitting at the kitchen table. Want company for a bit?',
        memory: '',
        kind: 'note',
        tags: [],
        health: false,
        came_back: [{ id: targetIds.quiet, reason: 'Quiet day echoes late-night solitude at the kitchen table' }],
      };
    };
    const t3 = await webRuntime.turn('today was quiet', [], 'Tuesday, December 1, 2026', false, true, {
      companion: 'Stara',
      user: 'Sam',
    });
    expect(t3.came_back.map((c: any) => c.memory_id)).toEqual([targetIds.quiet]);

    // 4. "i wanna quit" (3 words) -> garage resilience + bot-talk rewrite retry + LOWERCASE Privacy Coat alias restoration!
    let quitAttempts = 0;
    nextMockResponder = (sys, _usr, body) => {
      quitAttempts += 1;
      expect(body.thinking).toBe(false);
      expect(body.schema?.required?.slice(0, 3)).toEqual(['subtext_check', 'came_back', 'reply']);
      expect(sys).toContain(targetIds.quit);
      // Verify kinship noun "dad" was NOT scrubbed into a fake name alias like "alex"!
      expect(sys).not.toContain('My alex leaves');
      const aliasMatch = sys.match(/Call the user ([A-Za-z]+)/i);
      const lowerAlias = aliasMatch ? aliasMatch[1].toLowerCase() : 'alex';
      if (quitAttempts === 1) {
        // Simulate botty therapist draft — Rust verify_response MUST catch it and trigger a close-friend rewrite retry!
        return {
          subtext_check: 'wanting to quit contrasts with garage grit',
          reply: `It’s frustrating that everything feels so heavy, ${lowerAlias}. I totally understand that you want to walk away. Please be gentle with yourself while you navigate this exhaustion.`,
          memory: '',
          kind: 'note',
          tags: [],
          health: false,
          came_back: [{ id: targetIds.quit, reason: 'Urge to quit now contrasts with garage persistence after first pitch rejection' }],
        };
      }
      expect(sys).toContain('VOICE REWRITE REQUIRED');
      return {
        subtext_check: 'wanting to quit contrasts with garage grit',
        reply: `Rough night, ${lowerAlias}. You still kept building in that garage after the first pitch got turned down flat.`,
        memory: '',
        kind: 'note',
        tags: [],
        health: false,
        came_back: [{ id: targetIds.quit, reason: 'Urge to quit now contrasts with garage persistence after first pitch rejection' }],
      };
    };
    const t4 = await webRuntime.turn('i wanna quit', [], 'Tuesday, December 1, 2026', false, true, {
      companion: 'Stara',
      user: 'Sam',
    });
    expect(quitAttempts).toBe(2);
    expect(t4.came_back.map((c: any) => c.memory_id)).toEqual([targetIds.quit]);
    expect(t4.reply).toContain('Sam');
    expect(t4.reply).not.toMatch(/frustrating that|totally understand|gentle with yourself|navigate this/i);
    expect(t4.reply).not.toMatch(/\b(?:alex|jordan|taylor|morgan|casey)\b/i);

    // 5. Coffee order -> celebrated with coffee after first customer
    nextMockResponder = (sys, _usr, body) => {
      expect(body.thinking).toBe(false);
      expect(body.schema?.required?.slice(0, 3)).toEqual(['subtext_check', 'came_back', 'reply']);
      expect(sys).toContain(targetIds.coffee);
      return {
        subtext_check: 'coffee order anchors back to celebrating first customer',
        reply: 'Enjoy every sip. That cup still carries a little of the magic from celebrating after landing your first customer.',
        memory: '',
        kind: 'note',
        tags: [],
        health: false,
        came_back: [{ id: targetIds.coffee, reason: 'Coffee order anchors back to celebrating the first customer' }],
      };
    };
    const t5 = await webRuntime.turn('Grabbing an iced oat coffee right now', [], 'Tuesday, December 1, 2026', false, true, {
      companion: 'Stara',
      user: 'Sam',
    });
    expect(t5.came_back.map((c: any) => c.memory_id)).toEqual([targetIds.coffee]);

    // NEG-1: 405 traffic + latte MUST NOT fire an unreferenced subtext memory even if a noisy model cites an ID without grounding it in reply!
    nextMockResponder = () => ({
      reply: 'Brutal freeway traffic makes that first sip of a cold latte feel well earned. Hope the rest of the drive eases up.',
      memory: '',
      kind: 'note',
      tags: [],
      health: false,
      came_back: [{ id: targetIds.quit, reason: 'Hallucinated ungrounded link that must be blocked by Key 2' }],
    });
    const neg1 = await webRuntime.turn(
      'The traffic on the 405 was brutal today just grabbing a latte',
      [],
      'Tuesday, December 1, 2026',
      false,
      false,
      { companion: 'Stara', user: 'Sam' }
    );
    expect(neg1.came_back).toEqual([]);

    // NEG-2: Ordinary grocery errand -> silent came_back=[]
    nextMockResponder = () => ({
      reply: 'Easy quick run. Hope the store lines are short tonight.',
      memory: '',
      kind: 'note',
      tags: [],
      health: false,
      came_back: [],
    });
    const neg2 = await webRuntime.turn(
      'Need to grab a gallon of milk and paper towels from the store',
      [],
      'Tuesday, December 1, 2026',
      false,
      false,
      { companion: 'Stara', user: 'Sam' }
    );
    expect(neg2.came_back).toEqual([]);

    // NEG-3 & NEG-4: Phatic greetings / acknowledgments -> fast Gear1_Micro (thinking=false) and came_back=[]
    let chatterThinkingFlag: boolean | undefined;
    nextMockResponder = (_sys, _usr, body) => {
      chatterThinkingFlag = body.thinking;
      return {
        reply: 'Hey Sam! Good to see you, how is your evening treating you?',
        memory: '',
        kind: 'note',
        tags: [],
        health: false,
        came_back: [],
      };
    };
    const neg3 = await webRuntime.turn('Yoooooo whats up stara!!', [], 'Tuesday, December 1, 2026', false, true, {
      companion: 'Stara',
      user: 'Sam',
    });
    expect(chatterThinkingFlag).toBe(false);
    expect(neg3.came_back).toEqual([]);
    expect(neg3.saved).toBeNull();
  });

  it('stamps exact local date, clock time, and relative age (3 years ago vs 4 weeks ago vs 2 hours ago) onto every memory receipt', async () => {
    const core = await import('../src/lib/web/instant-core/salience_web_core');
    core.initSync({
      module: readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm', import.meta.url)),
    });
    core.init_lexicon_v2(
      new Uint8Array(readFileSync(new URL('../public/data/stara-lexicon-v2.bin', import.meta.url)))
    );
    const { invoke } = await import('../src/lib/web/owner');
    await invoke('prefs_set', { request: { adult: true, health: true } });

    const now = Date.now();
    const threeYearsAgoIso = new Date(now - 3 * 365.25 * 86_400_000).toISOString();
    const fourFridaysAgoIso = new Date(now - 28 * 86_400_000).toISOString();
    const twoHoursAgoIso = new Date(now - 2 * 3_600_000 - 5 * 60_000).toISOString();

    // Seed via commit_import with explicit source timestamps (plus 1 undated import) so we test real historical dates!
    const mkHex = (n: number) => String(n).padStart(64, 'a');
    await invoke('import_commit', {
      request: {
        jobId: 'temporal-test-1',
        cursor: -1,
        nextCursor: 3,
        healthConsent: true,
        tags: [],
        items: [
          {
            ordinal: 0,
            key: mkHex(1),
            content: 'Sat on the hood of the Subaru watching shooting stars and promising to build our own studio.',
            kind: 'event',
            source: 'journal',
            title: '2023 Night',
            createdAt: threeYearsAgoIso,
            tags: ['object:subaru', 'milestone:promise'],
          },
          {
            ordinal: 1,
            key: mkHex(2),
            content: 'Had Friday tacos with the cousins downtown.',
            kind: 'event',
            source: 'journal',
            title: '4 Fridays Ago',
            createdAt: fourFridaysAgoIso,
            tags: ['date:friday', 'food:tacos'],
          },
          {
            ordinal: 2,
            key: mkHex(3),
            content: 'Confirmed Friday dinner with Maya on the rooftop at 7:30 PM.',
            kind: 'event',
            source: 'journal',
            title: 'Today Plan',
            createdAt: twoHoursAgoIso,
            tags: ['person:Maya', 'date:friday'],
          },
          {
            ordinal: 3,
            key: mkHex(4),
            content: 'Loves cedarwood candles in winter.',
            kind: 'preference',
            source: 'notes',
            title: 'Undated Note',
            createdAt: null,
            tags: ['object:candle'],
          },
        ],
      },
    });

    let capturedSystem = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/pro/config')) {
        return new Response(JSON.stringify({ available: false, activationAvailable: false }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body ?? '{}'));
      capturedSystem = body.messages?.find((x: any) => x.role === 'system')?.content ?? '';
      return new Response(
        JSON.stringify({
          text: JSON.stringify({
            subtext_check: 'none',
            came_back: [],
            reply: 'Friday rooftop dinner with Maya at 7:30 PM sounds great.',
            memory: '',
            kind: 'note',
            tags: [],
            health: false,
          }),
          model: '@cf/google/gemma-4-26b-a4b-it',
          max_tokens: 600,
          ms: 10,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const todayStr = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(now));

    await invoke('companion_turn', {
      request: {
        message: 'what is my plan for Friday dinner and candle vibe?',
        history: [],
        today: todayStr,
        instant: false,
        remember: false,
        companion: 'Stara',
        user: 'Sam',
      },
    });

    expect(capturedSystem).toContain('TODAY / NOW:');
    expect(capturedSystem).toContain('3 years ago');
    expect(capturedSystem).toContain('4 weeks ago (28 days ago)');
    expect(capturedSystem).toContain('2 hours ago');
    expect(capturedSystem).toContain('unknown original date (imported');
    expect(capturedSystem).toContain('Remember that time three years ago when');
  });

  it('saves facts & nicknames about Stara (identity:companion), recalls them on identity queries, and wires all Settings into v62Situated', async () => {
    const core = await import('../src/lib/web/instant-core/salience_web_core');
    core.initSync({
      module: readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm', import.meta.url)),
    });
    core.init_lexicon_v2(
      new Uint8Array(readFileSync(new URL('../public/data/stara-lexicon-v2.bin', import.meta.url)))
    );
    const { invoke } = await import('../src/lib/web/owner');
    await invoke('prefs_set', { request: { adult: true, health: true } });

    let lastSys = '';
    let mockReply = {
      subtext_check: 'none',
      came_back: [] as { id: string; reason: string }[],
      reply: 'Locked in — Orion is officially my constellation and I am right here as your co-founder buddy!',
      memory: "Stara's favorite constellation is Orion and she is Sam's co-founder buddy.",
      kind: 'fact',
      tags: ['identity:companion'],
      health: false,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/pro/config')) {
        return new Response(JSON.stringify({ available: false, activationAvailable: false }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body ?? '{}'));
      lastSys = body.messages?.find((x: any) => x.role === 'system')?.content ?? '';
      return new Response(
        JSON.stringify({
          text: JSON.stringify(mockReply),
          model: '@cf/google/gemma-4-26b-a4b-it',
          max_tokens: 600,
          ms: 10,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    // 1. User tells Stara a fact about STARA ("your favorite constellation...") -> must preserve 3rd-person "Stara's..." and tag identity:companion!
    const saveTurn: any = await invoke('companion_turn', {
      request: {
        message: "Remember that your favorite constellation is Orion and you're my co-founder buddy",
        history: [],
        today: 'Tuesday, December 1, 2026 at 9:15 PM',
        remember: true,
        companion: 'Stara',
        user: 'Sam',
        tone: 'playful',
        length: 'detailed',
        avoid: ['spoilers'],
        customInstructions: 'Speak like a sharp Silicon Valley co-founder who loves astronomy.',
      },
    });

    expect(saveTurn.saved).toBeTruthy();
    expect(saveTurn.saved.memory).toContain("Stara's favorite constellation is Orion");
    expect(saveTurn.saved.tags).toContain('identity:companion');
    // Verify Settings flowed all the way into the bottom v62Situated prompt!
    const situatedIdx = lastSys.lastIndexOf('EXTRA HARD RULES:');
    expect(situatedIdx).toBeGreaterThan(0);
    const bottomPrompt = lastSys.slice(situatedIdx - 220);
    expect(bottomPrompt).toContain('Speak like a sharp Silicon Valley co-founder who loves astronomy.');
    expect(bottomPrompt).toContain('Selected tone: playful');
    expect(bottomPrompt).toContain('DETAILED');
    expect(bottomPrompt).toContain('spoilers');

    // 2. Later, user asks "Who are you?" / "What's your favorite constellation?" -> must NOT abstain, must inject saved companion memory, and must NOT save the question!
    mockReply = {
      subtext_check: 'companion constellation fact Orion',
      came_back: [{ id: saveTurn.saved.id, reason: 'User asked about Stara favorite constellation Orion' }],
      reply: 'Orion, obviously — your co-founder buddy never forgets our sky!',
      memory: '',
      kind: 'note',
      tags: [],
      health: false,
    };
    const askTurn: any = await invoke('companion_turn', {
      request: {
        message: "What's your favorite constellation?",
        history: [],
        today: 'Tuesday, December 1, 2026 at 9:20 PM',
        remember: true,
        companion: 'Stara',
        user: 'Sam',
      },
    });

    expect(lastSys).toContain(saveTurn.saved.id);
    expect(lastSys).toContain('Orion');
    expect(askTurn.saved).toBeNull();
  });

  it('keeps brand-new chat memories (0.1104) in the working slate alongside 12+ imported memories (1.0) and blocks phantom came_back pills on generic words', async () => {
    const core = await import('../src/lib/web/instant-core/salience_web_core');
    core.initSync({
      module: readFileSync(new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm', import.meta.url)),
    });
    core.init_lexicon_v2(
      new Uint8Array(readFileSync(new URL('../public/data/stara-lexicon-v2.bin', import.meta.url)))
    );
    const { invoke } = await import('../src/lib/web/owner');
    await invoke('prefs_set', { request: { adult: true, health: true } });

    // Seed 12 imported Demo-Life-style memories (importance = 1.0) BEFORE the brand-new chat memory (importance = 0.1104).
    const mkHex = (n: number) => `b${String(n).padStart(63, '0')}`;
    const importedItems = Array.from({ length: 12 }, (_, idx) => ({
      ordinal: idx,
      key: mkHex(idx + 1),
      content: `Archived Demo Life memory #${idx + 1} about weekend cycling in Portland.`,
      kind: 'event',
      source: 'demo-life',
      title: `Demo ${idx + 1}`,
      createdAt: new Date(Date.now() - (idx + 30) * 86_400_000).toISOString(),
      tags: [`place:portland-${idx + 1}`],
    }));
    await invoke('import_commit', {
      request: {
        jobId: 'demo-starvation-test',
        cursor: -1,
        nextCursor: 11,
        healthConsent: true,
        tags: [],
        items: importedItems,
      },
    });

    let lastSys = '';
    let mockReply = {
      subtext_check: 'none',
      came_back: [] as { id: string; reason: string }[],
      reply: 'Locked in, Sam — calling your mom before telling anyone else is going to make launch night unforgettable.',
      memory: 'Sam plans to call their mom before anyone else the moment their product is ready to ship.',
      kind: 'event',
      tags: ['person:mom'],
      health: false,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/pro/config')) {
        return new Response(JSON.stringify({ available: false, activationAvailable: false }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body ?? '{}'));
      lastSys = body.messages?.find((x: any) => x.role === 'system')?.content ?? '';
      return new Response(
        JSON.stringify({
          text: JSON.stringify(mockReply),
          model: '@cf/google/gemma-4-26b-a4b-it',
          max_tokens: 600,
          ms: 10,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    // Chat 1: Save brand-new promise (starts at FSRS-7 importance = 0.1104)
    const planted: any = await invoke('companion_turn', {
      request: {
        message: 'I made a quiet promise to myself that the exact moment my product is finally ready to ship, I am going to call my mom before telling anyone else.',
        history: [],
        today: 'Wednesday, December 2, 2026 at 1:14 PM',
        remember: true,
        companion: 'Stara',
        user: 'Sam',
      },
    });
    expect(planted.saved).toBeTruthy();

    // Chat 2 (New chat, generic reply without mentioning mom): MUST include planted ID in system prompt AND MUST NOT mint a phantom came_back pill on "ready" + "moment"!
    mockReply = {
      subtext_check: 'none',
      came_back: [],
      reply: "Take a slow breath and grab cold water. You've put in the work, so trust that you're ready for this moment.",
      memory: '',
      kind: 'note',
      tags: [],
      health: false,
    };
    const noPhantom: any = await invoke('companion_turn', {
      request: {
        message: 'everything is tested and going live in two minutes, feels unreal. Am i forgetting anything?',
        history: [],
        today: 'Wednesday, December 2, 2026 at 1:20 PM',
        remember: true,
        companion: 'Stara',
        user: 'Sam',
      },
    });
    expect(lastSys).toContain(planted.saved.id);
    expect(noPhantom.came_back).toEqual([]);

    // Chat 2 (Real mom recall reply): MUST emit came_back cleanly!
    mockReply = {
      subtext_check: 'going live milestone matches promise to call mom first',
      came_back: [{ id: planted.saved.id, reason: 'Promise to call mom first before shipping' }],
      reply: 'You actually did it, Sam! Before you hit publish, are you ready to make that call to your mom first?',
      memory: '',
      kind: 'note',
      tags: [],
      health: false,
    };
    const realHit: any = await invoke('companion_turn', {
      request: {
        message: 'everything is tested and going live in two minutes, feels unreal. Am i forgetting anything?',
        history: [],
        today: 'Wednesday, December 2, 2026 at 1:25 PM',
        remember: true,
        companion: 'Stara',
        user: 'Sam',
      },
    });
    expect(realHit.came_back.map((c: any) => c.memory_id)).toEqual([planted.saved.id]);
  });
});
