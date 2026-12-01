import { describe, expect, it, beforeEach, vi } from 'vitest';
import {
  computeCounterfactualRipple,
  buildBeliefEvolutionTrees,
  computeOrbitDrift,
  fsrsRetrievability,
} from '../src/lib/causal-studio';
import {
  createProofOfCare,
  buildVerifyUrl,
  decodeProofFragment,
  verifyProofOfCare,
} from '../src/lib/web/proof-of-care';
import {
  sealTimeCapsule,
  listTimeCapsules,
  evaluateTimeCapsules,
} from '../src/lib/web/time-capsules';
import { isGuardianOrbSupported } from '../src/lib/mind/guardian-orb';
import type { OwnerMemory } from '../src/lib/desktop/runtime';
import type { Change } from '../src/lib/rsb';

function makeLocalStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', makeLocalStorage());
});

describe('#4 Counterfactual "What If?" Ripple Map', () => {
  it('traverses outbound RSB, supersedes, and chronological entity edges via BFS', () => {
    const memories: OwnerMemory[] = [
      { id: 'mem-1', content: 'Moved to Austin in spring 2024', nodeType: 'event', tags: ['place:Austin'], createdAt: '2024-03-01T10:00:00Z', retentionStrength: 0.9 },
      { id: 'mem-2', content: 'Met Elena at a coffee shop in Austin', nodeType: 'event', tags: ['place:Austin', 'person:Elena'], createdAt: '2024-05-12T10:00:00Z', retentionStrength: 0.85 },
      { id: 'mem-3', content: 'Elena has a severe cedar allergy', nodeType: 'fact', tags: ['person:Elena'], createdAt: '2024-08-19T10:00:00Z', retentionStrength: 0.92 },
      { id: 'mem-4', content: 'Booked a cedar-free cabin for Elena', nodeType: 'event', tags: ['person:Elena'], createdAt: '2025-02-01T10:00:00Z', retentionStrength: 0.95 },
      { id: 'mem-5', content: 'Unrelated note about guitar strings', nodeType: 'note', tags: ['topic:Music'], createdAt: '2025-01-10T10:00:00Z', retentionStrength: 0.5 },
    ];
    const changes: Change[] = [
      { receiptId: 'eff-1', triggerId: 'mem-4', memoryId: 'mem-3', entity: 'person:Elena', direction: 'raise', before: 1.0, after: 1.5, at: Date.parse('2025-02-01T10:00:00Z'), reason: 'exact person:Elena' },
    ];

    const ripple = computeCounterfactualRipple('mem-1', memories, changes);
    expect(ripple.originId).toBe('mem-1');
    expect(ripple.affectedIds.has('mem-2')).toBe(true);
    expect(ripple.affectedIds.has('mem-3')).toBe(true);
    expect(ripple.affectedIds.has('mem-4')).toBe(true);
    expect(ripple.affectedIds.has('mem-5')).toBe(false);
    expect(ripple.downstreamCount).toBe(3);
    expect(ripple.affectedEntities).toContain('Elena');
  });
});

describe('#9 3D "Belief Evolution Tree"', () => {
  it('walks immutable supersedes chains oldest -> newest with 3D spline coords and catalyst', () => {
    const memories: (OwnerMemory & { supersedes?: string })[] = [
      { id: 'mem-v1', content: 'Ambition means working 80 hours a week nonstop.', nodeType: 'fact', tags: ['topic:Ambition'], createdAt: '2024-01-15T00:00:00Z', retentionStrength: 0.7, supersededBy: 'mem-v2' },
      { id: 'mem-v2', content: 'Ambition means shipping bold work without burning out.', nodeType: 'correction', tags: ['topic:Ambition'], createdAt: '2025-04-10T00:00:00Z', retentionStrength: 0.85, supersedes: 'mem-v1', supersededBy: 'mem-v3' },
      { id: 'mem-v3', content: 'Ambition means building category-of-one work with calm energy.', nodeType: 'correction', tags: ['topic:Ambition'], createdAt: '2026-11-01T00:00:00Z', retentionStrength: 0.95, supersedes: 'mem-v2' },
      { id: 'mem-cat', content: 'Realized my best breakthrough came after resting all Sunday.', nodeType: 'event', tags: ['topic:Ambition'], createdAt: '2025-04-09T00:00:00Z', retentionStrength: 0.9 },
    ];
    const changes: Change[] = [
      { receiptId: 'eff-cat', triggerId: 'mem-cat', memoryId: 'mem-v2', entity: 'topic:Ambition', direction: 'raise', before: 1, after: 1.5, at: Date.parse('2025-04-10T00:00:00Z'), reason: 'catalyst' },
    ];

    const trees = buildBeliefEvolutionTrees(memories, changes);
    const verified = trees.find(t => t.verifiedSupersession);
    expect(verified).toBeDefined();
    expect(verified!.nodes.map(n => n.memory.id)).toEqual(['mem-v1', 'mem-v2', 'mem-v3']);
    expect(verified!.spanLabel).toBe('2024 → 2026');
    expect(verified!.nodes[1].catalyst).toContain('breakthrough');
    expect(verified!.nodes[2].isCurrent).toBe(true);
    expect(verified!.nodes[0].x).toBeLessThan(verified!.nodes[2].x);
  });
});

describe('#10 Silent "Orbit Drift" Seismograph', () => {
  it('maps FSRS-6 retrievability to physical orbital radius and flags +45d neglected anchors', () => {
    const now = Date.parse('2026-11-23T00:00:00Z');
    const memories: OwnerMemory[] = [
      { id: 'mem-a', content: 'Had coffee with Maya today', nodeType: 'event', tags: ['person:Maya'], createdAt: '2026-11-22T12:00:00Z', retentionStrength: 0.5 },
      { id: 'mem-b', content: 'Old lunch with Marcus', nodeType: 'event', tags: ['person:Marcus'], createdAt: '2026-09-01T12:00:00Z', retentionStrength: 0.35 },
    ];

    expect(fsrsRetrievability(0, 10)).toBeCloseTo(1, 5);
    expect(fsrsRetrievability(90, 10)).toBeCloseTo(0.5, 5);

    const todayReport = computeOrbitDrift(memories, [], 0, now);
    const futureReport = computeOrbitDrift(memories, [], 60, now);

    const mayaToday = todayReport.byAnchor.get('person:Maya')!;
    const mayaFuture = futureReport.byAnchor.get('person:Maya')!;
    expect(mayaFuture.retrievability).toBeLessThan(mayaToday.retrievability);
    expect(mayaFuture.orbitalRadius).toBeGreaterThan(mayaToday.orbitalRadius);
    expect(mayaFuture.coldness).toBeGreaterThan(mayaToday.coldness);
    expect(mayaFuture.drifting).toBe(true);
    expect(todayReport.byAnchor.get('person:Marcus')!.drifting).toBe(true);
  });
});

describe('#5 Event-Locked "Time Capsule Stars" (AES-GCM-256)', () => {
  it('encrypts locally with AES-GCM and unlocks only when deterministic causal trigger matches', async () => {
    const secretNote = 'Breathe. Remember why you built Stara in the first place.';
    const sealed = await sealTimeCapsule({
      title: 'Before launch panic',
      message: secretNote,
      unlockMode: 'trigger',
      triggerPhrase: 'terrified launch',
    });

    expect(sealed.status).toBe('sealed');
    expect(sealed.ciphertext).not.toContain('Breathe');
    expect(sealed.ciphertext).not.toContain('Stara');
    expect(listTimeCapsules()).toHaveLength(1);

    // Non-matching turn keeps capsule sealed
    const miss = await evaluateTimeCapsules({ message: 'What should I make for dinner tonight?' });
    expect(miss).toHaveLength(0);
    expect(listTimeCapsules()[0].status).toBe('sealed');

    // Deterministic matching turn decrypts & unlocks
    const hit = await evaluateTimeCapsules({ message: 'I am honestly terrified before this launch tonight' });
    expect(hit).toHaveLength(1);
    expect(hit[0].title).toBe('Before launch panic');
    expect(hit[0].message).toBe(secretNote);
    expect(listTimeCapsules()[0].status).toBe('unlocked');
  });

  it('parses YYYY-MM-DD unlock dates at local midnight (no UTC off-by-one) and rejects impossible dates', async () => {
    await expect(
      sealTimeCapsule({
        title: 'Invalid date',
        message: 'Should never seal.',
        unlockMode: 'date',
        unlockDate: '2026-02-31',
      })
    ).rejects.toThrow('valid future unlock date');

    const sealed = await sealTimeCapsule({
      title: 'New Year Note',
      message: 'Keep building boldly.',
      unlockMode: 'date',
      unlockDate: '2027-01-15',
    });
    const localMidnight = new Date(2027, 0, 15).getTime();
    expect(sealed.label).toContain('15');
    expect(sealed.label).toContain('2027');

    // 1 ms before local midnight stays sealed
    const early = await evaluateTimeCapsules({ nowMs: localMidnight - 1 });
    expect(early).toHaveLength(0);

    // At local midnight unlocks cleanly
    const onTime = await evaluateTimeCapsules({ nowMs: localMidnight });
    expect(onTime).toHaveLength(1);
    expect(onTime[0].message).toBe('Keep building boldly.');
  });
});

describe('#1 Cryptographic "Proof-of-Care" Receipts (ECDSA P-256 + SHA-256)', () => {
  it('signs locally, encodes stateless #verify URL, verifies cleanly, and rejects tampering', async () => {
    const receipt = await createProofOfCare({
      memoryId: 'mem-care-001',
      claim: 'Remembered your cedar allergy before booking the cabin.',
      timestamp: '2025-03-14T18:22:00Z',
      prevChainRoot: '8f3a92b1c4d5e6f708192a3b4c5d6e7f',
      author: 'Sam',
    });

    const url = buildVerifyUrl(receipt, 'https://stara-companion.pages.dev/');
    expect(url).toContain('#verify=');

    const decoded = decodeProofFragment(url);
    expect(decoded).not.toBeNull();

    const verified = await verifyProofOfCare(url);
    expect(verified.valid).toBe(true);
    expect(verified.signatureValid).toBe(true);
    expect(verified.nodeHashValid).toBe(true);
    expect(verified.claimHashValid).toBe(true);

    // Tamper with claim -> cryptographic rejection!
    const tampered = structuredClone(receipt);
    tampered.payload.claim = 'Remembered your peanut allergy before booking the cabin.';
    const tamperedCheck = await verifyProofOfCare(tampered);
    expect(tamperedCheck.valid).toBe(false);
    expect(tamperedCheck.signatureValid).toBe(false);
  });
});

describe('#7 Floating Guardian Orb capability check', () => {
  it('reports false cleanly in Node/unsupported browsers without crashing', () => {
    expect(isGuardianOrbSupported()).toBe(false);
  });
});
