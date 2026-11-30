import { describe, expect, it } from 'vitest';
import {
  FSRS7_W,
  fsrs7Init,
  fsrs7Review,
  fsrs7Retrievability,
  rankerStabilityFromFsrs7,
} from '../src/lib/web/fsrs7';

describe('Official 34-Parameter FSRS-7 Dual-Stability Salience', () => {
  it('initializes passive memories unconsolidated at W[0] = 0.1104 and 0.8*W[0] short-term', () => {
    const t0 = Date.UTC(2026, 10, 29, 20, 0, 0);
    const state = fsrs7Init(t0);
    expect(FSRS7_W).toHaveLength(34);
    expect(state.sLong).toBeCloseTo(0.1104, 4);
    expect(state.sShort).toBeCloseTo(0.8 * 0.1104, 4);
    expect(state.difficulty).toBeGreaterThanOrEqual(1);
    expect(state.difficulty).toBeLessThanOrEqual(10);
    expect(state.reviewCount).toBe(0);
  });

  it('consolidates 15s passive-plant -> pad thai (emits came_back), then suppresses 30s follow-up -> lemonade (<1.25x)', () => {
    const t0 = Date.UTC(2026, 10, 29, 20, 0, 0);
    const passive = fsrs7Init(t0);

    // 15 seconds later: first active recall ("pad thai") consolidates sLong >= W[2] (3.9221)
    const t1 = t0 + 15_000;
    const firstRecall = fsrs7Review(passive, 3, t1, 1.25);
    expect(firstRecall.shouldEmitRsb).toBe(true);
    expect(firstRecall.next.sLong).toBeGreaterThanOrEqual(FSRS7_W[2]);
    expect(firstRecall.next.sShort).toBeGreaterThanOrEqual(0.8 * firstRecall.next.sLong - 1e-6);
    expect(firstRecall.ratio).toBeGreaterThan(10);

    // 30 seconds later: follow-up ("lemonade") has R ~ 1.0 -> ~1.11x < 1.25x -> stays silent!
    const t2 = t1 + 30_000;
    const ret = fsrs7Retrievability(firstRecall.next, t2);
    expect(ret.R).toBeGreaterThan(0.99);
    const secondRecall = fsrs7Review(firstRecall.next, 3, t2, 1.25);
    expect(secondRecall.ratio).toBeLessThan(1.25);
    expect(secondRecall.shouldEmitRsb).toBe(false);
  });

  it('applies FSRS-7 S_Fail on Undo (G = 1 lapse)', () => {
    const t0 = Date.UTC(2026, 10, 29, 20, 0, 0);
    const consolidated = fsrs7Review(fsrs7Init(t0), 3, t0 + 15_000).next;
    const undone = fsrs7Review(consolidated, 1, t0 + 25_000);

    expect(undone.shouldEmitRsb).toBe(false);
    expect(undone.next.sLong).toBeLessThanOrEqual(consolidated.sLong);
    expect(undone.next.sShort).toBeLessThanOrEqual(0.8 * undone.next.sLong + 1e-6);
    expect(undone.next.difficulty).toBeGreaterThan(consolidated.difficulty);
  });

  it('bounds sLong into [1.0, 3.5] for Rust ranker stability', () => {
    expect(rankerStabilityFromFsrs7({ sLong: 0.1104 })).toBeCloseTo(1.0628, 3);
    expect(rankerStabilityFromFsrs7({ sLong: 3.9221 })).toBeCloseTo(1.9562, 3);
    expect(rankerStabilityFromFsrs7({ sLong: 10_000 })).toBe(3.5);
  });
});
