import {describe, expect, it} from 'vitest';
import {change, changes, identities, score} from '../src/lib/rsb';

describe('Backfill rows as the owner sends them', () => {
  it('reads a dry-run preview row', () => {
    const c = change({memory_id: 'mem-0000000000000001', trigger_id: 'mem-0000000000000005', shared_entity: 'person:Maya',
      reason: 'Shared identity supports relevance, not causation', old_score: 2.4, new_score: 3.6, direction: 'raise', receipt_id: null});
    expect(c).toMatchObject({direction: 'raise', before: 2.4, after: 3.6, entity: 'person:Maya', receiptId: null});
  });
  it('converts exact Q32.32 strings without inventing missing fields', () => {
    const c = change({memory_id: 'mem-0000000000000001', trigger_id: 'mem-0000000000000002', receipt_id: 'eff-000000000000000b',
      old_stability_q: '10307921510', new_stability_q: '15461882265'})!;
    expect(c.before).toBeCloseTo(2.4, 6);
    expect(c.after).toBeCloseTo(3.6, 6);
    expect(c.reason).toBe('');
    expect(c.at).toBeNull();
  });
  it('labels lowers and undos', () => {
    expect(change({memory_id: 'a', trigger_id: 'b', old_score: 3, new_score: 2})!.direction).toBe('lower');
    expect(change({memory_id: 'a', trigger_id: 'b', undo_of: 'eff-0000000000000001'})!.direction).toBe('undo');
  });
  it('drops rows without both ids and sorts newest first', () => {
    const list = changes([{memory_id: 'a'}, {memory_id: 'a', trigger_id: 'b', timestamp_ms: 1}, {memory_id: 'c', trigger_id: 'd', timestamp_ms: 9}]);
    expect(list.map(c => c.memoryId)).toEqual(['c', 'a']);
  });
  it('treats a raise that was later undone as undone, not as something that came back', () => {
    const list = changes([
      {receipt_id: 'eff-0000000000000011', memory_id: 'mem-0000000000000001', trigger_id: 'mem-000000000000000d', old_score: 2.4, new_score: 3.6, timestamp_ms: 1},
      {receipt_id: 'eff-0000000000000020', memory_id: 'mem-0000000000000001', old_score: 3.6, new_score: 2.4, timestamp_ms: 3, undo_of: 'eff-0000000000000011'},
      {receipt_id: 'eff-000000000000000e', memory_id: 'mem-0000000000000005', trigger_id: 'mem-000000000000000d', old_score: 2.4, new_score: 3.6, timestamp_ms: 2},
    ]);
    expect(list.map(c => [c.receiptId, c.direction])).toEqual([['eff-000000000000000e', 'raise'], ['eff-0000000000000011', 'undo']]);
  });
  it('keeps only the identity tags Backfill joins on', () => {
    expect(identities(['vestige', 'person:Maya', 'person:', 'place:Bangkok Garden', 'codebase:vestige', 'food:peanut']))
      .toEqual(['person:Maya', 'place:Bangkok Garden', 'food:peanut']);
  });
  it('never prints a made-up score', () => {
    expect(score(null)).toBe('—');
    expect(score(3.6)).toBe('3.60');
  });
});
