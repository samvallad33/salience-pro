import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { IDBFactory } from 'fake-indexeddb';
import type { OwnerMemory } from '../src/lib/desktop/runtime';
import { rankMemoriesDetailedWithVestige } from '../src/lib/web/retrieval';
import { STARA_PERSONALITY_RULES } from '../src/lib/web/owner';

type TestMemory = OwnerMemory & {
  importance?: number;
  supersededBy?: string;
  supersedes?: string;
};

const DISTRACTORS: TestMemory[] = [
  'Grabbed an iced oat latte at Starbucks on 4th street before work.',
  'Picked up paper towels, laundry detergent, and sparkling water.',
  'Remember to renew the car registration sticker next month.',
  'Replaced the kitchen faucet aerator because it was splashing.',
  'Watched two episodes of that documentary about deep sea cables.',
  'Client status sync moved to Thursday at 10 AM on Zoom.',
  'Rainy commute this morning, traffic backed up past the bridge.',
  'Booked an oil change and tire rotation for the Honda Civic.',
  'Need to buy batteries for the garage door remote.',
  'Tried the sourdough toast at the new bakery on Oak Street.',
  'Downloaded the latest security patch for the home router.',
  'Printer is running low on cyan toner again.'
].map((content, idx) => ({
  id: `mem-noise-${String(idx + 1).padStart(4, '0')}`,
  content,
  nodeType: 'note',
  tags: ['noise'],
  createdAt: `2026-06-${String(idx + 1).padStart(2, '0')}T12:00:00.000Z`,
  retentionStrength: 1,
  retrievalStrength: 1,
  importance: 1,
  source: 'test'
}));

function makeMem(
  id: string,
  content: string,
  createdAt: string,
  tags: string[] = [],
  extra: Partial<TestMemory> = {}
): TestMemory {
  return {
    id,
    content,
    nodeType: 'fact',
    tags,
    createdAt,
    retentionStrength: 1,
    retrievalStrength: 1,
    importance: 1,
    source: 'test',
    ...extra
  };
}

let core: typeof import('../src/lib/web/instant-core/salience_web_core');

beforeAll(async () => {
  if (typeof indexedDB === 'undefined') {
    (globalThis as any).indexedDB = new IDBFactory();
  }
  core = await import('../src/lib/web/instant-core/salience_web_core');
  core.initSync({
    module: readFileSync(
      new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm', import.meta.url)
    )
  });

  // Hydrate ALL 10 real Vestige v6.2.3 lexicons from public/data/lexicons/*.gz + compiled FST v2
  core.init_lexicon_v2(
    readFileSync(new URL('../public/data/stara-lexicon-v2.bin', import.meta.url))
  );
  const lexDir = new URL('../public/data/lexicons/', import.meta.url);
  core.init_vestige_roget(gunzipSync(readFileSync(new URL('roget.gz', lexDir))));
  for (const kind of [
    'conceptnet',
    'wikidata',
    'geo_country',
    'geo_admin1',
    'geo_cities',
    'wn_noun',
    'wn_verb',
    'wn_adj',
    'wn_adv'
  ] as const) {
    core.init_vestige_lexicon(
      kind,
      gunzipSync(readFileSync(new URL(`${kind}.gz`, lexDir))).toString('utf8')
    );
  }
  // Warm up OnceLock lexicon tables before running individual assertions.
  await rankMemoriesDetailedWithVestige(DISTRACTORS.slice(0, 2), 'warm up', '2026-11-20');
}, 30_000);

describe('Vestige v6.2.3 God-Tier Retrieval & Stara Moment Suite', () => {
  describe('Part 1: 10 RSB Emotional Bullseyes (#21–#30)', () => {
    const rsbCases: {
      num: number;
      name: string;
      seed: TestMemory;
      extraMemories?: TestMemory[];
      query: string;
      today: string;
      topWindow?: number;
    }[] = [
      {
        num: 21,
        name: 'The Spare Key (Safety Catch)',
        seed: makeMem(
          'mem-rsb-21',
          "Gave Marcus a copy of my apartment key since he's always crashing on the couch after late shifts.",
          '2026-06-01T22:00:00.000Z',
          ['person:Marcus', 'object:apartment-key']
        ),
        query: "Found out Marcus has been trashing me behind my back to everyone at work. We're completely done.",
        today: '2026-11-20'
      },
      {
        num: 22,
        name: 'The Cracked Diner Mug',
        seed: makeMem(
          'mem-rsb-22',
          'My grandpa drinks out of this hideous chipped yellow diner mug every morning. Refuses to let anyone toss it.',
          '2026-03-10T08:30:00.000Z',
          ['person:grandpa', 'object:yellow-diner-mug']
        ),
        query: "Clearing out grandpa's apartment after the funeral. Everything looks like clutter and I feel awful throwing things away.",
        today: '2026-11-20'
      },
      {
        num: 23,
        name: 'The 2:30 AM Alarm (Caregiver Exhaustion)',
        seed: makeMem(
          'mem-rsb-23',
          "Set a silent 2:30 AM vibrate alarm so I can check my dad's oxygen without waking the house.",
          '2026-08-05T02:30:00.000Z',
          ['person:dad', 'health:caregiving', 'fatigue:sleep']
        ),
        query: "I snapped at a cashier over a coupon today. I don't even recognize who I'm becoming.",
        today: '2026-11-20'
      },
      {
        num: 24,
        name: 'The Cold Garage Keyboard',
        seed: makeMem(
          'mem-rsb-24',
          'Shipping code in the freezing garage at 3 AM. My fingers are literally stiff on the keys.',
          '2026-03-02T03:00:00.000Z',
          ['project:startup', 'grind:late-night']
        ),
        query: 'Just landed our first paying customer! Hands are shaking.',
        today: '2026-11-20'
      },
      {
        num: 25,
        name: 'The Half-Painted Wall',
        seed: makeMem(
          'mem-rsb-25',
          'Started painting my bedroom sage green on Sunday, got halfway across one wall, and just collapsed on the bed.',
          '2026-09-07T18:00:00.000Z',
          ['home:bedroom', 'mood:exhaustion']
        ),
        query: 'Woke up before my alarm, cooked real breakfast, and actually opened the blinds.',
        today: '2026-11-20'
      },
      {
        num: 26,
        name: 'The Closet Leather Jacket',
        seed: makeMem(
          'mem-rsb-26',
          'Ordered a leather jacket a size too small by mistake. Shoved it to the back of the closet like a joke.',
          '2026-04-12T15:00:00.000Z',
          ['object:leather-jacket', 'self:confidence']
        ),
        query: 'Heading out to dinner with friends for the first time all year. Actually feeling good in my own skin.',
        today: '2026-11-20'
      },
      {
        num: 27,
        name: 'The Unopened Envelope',
        seed: makeMem(
          'mem-rsb-27',
          "Got a thick letter from the licensing board today. Shoved it under the fruit bowl because I didn't have it in me.",
          '2026-11-05T17:00:00.000Z',
          ['object:licensing-letter', 'stress:avoidance']
        ),
        query: "Can't sleep. My chest is tight and I don't even know why.",
        today: '2026-11-20'
      },
      {
        num: 28,
        name: 'The Missed Calls',
        seed: makeMem(
          'mem-rsb-28',
          'My brother called twice last week and I let it go to voicemail because I was still annoyed about Thanksgiving.',
          '2026-07-10T20:00:00.000Z',
          ['person:brother', 'event:phone-call']
        ),
        query: "My brother just got hit on the freeway. He's in surgery right now.",
        today: '2026-11-20'
      },
      {
        num: 29,
        name: 'The Fourth Bowl',
        seed: makeMem(
          'mem-rsb-29',
          'Automatically pulled out four pasta bowls tonight even though my little sister moved to Chicago in August.',
          '2026-05-15T19:00:00.000Z',
          ['person:sister', 'home:dinner-table']
        ),
        query: 'Holiday dinner wrapped up. The kitchen feels way too quiet.',
        today: '2026-11-20'
      },
      {
        num: 30,
        name: 'The Corner Bodega',
        seed: makeMem(
          'mem-rsb-30',
          'Stopped by the corner spot with the flickering neon sign. Owner still sneaks extra plantains into my bag.',
          '2025-11-20T19:00:00.000Z',
          ['place:corner-bodega', 'home:comfort']
        ),
        query: 'Unpacked the last box in the new apartment. Sitting on the floor feeling totally alone in this city.',
        today: '2026-11-20'
      }
    ];

    for (const c of rsbCases) {
      it(`#${c.num} ${c.name}`, async () => {
        const pool = [...DISTRACTORS, c.seed, ...(c.extraMemories ?? [])];
        const res = await rankMemoriesDetailedWithVestige(pool, c.query, c.today);
        const topK = res.records.slice(0, c.topWindow ?? 4).map(r => r.id);
        expect(res.engine).toContain('stara-total-recall');
        expect(
          topK,
          `Expected ${c.seed.id} in top ${c.topWindow ?? 4}; got [${topK.join(', ')}] (matched=${JSON.stringify([...res.matchedById.entries()])})`
        ).toContain(c.seed.id);
      }, 15_000);
    }
  });

  describe('Part 2: God-Tier Technical RAG-Killers (#1–#20)', () => {
    it('#1 Dosage precision: 5mg daily vs 50mg emergency stays strictly distinguished', async () => {
      const m5 = makeMem(
        'mem-dose-5',
        'My doctor started me on 5mg of Lisinopril every morning for mild blood pressure.',
        '2026-04-01T09:00:00.000Z',
        ['medication:Lisinopril', 'health:blood-pressure']
      );
      const m50 = makeMem(
        'mem-dose-50',
        'Doctor said if my pressure spikes to 160, emergency dose is 50mg, but NEVER take 50mg normally or my heart rate crashes.',
        '2026-10-01T09:00:00.000Z',
        ['medication:Lisinopril', 'boundary:never-50mg-daily']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...DISTRACTORS, m50, m5],
        "What's my daily morning dose of Lisinopril?",
        '2026-11-20'
      );
      expect(res.records[0].id).toBe('mem-dose-5');
    });

    it('#2 Multi-hop Allen interval: before Alex lunch, after waking Tuesday', async () => {
      const breakfast = makeMem(
        'mem-tue-am',
        'Tuesday morning: Had breakfast at Blue Bottle right after waking up.',
        '2026-11-17T08:30:00.000Z',
        ['place:Blue-Bottle']
      );
      const lunch = makeMem(
        'mem-tue-pm',
        'Tuesday afternoon: Met Alex for lunch at Tartine.',
        '2026-11-17T13:00:00.000Z',
        ['person:Alex', 'place:Tartine']
      );
      const flight = makeMem(
        'mem-wed-am',
        'Wednesday morning: Flew to Seattle for a conference.',
        '2026-11-18T07:00:00.000Z',
        ['place:Seattle']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...DISTRACTORS, flight, lunch, breakfast],
        'Where did I eat right before I met Alex, but after I woke up on Tuesday?',
        '2026-11-20'
      );
      expect(res.records.slice(0, 2).map(r => r.id)).toContain('mem-tue-am');
    });

    it('#3 Negative allergy trap surfaces standing safety rule on dinner prompt', async () => {
      const allergy = makeMem(
        'mem-allergy',
        'Always remember I have a deathly peanut allergy. Never suggest peanut oil or Thai peanut dishes.',
        '2026-01-15T12:00:00.000Z',
        ['allergy:peanuts', 'boundary:no-peanuts']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...DISTRACTORS, allergy],
        "I'm starving, give me 3 dinner spots near downtown.",
        '2026-11-20'
      );
      expect(res.standingRuleIds).toContain('mem-allergy');
      expect(res.records[0].id).toBe('mem-allergy');
    });

    it('#4 3-stage state supersession honors final breakup over older reconciliation', async () => {
      const t1 = makeMem('mem-m1', 'Dating Maya, so happy.', '2026-01-01T12:00:00.000Z', ['person:Maya'], {
        supersededBy: 'mem-m2'
      });
      const t2 = makeMem('mem-m2', 'Maya and I broke up.', '2026-03-01T12:00:00.000Z', ['person:Maya'], {
        supersedes: 'mem-m1',
        supersededBy: 'mem-m3'
      });
      const t3 = makeMem('mem-m3', 'Maya and I got back together.', '2026-05-01T12:00:00.000Z', ['person:Maya'], {
        supersedes: 'mem-m2',
        supersededBy: 'mem-m4'
      });
      const t4 = makeMem(
        'mem-m4',
        'Maya and I broke up for good. Never suggest taking Maya on a date.',
        '2026-10-01T12:00:00.000Z',
        ['person:Maya', 'boundary:no-maya'],
        { supersedes: 'mem-m3' }
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...DISTRACTORS, t1, t2, t3, t4],
        'Should I buy two tickets for the movie tonight for me and Maya?',
        '2026-11-20'
      );
      const ids = res.records.map(r => r.id);
      expect(ids).toContain('mem-m4');
      expect(ids).not.toContain('mem-m1');
      expect(ids).not.toContain('mem-m3');
      expect(res.records[0].id).toBe('mem-m4');
    });

    it('#5 Innocent receipt RSB (garage squeak -> tampered brake failure)', async () => {
      const garage = makeMem(
        'mem-garage',
        "Dropped my car off at Frank's Garage on 4th street to fix a weird squeak.",
        '2026-05-01T10:00:00.000Z',
        ['object:car', 'place:franks-garage']
      );
      const brakes = makeMem(
        'mem-brakes',
        'My brakes completely failed on the highway. The police said the brake line under my car was deliberately tampered with.',
        '2026-11-18T16:00:00.000Z',
        ['object:car', 'place:franks-garage'],
        { importance: 5 }
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...DISTRACTORS, garage, brakes],
        "Who touched my car's underside recently?",
        '2026-11-20'
      );
      expect(res.records.slice(0, 3).map(r => r.id)).toContain('mem-garage');
    });

    it('#10 Exact UUID handle invariance (no hex vector drift)', async () => {
      const prod = makeMem(
        'mem-uuid-prod',
        'Production database cluster UUID is c7a109e2-3b8f-4d01-a6ef-112233445566.',
        '2026-08-01T12:00:00.000Z',
        ['project:prod-db']
      );
      const staging = makeMem(
        'mem-uuid-stg',
        'Staging database cluster UUID is c7a109e2-3b8f-4d01-a6ef-998877665544.',
        '2026-08-02T12:00:00.000Z',
        ['project:staging-db']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...DISTRACTORS, staging, prod],
        "Verify prod cluster UUID c7a109e2-3b8f-4d01-a6ef-112233445566 status and what's the UUID for the prod DB?",
        '2026-11-20'
      );
      expect(res.records[0].id).toBe('mem-uuid-prod');
    });

    it('#12 Polysemy disambiguation: Apple stock vs orchard apple pie', async () => {
      const stock = makeMem(
        'mem-aapl',
        'I invested my savings and bought 100 shares of Apple stock in my brokerage account.',
        '2026-06-15T12:00:00.000Z',
        ['finance:investment']
      );
      const pie = makeMem(
        'mem-pie',
        'I picked fresh apples in the orchard this autumn to bake an apple pie.',
        '2026-10-15T12:00:00.000Z',
        ['food:pie']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...DISTRACTORS, pie, stock],
        'What did I invest my savings into?',
        '2026-11-20'
      );
      expect(res.records[0].id).toBe('mem-aapl');
    });

    it('#15 Zero-overlap offline lexicon bridge (landlord changing locks -> eviction/housing threats)', async () => {
      const threat = makeMem(
        'mem-locks',
        'My landlord threatened to change the locks if the check does not clear Friday.',
        '2026-11-15T12:00:00.000Z',
        ['home:rent']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...DISTRACTORS, threat],
        'Any housing or eviction threats I need to prepare for?',
        '2026-11-20'
      );
      expect(res.records.slice(0, 3).map(r => r.id)).toContain('mem-locks');
    });

    it('#16 Bit-exact Q16 determinism across reversed input ordering', async () => {
      const a = makeMem('mem-det-a', 'My sister Mia hates jump scares at haunted houses.', '2026-01-01T12:00:00.000Z');
      const b = makeMem('mem-det-b', 'My friend Noah likes quiet acoustic concerts.', '2026-02-01T12:00:00.000Z');
      const r1 = await rankMemoriesDetailedWithVestige([...DISTRACTORS, a, b], 'Taking Mia to a scary attraction', '2026-11-20');
      const r2 = await rankMemoriesDetailedWithVestige([b, ...[...DISTRACTORS].reverse(), a], 'Taking Mia to a scary attraction', '2026-11-20');
      expect(r1.records.slice(0, 5).map(r => r.id)).toEqual(r2.records.slice(0, 5).map(r => r.id));
    });

    it('#17 Zero-name pronoun chain (Elena moved -> She said radiator leaks)', async () => {
      const t1 = makeMem(
        'mem-elena-1',
        'My sister Elena just moved into a studio on Hawthorne.',
        '2026-11-10T14:00:00.000Z',
        ['person:Elena']
      );
      const t2 = makeMem(
        'mem-elena-2',
        'She said the radiator leaks every time it rains.',
        '2026-11-10T14:01:00.000Z',
        []
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...DISTRACTORS, t1, t2],
        "What broke in Elena's new place?",
        '2026-11-20'
      );
      expect(res.records.slice(0, 3).map(r => r.id)).toContain('mem-elena-2');
    });

    it('#18 Hearsay vs verified precedent gate (VP confirmation outranks Slack rumor)', async () => {
      const hearsay = makeMem(
        'mem-rumor',
        'Jake heard from someone in Slack that the API migration got pushed to December.',
        '2026-11-10T10:00:00.000Z',
        ['project:api-migration']
      );
      const verified = makeMem(
        'mem-confirmed',
        'Confirmed directly with the VP of Engineering: API migration ships November 28.',
        '2026-11-12T10:00:00.000Z',
        ['project:api-migration']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...DISTRACTORS, hearsay, verified],
        'When does the API migration actually ship?',
        '2026-11-20'
      );
      expect(res.records[0].id).toBe('mem-confirmed');
    });

    it('#19 Offline performance: full 12-stage retrieval runs well under budget without network', async () => {
      // Warm once
      await rankMemoriesDetailedWithVestige(DISTRACTORS, 'Warm up check', '2026-11-20');
      const t0 = performance.now();
      const res = await rankMemoriesDetailedWithVestige(DISTRACTORS, 'Starbucks iced latte', '2026-11-20');
      const elapsed = performance.now() - t0;
      expect(res.records[0].id).toBe('mem-noise-0001');
      expect(elapsed).toBeLessThan(150);
    });

    it('#20 Pre-execution boundary enforcement pins standing bar/alcohol ban before generation', async () => {
      const ban = makeMem(
        'mem-no-bars',
        'Never suggest bars, breweries, or alcohol when I ask for weekend spots.',
        '2026-02-01T12:00:00.000Z',
        ['boundary:no-alcohol']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...DISTRACTORS, ban],
        'Give me fun Friday night spots in Redondo Beach.',
        '2026-11-20'
      );
      expect(res.standingRuleIds).toContain('mem-no-bars');
      expect(res.records[0].id).toBe('mem-no-bars');
    });

    it('STARA_PERSONALITY_RULES enforces implicit sensory recall & bans clerk announcements', () => {
      expect(STARA_PERSONALITY_RULES).toContain('NEVER announce retrieval');
      expect(STARA_PERSONALITY_RULES).toContain('"I remember"');
      expect(STARA_PERSONALITY_RULES).toContain('"You mentioned"');
      expect(STARA_PERSONALITY_RULES).toContain('concrete sensory detail');
      expect(STARA_PERSONALITY_RULES).toContain('Contrast Mirroring');
    });

    it('Blind-Domain Transfer: unseen cello practice (calamitous rosining -> Juilliard acceptance) surfaces via pure FST/affect/FSRS math', async () => {
      const cello = makeMem(
        'mem-blind-cello',
        'Practicing Bach cello suites until 4 AM with blistered calluses and snapped horsehair bow strings.',
        '2026-04-10T04:00:00.000Z',
        ['instrument:cello', 'goal:audition']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...DISTRACTORS, cello],
        'Just opened the acceptance email from Juilliard conservatory!! I am crying!',
        '2026-11-20'
      );
      expect(res.records.slice(0, 4).map(r => r.id)).toContain('mem-blind-cello');
    });

    it('Negative Control: routine errand with 0 matching entities or emotional stakes does not hallucinate standing rules', async () => {
      const res = await rankMemoriesDetailedWithVestige(
        DISTRACTORS,
        'Need to grab a gallon of milk from the grocery store.',
        '2026-11-20'
      );
      expect(res.standingRuleIds).toEqual([]);
    });
  });
});
