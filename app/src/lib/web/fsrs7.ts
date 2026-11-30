// Official 34-Parameter FSRS-7 (Dual-Stability: S_long, S_short, Difficulty D)
// Frozen default parameters from open-spaced-repetition/awesome-fsrs (fsrs_v7.py).

export const FSRS7_W: readonly number[] = [
  0.1104, 2.2395, 3.9221, 11.7841, 6.1686, 0.6457, 3.6807, 1.9795,
  0.0, 1.3826, 0.7024, 0.5999, 0.8146, 0.6398, 1.0, 1.3207,
  0.6707, 3.8668, 0.4416, 0.0934, 1.8631, 0.6162, 1.0869, 0.1567,
  0.0801, 0.2421, 0.9464, 0.1433, 0.7145, 0.0, 0.5667, 0.3734,
  0.5333, 0.3048,
];

export type Fsrs7State = {
  sLong: number;
  sShort: number;
  difficulty: number;
  lastReviewedMs: number;
  reviewCount: number;
};

const MS_PER_DAY = 86_400_000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function fsrs7Init(nowMs = Date.now()): Fsrs7State {
  const s0 = FSRS7_W[0];
  return {
    sLong: s0,
    sShort: 0.8 * s0,
    difficulty: clamp(FSRS7_W[4] - Math.exp(FSRS7_W[5] * 2) + 1, 1, 10),
    lastReviewedMs: nowMs,
    reviewCount: 0,
  };
}

export function fsrs7FromRecord(
  record: { sLong?: number; sShort?: number; difficulty?: number; lastReviewedMs?: number; reviewCount?: number; createdAt?: string; importance?: number },
  fallbackNowMs = Date.now()
): Fsrs7State {
  const createdMs = record.createdAt ? Date.parse(record.createdAt) : NaN;
  const lastReviewedMs = typeof record.lastReviewedMs === 'number' && Number.isFinite(record.lastReviewedMs)
    ? record.lastReviewedMs
    : (Number.isFinite(createdMs) ? createdMs : fallbackNowMs);
  const sLong = typeof record.sLong === 'number' && Number.isFinite(record.sLong) && record.sLong > 0
    ? record.sLong
    : (typeof record.importance === 'number' && Number.isFinite(record.importance) && record.importance > 1.0
      ? record.importance
      : FSRS7_W[0]);
  const sShort = typeof record.sShort === 'number' && Number.isFinite(record.sShort) && record.sShort > 0
    ? record.sShort
    : 0.8 * sLong;
  const difficulty = typeof record.difficulty === 'number' && Number.isFinite(record.difficulty)
    ? clamp(record.difficulty, 1, 10)
    : clamp(FSRS7_W[4] - Math.exp(FSRS7_W[5] * 2) + 1, 1, 10);
  const reviewCount = typeof record.reviewCount === 'number' && Number.isFinite(record.reviewCount)
    ? Math.max(0, record.reviewCount)
    : 0;
  return { sLong, sShort, difficulty, lastReviewedMs, reviewCount };
}

export function fsrs7Retrievability(state: Fsrs7State, nowMs = Date.now()): {
  R: number;
  rShort: number;
  rLong: number;
  t: number;
} {
  const W = FSRS7_W;
  const t = Math.max(0, (nowMs - state.lastReviewedMs) / MS_PER_DAY);
  const sShort = Math.max(1e-4, state.sShort);
  const sLong = Math.max(1e-4, state.sLong);
  const D = clamp(state.difficulty, 1, 10);

  const dShort = W[23] * Math.pow(sShort, W[33] - 0.3);
  const fShort = Math.pow(W[25], -1 / dShort) - 1;
  const rShort = Math.pow(1 + (fShort * t) / sShort, -dShort);

  const dLong = W[24];
  const fLong = Math.pow(W[26], -1 / dLong) - 1;
  const rLong = Math.pow(1 + fLong * (t / sLong) * Math.exp((W[32] - 0.3) * (D - 5)), -dLong);

  const wShort = W[27] * Math.pow(sShort, -W[29]);
  const wLong = W[28] * Math.pow(sLong, W[30]) * Math.exp((W[31] - 0.5) * (D - 5));
  const R = (wShort * rShort + wLong * rLong) / Math.max(1e-9, wShort + wLong);

  return { R, rShort, rLong, t };
}

export function fsrs7SInc(a: number, s: number, d: number, r: number, g: 1 | 2 | 3 | 4 = 3): number {
  const W = FSRS7_W;
  const hardPenalty = g === 2 ? W[a + 6] : 1;
  const easyBonus = g === 4 ? W[a + 7] : 1;
  return 1 + Math.exp(W[a] - 1.5) * (11 - d) * Math.pow(Math.max(1e-4, s), -W[a + 1]) * (Math.exp((1 - r) * W[a + 2]) - 1) * hardPenalty * easyBonus;
}

export function fsrs7Review(
  state: Fsrs7State,
  grade: 1 | 2 | 3 | 4 = 3,
  nowMs = Date.now(),
  minRsbRatio = 1.25
): {
  next: Fsrs7State;
  ratio: number;
  shouldEmitRsb: boolean;
  R: number;
} {
  const W = FSRS7_W;
  const { R, rShort } = fsrs7Retrievability(state, nowMs);
  const D = clamp(state.difficulty, 1, 10);
  const dInit4 = clamp(W[4] - Math.exp(W[5] * 3) + 1, 1, 10);
  const L = grade === 1 ? R + 0.1 : 1;
  const deltaD = -W[6] * (grade - 3) * ((10 - D) / 9) * L;
  const dNext = clamp(0.01 * dInit4 + 0.99 * (D + deltaD), 1, 10);

  if (grade === 1) {
    const sFailLong = W[10] * (Math.pow(state.sLong + 1, W[11]) - 1) * Math.exp((1 - R) * W[12]);
    const sLongNext = Math.max(0.01, Math.min(state.sLong, sFailLong));
    const sFailShort = W[18] * (Math.pow(state.sShort + 1, W[19]) - 1) * Math.exp((1 - rShort) * W[20]);
    const sShortNext = Math.max(0.008, Math.min(state.sShort, sFailShort, 0.8 * sLongNext));
    return {
      next: {
        sLong: sLongNext,
        sShort: sShortNext,
        difficulty: dNext,
        lastReviewedMs: nowMs,
        reviewCount: state.reviewCount + 1,
      },
      ratio: sLongNext / Math.max(1e-4, state.sLong),
      shouldEmitRsb: false,
      R,
    };
  }

  const incLong = fsrs7SInc(7, state.sLong, D, R, grade);
  const incShort = fsrs7SInc(15, state.sShort, D, rShort, grade);
  const sLongNext = state.reviewCount === 0
    ? Math.max(W[2], state.sLong * incLong)
    : state.sLong * incLong;
  const sShortNext = Math.min(0.8 * sLongNext, state.sShort * incShort);
  const ratio = sLongNext / Math.max(1e-4, state.sLong);

  return {
    next: {
      sLong: sLongNext,
      sShort: sShortNext,
      difficulty: dNext,
      lastReviewedMs: nowMs,
      reviewCount: state.reviewCount + 1,
    },
    ratio,
    shouldEmitRsb: state.reviewCount === 0 || ratio >= minRsbRatio,
    R,
  };
}

export function rankerStabilityFromFsrs7(m: { sLong?: number; importance?: number }): number {
  const sLong = typeof m.sLong === 'number' && Number.isFinite(m.sLong) && m.sLong > 0
    ? m.sLong
    : (typeof m.importance === 'number' && Number.isFinite(m.importance) && m.importance > 0 ? m.importance : 1.0);
  return 1.0 + Math.min(2.5, Math.log1p(sLong) * 0.6);
}
