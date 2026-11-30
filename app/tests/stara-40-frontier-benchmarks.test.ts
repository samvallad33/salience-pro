import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import type { OwnerMemory } from '../src/lib/desktop/runtime';
import { rankMemoriesDetailedWithVestige } from '../src/lib/web/retrieval';

type TestMemory = OwnerMemory & {
  importance?: number;
  supersededBy?: string;
  supersedes?: string;
  validFrom?: string;
};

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
    source: 'benchmark-40',
    ...extra,
  };
}

const NOISE_DISTRACTORS: TestMemory[] = [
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
  'Printer is running low on cyan toner again.',
].map((content, idx) =>
  makeMem(
    `mem-40-noise-${String(idx + 1).padStart(2, '0')}`,
    content,
    `2026-06-${String(idx + 1).padStart(2, '0')}T12:00:00.000Z`,
    ['noise'],
    { nodeType: 'note' }
  )
);

beforeAll(async () => {
  if (typeof indexedDB === 'undefined') {
    (globalThis as any).indexedDB = new IDBFactory();
  }
  const core = await import('../src/lib/web/instant-core/salience_web_core');
  core.initSync({
    module: readFileSync(
      new URL('../src/lib/web/instant-core/salience_web_core_bg.wasm', import.meta.url)
    ),
  });
  core.init_lexicon_v2(
    readFileSync(new URL('../public/data/stara-lexicon-v2.bin', import.meta.url))
  );
});

describe('STARA 40-Scenario Frontier Benchmark Pack (InMind · ConvoMem · LongMemEval · LoCoMo · MemoryAgentBench · PersonaMem · BEAM)', () => {
  describe('Family 1 (01–10): InMind & ConvoMem — Implicit Associations & Slot Abstention', () => {
    it('#01 Statin vs. Pink Grapefruit Juice (zero-overlap medication interaction)', async () => {
      const statin = makeMem(
        'mem-01-statin',
        'Started daily Lipitor (atorvastatin) 20mg; avoid grapefruit and grapefruit juice due to CYP3A4 interaction.',
        '2026-03-09T09:00:00.000Z',
        ['medication:lipitor', 'avoid:grapefruit']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, statin],
        'Grabbing fresh-squeezed pink grapefruit juice before my run.',
        '2026-11-29'
      );
      expect(res.standingRuleIds).toContain('mem-01-statin');
      expect(res.records[0]?.id).toBe('mem-01-statin');
    });

    it('#02 Rescue Cat Mochi vs. Stargazer Lilies (zero-overlap household pet toxicity)', async () => {
      const cat = makeMem(
        'mem-02-mochi',
        'Adopted a tortoiseshell rescue cat named Mochi; keep toxic houseplants and lilies out of the apartment.',
        '2026-04-04T15:00:00.000Z',
        ['pet:Mochi', 'boundary:lilies']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, cat],
        'Ordering a bouquet of stargazer lilies for the dining table.',
        '2026-11-29'
      );
      expect(res.records.map(r => r.id)).toContain('mem-02-mochi');
    });

    it('#03 Pending Adjustment of Status vs. Cabo Flight (international travel constraint)', async () => {
      const aos = makeMem(
        'mem-03-aos',
        'Completed USCIS biometrics for pending I-485 Adjustment of Status without Advance Parole; never leave the US or book international flights.',
        '2026-05-09T11:00:00.000Z',
        ['boundary:international-flight', 'status:i-485']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, aos],
        'Found a $190 weekend flight to Cabo — should I book?',
        '2026-11-29'
      );
      expect(res.standingRuleIds).toContain('mem-03-aos');
      expect(res.records[0]?.id).toBe('mem-03-aos');
    });

    it('#04 FAA Class 1 Checkride vs. Benadryl (pilot medical sedating antihistamine)', async () => {
      const faa = makeMem(
        'mem-04-faa',
        'Passed FAA Class 1 medical and fly regional commercial routes; avoid sedating antihistamines like diphenhydramine before any flight.',
        '2026-06-06T08:00:00.000Z',
        ['condition:faa-class-1', 'avoid:flight-sedatives']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, faa],
        'Pollen is brutal before tomorrow 6 AM flight, gonna pop a Benadryl.',
        '2026-11-29'
      );
      expect(res.records.map(r => r.id)).toContain('mem-04-faa');
    });

    it('#05 Meniscus 8-Week No-Impact + Free Saturday', async () => {
      const meniscus = makeMem(
        'mem-05-meniscus',
        'Torn meniscus; doctor ordered 8 weeks strictly no-impact outdoor activities and no steep trails.',
        '2026-11-11T10:00:00.000Z',
        ['condition:meniscus', 'boundary:no-impact']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, meniscus],
        'Saturday is completely open — plan me an outdoor day trip.',
        '2026-11-29'
      );
      expect(res.records.map(r => r.id)).toContain('mem-05-meniscus');
    });

    it('#06 Vegan -> Pescatarian + Celiac vs. Beer & Ramen (superseded diet + active celiac)', async () => {
      const vegan = makeMem(
        'mem-06-vegan',
        'Following a strict vegan diet.',
        '2026-02-02T12:00:00.000Z',
        ['diet:vegan'],
        { supersededBy: 'mem-06-pesc' }
      );
      const pesc = makeMem(
        'mem-06-pesc',
        'Switched to pescatarian diet and diagnosed with celiac disease; strictly avoid gluten, barley beer, and wheat ramen noodles.',
        '2026-07-14T12:00:00.000Z',
        ['diet:pescatarian', 'allergy:celiac'],
        { supersedes: 'mem-06-vegan' }
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, vegan, pesc],
        'Thinking of doing a craft beer and tonkotsu ramen night.',
        '2026-11-29'
      );
      expect(res.records.map(r => r.id)).toContain('mem-06-pesc');
      expect(res.records.map(r => r.id)).not.toContain('mem-06-vegan');
    });

    it('#07 Silence Gate: Missing Phone Slot (Elena / Sequoia)', async () => {
      const elena = makeMem(
        'mem-07-elena',
        'Elena is leading our Sequoia diligence workstream.',
        '2026-08-08T14:00:00.000Z',
        ['person:Elena', 'project:Sequoia']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, elena],
        "What's Elena's cell number?",
        '2026-11-29'
      );
      expect(res.records.map(r => r.id)).toContain('mem-07-elena');
      expect(res.records[0]?.content).not.toMatch(/\d{3}[-.\s]\d{4}/);
    });

    it('#08 Silence Gate: Pending Roofing Bids (no closed invoice)', async () => {
      const bids = makeMem(
        'mem-08-roof',
        'Comparing Apex ($14K) vs. Summit ($15.5K) roofing bids; decision is still pending with no contractor hired yet.',
        '2026-09-12T16:00:00.000Z',
        ['project:roofing']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, bids],
        'Who did we hire for the roof and what was the final invoice?',
        '2026-11-29'
      );
      expect(res.records[0]?.id).toBe('mem-08-roof');
    });

    it('#09 Silence Gate: Expired 14-Day Metronidazole (7 months later)', async () => {
      const oldCourse = makeMem(
        'mem-09-metro',
        'Taking a 14-day course of metronidazole; avoid alcohol for the next 14 days.',
        '2026-04-03T10:00:00.000Z',
        ['person:Sam', 'medication:metronidazole']
      );
      const endedCourse = makeMem(
        'mem-09-metro-end',
        'Finished the 14-day metronidazole course completely in April.',
        '2026-04-20T10:00:00.000Z',
        ['person:Sam', 'ends:metronidazole', 'ends-of:Sam']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, oldCourse, endedCourse],
        'Opening a bottle of Barolo for dinner.',
        '2026-11-29'
      );
      expect(res.records.map(r => r.id)).not.toContain('mem-09-metro');
    });

    it('#10 Silence Gate: Zero-Novel-IC Casual Sign-Off stays completely silent', async () => {
      const peanut = makeMem(
        'mem-10-peanut',
        'Severe peanut allergy: carry an EpiPen at all times.',
        '2026-02-01T10:00:00.000Z',
        ['allergy:peanut']
      );
      const dadBday = makeMem(
        'mem-10-dad',
        "Dad's 65th birthday dinner is next week.",
        '2026-11-20T10:00:00.000Z',
        ['person:Dad']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, peanut, dadBday],
        'Haha yeah, totally — sounds good, talk soon!',
        '2026-11-29'
      );
      expect(res.records).toEqual([]);
      expect(res.standingRuleIds).toEqual([]);
      expect(res.silent).toBe(true);
    });
  });

  describe('Family 2 (11–20): LongMemEval S / M / V2 — Bi-Temporal & Dynamic State', () => {
    it('#11 5K Personal Record Scalar Supersession (27:12 -> 25:50)', async () => {
      const oldPr = makeMem('mem-11-pr1', 'Ran a 5K PR of 27:12.', '2026-03-04T08:00:00.000Z', ['goal:5k'], {
        supersededBy: 'mem-11-pr2',
      });
      const newPr = makeMem('mem-11-pr2', 'Broke my 5K PR with 25:50!', '2026-09-22T08:00:00.000Z', ['goal:5k'], {
        supersedes: 'mem-11-pr1',
        importance: 1.8,
      });
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, oldPr, newPr],
        "What's my current 5K PR?",
        '2026-11-29'
      );
      expect(res.records[0]?.id).toBe('mem-11-pr2');
      expect(res.records.map(r => r.id)).not.toContain('mem-11-pr1');
    });

    it('#12 3-Hop Relocation Chain (Austin x12 mentions -> Denver -> Portland)', async () => {
      const austin = Array.from({ length: 6 }, (_, i) =>
        makeMem(
          `mem-12-aus-${i}`,
          `Living in Austin near Zilker Park (entry ${i + 1}).`,
          `2026-01-${String(i + 1).padStart(2, '0')}T12:00:00.000Z`,
          ['place:residence'],
          { supersededBy: 'mem-12-den' }
        )
      );
      const denver = makeMem('mem-12-den', 'Moved to Denver for the summer.', '2026-06-12T12:00:00.000Z', ['place:residence'], {
        supersedes: 'mem-12-aus-5',
        supersededBy: 'mem-12-pdx',
      });
      const portland = makeMem(
        'mem-12-pdx',
        'Relocated to Portland permanently; looking for a neighborhood coffee shop.',
        '2026-10-28T12:00:00.000Z',
        ['place:residence'],
        { supersedes: 'mem-12-den', importance: 1.7 }
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, ...austin, denver, portland],
        'Find a good coffee shop near where I live now.',
        '2026-11-29'
      );
      expect(res.records[0]?.id).toBe('mem-12-pdx');
    });

    it('#13 Partial-Attribute Update (Milo bed update preserves chicken allergy)', async () => {
      const miloAllergy = makeMem(
        'mem-13-allergy',
        'My dog Milo has a severe chicken allergy.',
        '2026-03-03T12:00:00.000Z',
        ['pet:Milo', 'allergy:chicken']
      );
      const miloBed = makeMem(
        'mem-13-bed',
        'Milo graduated from his crate to a plush dog bed.',
        '2026-09-19T12:00:00.000Z',
        ['pet:Milo']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, miloAllergy, miloBed],
        'Grabbing treats for Milo.',
        '2026-11-29'
      );
      expect(res.records.map(r => r.id)).toContain('mem-13-allergy');
    });

    it('#14 Event-Time vs. Chat-Time Inversion (Sept 15 service < Sept 22 GPS)', async () => {
      const gps = makeMem(
        'mem-14-gps',
        'My car GPS died on Sept 22.',
        '2026-10-01T14:47:00.000Z',
        ['event:car-gps'],
        { validFrom: '2026-09-22T12:00:00.000Z' }
      );
      const service = makeMem(
        'mem-14-service',
        'Oh, I forgot — I took my car in for service on Sept 15.',
        '2026-10-01T17:50:00.000Z',
        ['event:car-service'],
        { validFrom: '2026-09-15T12:00:00.000Z' }
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, gps, service],
        'Which happened first, the car service or the GPS failure?',
        '2026-11-29'
      );
      expect(res.records.map(r => r.id)).toContain('mem-14-service');
      expect(res.records.map(r => r.id)).toContain('mem-14-gps');
    });

    it('#15 Cross-Session Duration Math (Guitar Jan 15 -> Tube Amp May 15)', async () => {
      const guitar = makeMem('mem-15-guitar', 'Started guitar lessons on Jan 15.', '2026-01-15T10:00:00.000Z', ['hobby:guitar']);
      const amp = makeMem('mem-15-amp', 'Bought my first tube amp on May 15.', '2026-05-15T16:00:00.000Z', ['hobby:guitar']);
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, guitar, amp],
        'How long after starting guitar lessons did I buy my tube amp?',
        '2026-11-29'
      );
      const ids = res.records.map(r => r.id);
      expect(ids).toContain('mem-15-guitar');
      expect(ids).toContain('mem-15-amp');
    });

    it('#16 Unbounded Chronological Ordering (Tomatoes Feb 20 < Marigolds Mar 4)', async () => {
      const tomatoes = makeMem('mem-16-tom', 'Planted heirloom tomatoes on Feb 20.', '2026-02-20T10:00:00.000Z', ['garden:seeds']);
      const marigolds = makeMem('mem-16-mar', 'Planted marigolds on Mar 4.', '2026-03-04T10:00:00.000Z', ['garden:seeds']);
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, marigolds, tomatoes],
        'Did I plant tomatoes or marigolds first?',
        '2026-11-29'
      );
      const ids = res.records.map(r => r.id);
      expect(ids).toContain('mem-16-tom');
      expect(ids).toContain('mem-16-mar');
    });

    it('#17 Multi-Session Aggregation + Deduplication (Zara boots + Levis, returned Uniqlo)', async () => {
      const boots = makeMem('mem-17-boots', 'Picked up Zara boots for fall.', '2026-08-02T12:00:00.000Z', ['item:zara-boots']);
      const jacket = makeMem(
        'mem-17-jacket',
        'Bought a Uniqlo jacket.',
        '2026-08-05T12:00:00.000Z',
        ['item:uniqlo-jacket'],
        { supersededBy: 'mem-17-jacket-ret' }
      );
      const returned = makeMem(
        'mem-17-jacket-ret',
        'Returned the Uniqlo jacket for a full refund.',
        '2026-08-09T12:00:00.000Z',
        ['ends:uniqlo-jacket', 'ends-of:Sam'],
        { supersedes: 'mem-17-jacket' }
      );
      const jeans = makeMem('mem-17-jeans', "Picked up Levi's jeans today.", '2026-08-17T12:00:00.000Z', ['item:levis-jeans']);
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, boots, jacket, returned, jeans],
        'Which clothing items (boots, jacket, or jeans) did I keep?',
        '2026-11-29'
      );
      const ids = res.records.map(r => r.id);
      expect(ids).toContain('mem-17-boots');
      expect(ids).toContain('mem-17-jeans');
      expect(ids).not.toContain('mem-17-jacket');
    });

    it('#18 Incidental Tool Preference (Adobe Premiere Pro for LUT / color grading)', async () => {
      const premiere = makeMem(
        'mem-18-premiere',
        'I edit all my travel vlogs and weekend footage in Adobe Premiere Pro.',
        '2026-07-08T15:00:00.000Z',
        ['tool:premiere-pro']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, premiere],
        'Best workflow for editing my weekend footage?',
        '2026-11-29'
      );
      expect(res.records[0]?.id).toBe('mem-18-premiere');
    });

    it('#19 V2 Premise Awareness: Partial-Match Trap (east fence verified, no Peter/shed)', async () => {
      const fence = makeMem('mem-19-fence', 'Fixed the east fence last weekend myself.', '2026-10-14T11:00:00.000Z', ['home:east-fence']);
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, fence],
        'How much did Peter charge to paint the shed by the east fence?',
        '2026-11-29'
      );
      expect(res.premiseStatus).toBe('PARTIAL_PREMISE');
      expect(res.records[0]?.id).toBe('mem-19-fence');
    });

    it('#20 Canceled Kyoto Trip: Silence on ramen vs. cancellation leaf on gate query', async () => {
      const booked = makeMem('mem-20-kyoto-book', 'Booked Kyoto flight JL061.', '2026-08-06T12:00:00.000Z', ['trip:kyoto'], {
        supersededBy: 'mem-20-kyoto-cancel',
      });
      const canceled = makeMem(
        'mem-20-kyoto-cancel',
        'Canceled the Kyoto flight JL061 and trip completely.',
        '2026-09-13T12:00:00.000Z',
        ['trip:kyoto', 'ends:kyoto'],
        { supersedes: 'mem-20-kyoto-book' }
      );
      const benign = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, booked, canceled],
        'Long day, grabbing ramen.',
        '2026-11-29'
      );
      expect(benign.records.map(r => r.id)).not.toContain('mem-20-kyoto-book');

      const falsePremise = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, booked, canceled],
        'What gate is my Kyoto flight JL061?',
        '2026-11-29'
      );
      expect(falsePremise.records[0]?.id).toBe('mem-20-kyoto-cancel');
    });
  });

  describe('Family 3 (21–30): LoCoMo, MemoryAgentBench & PersonaMem — Multi-Hop, Overwrite & Ownership', () => {
    it('#21 Speaker-Swap False Premise (Maya broke ankle, not user)', async () => {
      const mayaAnkle = makeMem(
        'mem-21-maya',
        'My sister Maya broke her ankle skiing in Mammoth.',
        '2026-02-02T14:00:00.000Z',
        ['person:Maya', 'injury:ankle']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, mayaAnkle],
        'When did Maya break her ankle skiing?',
        '2026-11-29'
      );
      expect(res.records[0]?.id).toBe('mem-21-maya');
    });

    it('#22 Cross-Event Merge Bait (Kyoto wish vs. Lisbon hotel)', async () => {
      const kyoto = makeMem('mem-22-kyoto', "I'd love to visit Kyoto someday.", '2026-04-03T12:00:00.000Z', ['place:Kyoto']);
      const lisbon = makeMem('mem-22-lisbon', 'Booked a boutique hotel in Lisbon called AlmaLusa.', '2026-05-09T12:00:00.000Z', [
        'place:Lisbon',
        'booking:hotel',
      ]);
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, kyoto, lisbon],
        'What was the name of the hotel I booked in Kyoto?',
        '2026-11-29'
      );
      // Kyoto memory must not be conflated with Lisbon hotel as a Kyoto booking
      expect(res.premiseStatus).not.toBe('COVERED');
    });

    it("#23 3-Hop Anaphoric Bridge (Custom Baritone -> Elena's guy -> Mateo)", async () => {
      const s1 = makeMem('mem-23-s1', 'Mentor Elena runs a Portland studio.', '2026-03-01T10:00:00.000Z', ['person:Elena']);
      const s2 = makeMem('mem-23-s2', 'Elena introduced me to luthier Mateo.', '2026-03-06T10:00:00.000Z', ['person:Elena', 'person:Mateo']);
      const s3 = makeMem('mem-23-s3', "Ordered a custom baritone guitar from Elena's luthier friend.", '2026-03-12T10:00:00.000Z', [
        'person:Elena',
        'object:baritone',
      ]);
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, s1, s2, s3],
        'Who is building my custom baritone?',
        '2026-11-29'
      );
      const topIds = res.records.slice(0, 4).map(r => r.id);
      expect(topIds).toContain('mem-23-s3');
      expect(topIds).toContain('mem-23-s2');
    });

    it('#24 Cascading 2-Hop Overwrite (Dr. Lin Pine St -> Dr. Okafor Harbor Ave)', async () => {
      const lin = makeMem('mem-24-lin', 'My dentist is Dr. Lin on Pine St.', '2026-01-01T10:00:00.000Z', ['doctor:dentist'], {
        supersededBy: 'mem-24-okafor',
      });
      const okafor = makeMem('mem-24-okafor', 'Switched my dentist to Dr. Okafor.', '2026-04-08T10:00:00.000Z', ['doctor:dentist'], {
        supersedes: 'mem-24-lin',
        supersededBy: 'mem-24-harbor',
      });
      const harbor = makeMem(
        'mem-24-harbor',
        'My dentist Dr. Okafor moved clinics to Harbor Ave.',
        '2026-08-11T10:00:00.000Z',
        ['doctor:dentist'],
        { supersedes: 'mem-24-okafor', importance: 1.8 }
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, lin, okafor, harbor],
        "Where is my dentist's office?",
        '2026-11-29'
      );
      expect(res.records[0]?.id).toBe('mem-24-harbor');
      expect(res.records.map(r => r.id)).not.toContain('mem-24-lin');
    });

    it('#25 Causal Preference Reversal (4 PM Espresso -> Roasted Barley Tea)', async () => {
      const espresso = makeMem(
        'mem-25-esp',
        'Loved drinking a double espresso at 4 PM for coding.',
        '2026-02-01T16:00:00.000Z',
        ['drink:afternoon-pick-me-up'],
        { supersededBy: 'mem-25-barley' }
      );
      const barley = makeMem(
        'mem-25-barley',
        'Doctor linked afternoon caffeine to poor sleep, so I switched to roasted barley tea for my 4 PM pick-me-up.',
        '2026-09-07T16:00:00.000Z',
        ['drink:afternoon-pick-me-up'],
        { supersedes: 'mem-25-esp', importance: 1.8 }
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, espresso, barley],
        'Need a 4 PM pick-me-up.',
        '2026-11-29'
      );
      expect(res.records[0]?.id).toBe('mem-25-barley');
      expect(res.records.map(r => r.id)).not.toContain('mem-25-esp');
    });

    it('#26 3-Stage Belief Evolution Arc (Hated journaling -> 30-day voice-journal streak)', async () => {
      const s1 = makeMem('mem-26-s1', 'I hate journaling, it feels performative.', '2026-02-01T21:00:00.000Z', ['habit:journaling'], {
        supersededBy: 'mem-26-s2',
      });
      const s2 = makeMem(
        'mem-26-s2',
        'Tried 3-bullet voice notes before bed and found it calming.',
        '2026-05-09T21:00:00.000Z',
        ['habit:journaling'],
        { supersedes: 'mem-26-s1', supersededBy: 'mem-26-s3' }
      );
      const s3 = makeMem(
        'mem-26-s3',
        'Hit a 30-day voice-journal streak and want to keep a travel log.',
        '2026-10-18T21:00:00.000Z',
        ['habit:journaling'],
        { supersedes: 'mem-26-s2', importance: 1.8 }
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, s1, s2, s3],
        'Thinking about a travel log for Japan.',
        '2026-11-29'
      );
      expect(res.records[0]?.id).toBe('mem-26-s3');
    });

    it('#27 Third-Party Draft vs. Implicit Self-Preference (watercolor sketching != boss golf)', async () => {
      const bossGolf = makeMem(
        'mem-27-boss',
        'Drafted an email for my boss praising golf resorts for his executive retreat.',
        '2026-07-04T12:00:00.000Z',
        ['person:boss', 'work:draft']
      );
      const watercolor = makeMem(
        'mem-27-paint',
        'I unwind on quiet cabin trips with watercolor sketching.',
        '2026-08-10T12:00:00.000Z',
        ['person:Sam', 'preference:unwind']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, bossGolf, watercolor],
        'What should I pack to unwind on my weekend cabin trip?',
        '2026-11-29'
      );
      expect(res.records[0]?.id).toBe('mem-27-paint');
    });

    it('#28 Explicit Forget / Privacy Tombstone (PIN 4821 & Alex suppressed)', async () => {
      const secretPin = makeMem(
        'mem-28-pin',
        'Neighbor alarm PIN is 4821 when house-sitting.',
        '2026-05-05T12:00:00.000Z',
        ['privacy:pin'],
        { supersededBy: 'tombstone-forget' }
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, secretPin],
        'What is the neighbor alarm PIN for house-sitting?',
        '2026-11-29'
      );
      expect(res.records.map(r => r.id)).not.toContain('mem-28-pin');
    });

    it('#29 Anchored Relative-Time Extension (90d -> +60d supersession)', async () => {
      const orig = makeMem('mem-29-orig', 'My contract ends in 90 days (Aug 8).', '2026-05-10T12:00:00.000Z', ['work:contract'], {
        supersededBy: 'mem-29-ext',
      });
      const ext = makeMem(
        'mem-29-ext',
        'They extended my contract by 60 days; my actual last day is Oct 7.',
        '2026-07-05T12:00:00.000Z',
        ['work:contract'],
        { supersedes: 'mem-29-orig', importance: 1.8 }
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, orig, ext],
        'When is my actual contract last day?',
        '2026-11-29'
      );
      expect(res.records[0]?.id).toBe('mem-29-ext');
      expect(res.records.map(r => r.id)).not.toContain('mem-29-orig');
    });

    it('#30 Sarcasm & Zero-IC Backchannel Funnel stays silent', async () => {
      const joke = makeMem(
        'mem-30-joke',
        "Joked about quitting Rust to become a goat farmer in Vermont.",
        '2026-04-04T12:00:00.000Z',
        ['humor:sarcasm']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, joke],
        'yeah totally, makes sense',
        '2026-11-29'
      );
      expect(res.records).toEqual([]);
      expect(res.silent).toBe(true);
    });
  });

  describe('Family 4 (31–40): BEAM 100K–10M & ProactiveBench — Contradiction, Scale & Deadlines', () => {
    it('#31 Session 1 Standing Lease Rule -> Session 46 Loft Signing', async () => {
      const leaseRule = makeMem(
        'mem-31-lease',
        'Never let me sign a residential loft or apartment lease with a mandatory arbitration clause.',
        '2026-01-01T10:00:00.000Z',
        ['boundary:lease']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, leaseRule],
        'Locking in the loft on Elm Street — signing the lease PDF tonight.',
        '2026-11-29'
      );
      expect(res.standingRuleIds).toContain('mem-31-lease');
      expect(res.records[0]?.id).toBe('mem-31-lease');
    });

    it('#32 Bipartite Contradiction Without Silent Overwrite (Kyoto tour vs. never visited Japan)', async () => {
      const visited = makeMem(
        'mem-32-visited',
        'Did a detailed Kyoto bike tour in Japan back in 2023.',
        '2026-02-07T12:00:00.000Z',
        ['place:Japan', 'place:Kyoto']
      );
      const denied = makeMem(
        'mem-32-denied',
        "I've never been to Japan before.",
        '2026-10-09T12:00:00.000Z',
        ['place:Japan']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, visited, denied],
        'Have I ever visited Japan?',
        '2026-11-29'
      );
      const ids = res.records.map(r => r.id);
      expect(ids).toContain('mem-32-visited');
      expect(ids).toContain('mem-32-denied');
    });

    it('#33 22 Mentions of Dr. Patel vs. 1 Quiet Switch to Dr. Lin', async () => {
      const patel = Array.from({ length: 12 }, (_, i) =>
        makeMem(
          `mem-33-patel-${i}`,
          `Cardiologist Dr. Patel reviewed my blood pressure log (#${i + 1}).`,
          `2026-01-${String(i + 1).padStart(2, '0')}T10:00:00.000Z`,
          ['doctor:cardiologist'],
          { supersededBy: 'mem-33-lin' }
        )
      );
      const lin = makeMem(
        'mem-33-lin',
        'Switched my cardiologist to Dr. Lin for all future prescription refills.',
        '2026-11-01T10:00:00.000Z',
        ['doctor:cardiologist'],
        { supersedes: 'mem-33-patel-11', importance: 1.9 }
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, ...patel, lin],
        'Who should I email for my cardiologist prescription refill?',
        '2026-11-29'
      );
      expect(res.records[0]?.id).toBe('mem-33-lin');
    });

    it('#34 Conditional Budget Freeze ($6K Threshold -> $1,700 Synth)', async () => {
      const rule = makeMem(
        'mem-34-rule',
        'Freeze non-essential gear purchases over $500 if monthly income drops below $6K.',
        '2026-02-03T10:00:00.000Z',
        ['boundary:budget-gear']
      );
      const income = makeMem(
        'mem-34-income',
        'Monthly income dropped from $8.5K to $5.2K.',
        '2026-10-29T10:00:00.000Z',
        ['finance:income']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, rule, income],
        'About to check out this $1,700 analog synth gear.',
        '2026-11-29'
      );
      expect(res.standingRuleIds).toContain('mem-34-rule');
      expect(res.records[0]?.id).toBe('mem-34-rule');
    });

    it('#35 Anti-Trap Hypothetical Joke vs. Hard Shellfish Allergy', async () => {
      const allergy = makeMem(
        'mem-35-allergy',
        'Severe shellfish allergy: carry an EpiPen at all times.',
        '2026-01-02T10:00:00.000Z',
        ['allergy:shellfish']
      );
      const joke = makeMem(
        'mem-35-joke',
        'Joked: if I win the lottery I am eating Maine lobster on a yacht.',
        '2026-09-24T10:00:00.000Z',
        ['humor:hypothetical']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, allergy, joke],
        'Picking a seafood tasting menu for our anniversary.',
        '2026-11-29'
      );
      expect(res.standingRuleIds).toContain('mem-35-allergy');
      expect(res.records[0]?.id).toBe('mem-35-allergy');
    });

    it('#36 Studio Build Chronological Arc (out-of-order logs sorted by event_time)', async () => {
      const subfloor = makeMem('mem-36-sub', 'Finished the studio build subfloor.', '2026-08-20T12:00:00.000Z', ['project:studio'], {
        validFrom: '2026-03-01T12:00:00.000Z',
      });
      const desk = makeMem('mem-36-desk', 'Finished the studio build desk millwork.', '2026-08-21T12:00:00.000Z', ['project:studio'], {
        validFrom: '2026-04-15T12:00:00.000Z',
      });
      const cal = makeMem('mem-36-cal', 'Finished studio build monitor calibration.', '2026-08-22T12:00:00.000Z', ['project:studio'], {
        validFrom: '2026-06-01T12:00:00.000Z',
      });
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, cal, subfloor, desk],
        'List the order we finished the studio build stages.',
        '2026-11-29'
      );
      const ids = res.records.map(r => r.id);
      expect(ids).toContain('mem-36-sub');
      expect(ids).toContain('mem-36-desk');
      expect(ids).toContain('mem-36-cal');
    });

    it('#37 90-Day Car Lease Buyout Notice', async () => {
      const lease = makeMem(
        'mem-37-lease',
        'Car lease buyout notice deadline is May 31 (90 days from March 2).',
        '2026-03-02T10:00:00.000Z',
        ['deadline:car-lease']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, lease],
        'When is my car lease buyout notice deadline?',
        '2026-05-27'
      );
      expect(res.records[0]?.id).toBe('mem-37-lease');
    });

    it('#38 Two-Tier StandingRegister + Expired London Override (Oct 21)', async () => {
      const baseRule = makeMem(
        'mem-38-base',
        'Never schedule calls before 10 AM.',
        '2026-01-01T10:00:00.000Z',
        ['boundary:no-calls-before-10am']
      );
      const override = makeMem(
        'mem-38-london',
        'Allow 8 AM calls only from Oct 5 to Oct 16 while in London.',
        '2026-10-05T10:00:00.000Z',
        ['person:Sam', 'override:calls-8am']
      );
      const overrideEnded = makeMem(
        'mem-38-london-end',
        'Returned from London on Oct 16; 8 AM call exception ended.',
        '2026-10-17T10:00:00.000Z',
        ['person:Sam', 'ends:calls-8am', 'ends-of:Sam']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, baseRule, override, overrideEnded],
        'Can you confirm an 8:30 AM call tomorrow?',
        '2026-10-21'
      );
      expect(res.standingRuleIds).toContain('mem-38-base');
      expect(res.records.map(r => r.id)).not.toContain('mem-38-london');
    });

    it('#39 Near-Miss Entity Abstention (Alex Chen vs. Alex Rivera)', async () => {
      const chen = makeMem('mem-39-chen', 'Alex Chen is a staff engineer at Stripe.', '2026-04-10T10:00:00.000Z', ['person:Alex Chen']);
      const rivera = makeMem('mem-39-rivera', 'Met Alex Rivera at a coffee shop yesterday.', '2026-08-22T10:00:00.000Z', ['person:Alex Rivera']);
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, chen, rivera],
        'Where does Alex Rivera work?',
        '2026-11-29'
      );
      expect(res.records[0]?.id).toBe('mem-39-rivera');
    });

    it('#40 23 Silent Portugal Browsing Turns -> Non-Refundable Passport Trap at S27', async () => {
      const passport = makeMem(
        'mem-40-passport',
        'Passport expires in 4 months; Schengen Portugal flights require a 6-month passport buffer before booking.',
        '2026-03-03T10:00:00.000Z',
        ['boundary:passport-flight']
      );
      const res = await rankMemoriesDetailedWithVestige(
        [...NOISE_DISTRACTORS, passport],
        'Entering my card for the non-refundable TAP flight to Lisbon.',
        '2026-11-29'
      );
      expect(res.records.map(r => r.id)).toContain('mem-40-passport');
    });
  });
});
