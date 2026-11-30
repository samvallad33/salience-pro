import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import type { OwnerMemory } from '../src/lib/desktop/runtime';
import { rankMemoriesDetailedWithVestige } from '../src/lib/web/retrieval';

type TestMemory = OwnerMemory & {
  importance?: number;
  supersededBy?: string;
  importSource?: { createdAt?: string | null };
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
    source: 'test',
    ...extra,
  };
}

const CORPUS: TestMemory[] = [
  makeMem(
    'mem-maya-1',
    'Maya hates loud crowded clubs and prefers quiet jazz lounges.',
    '2026-04-10T18:00:00.000Z',
    ['person:Maya', 'preference:venue=quiet jazz lounges']
  ),
  makeMem(
    'mem-liam-1',
    'Liam just adopted a golden retriever puppy named Bento.',
    '2026-05-14T10:00:00.000Z',
    ['person:Liam', 'pet:Bento']
  ),
  makeMem(
    'mem-rule-bars',
    'Always avoid loud bars on Fridays when suggesting weekend spots.',
    '2026-02-01T12:00:00.000Z',
    ['boundary:bars']
  ),
  makeMem(
    'mem-noise-coffee',
    'Grabbed an iced oat latte at Starbucks on 4th street before work.',
    '2026-06-01T08:00:00.000Z',
    ['food:latte']
  ),
  makeMem(
    'mem-noise-oil',
    'Booked an oil change and tire rotation for the Honda Civic.',
    '2026-06-05T15:00:00.000Z',
    ['note']
  ),
];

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

describe('Stara v7.1.0 Precision & Zero-False-Positive Abstention Funnel', () => {
  it('abstains cleanly on unrelated routine errands with zero zero-score padding', async () => {
    const res = await rankMemoriesDetailedWithVestige(
      CORPUS,
      'Need to grab a gallon of milk and paper towels from the grocery store.',
      '2026-11-29'
    );
    expect(res.records).toEqual([]);
    expect(res.standingRuleIds).toEqual([]);
    expect(res.silent).toBe(true);
    expect(res.premiseStatus).toBe('ABSTAIN');
  });

  it('abstains cleanly on casual greetings and acknowledgments', async () => {
    const res = await rankMemoriesDetailedWithVestige(
      CORPUS,
      'hey thanks sounds good',
      '2026-11-29'
    );
    expect(res.records).toEqual([]);
    expect(res.standingRuleIds).toEqual([]);
  });

  it('never fires a standing rule on an unrelated turn, but fires when condition overlaps', async () => {
    const unrelated = await rankMemoriesDetailedWithVestige(
      CORPUS,
      'I dropped my phone charger in my backpack.',
      '2026-11-29'
    );
    expect(unrelated.standingRuleIds).not.toContain('mem-rule-bars');

    const matching = await rankMemoriesDetailedWithVestige(
      CORPUS,
      'Where should we go out for Friday weekend spots?',
      '2026-11-29'
    );
    expect(matching.standingRuleIds).toContain('mem-rule-bars');
    expect(matching.records.map(r => r.id)).toContain('mem-rule-bars');
  });

  it('retires dateless historical facts when a newer explicit ends: record exists', async () => {
    const oldAllergy = makeMem(
      'mem-old-allergy',
      'Sam had a mild reaction to shellfish.',
      '2026-01-01T00:00:00.000Z',
      ['person:Sam', 'allergy:shellfish'],
      { importSource: { createdAt: null, source: 'chatgpt', title: 'Imported' } }
    );
    const clearedAllergy = makeMem(
      'mem-ended-allergy',
      'Doctor confirmed Sam outgrew the shellfish allergy completely.',
      '2026-10-15T12:00:00.000Z',
      ['person:Sam', 'ends:shellfish', 'ends-of:Sam']
    );
    const res = await rankMemoriesDetailedWithVestige(
      [...CORPUS, oldAllergy, clearedAllergy],
      'Is Sam okay to eat shellfish?',
      '2026-11-29'
    );
    const ids = res.records.map(r => r.id);
    expect(ids).not.toContain('mem-old-allergy');
    expect(ids).toContain('mem-ended-allergy');
  });

  it('blocks cross-person bleed when querying about Liam', async () => {
    const res = await rankMemoriesDetailedWithVestige(
      CORPUS,
      "What is Liam's new puppy named?",
      '2026-11-29'
    );
    expect(res.records[0]?.id).toBe('mem-liam-1');
    expect(res.records.map(r => r.id)).not.toContain('mem-maya-1');
  });
});
