// Causal Studio Engine:
//   #4  Counterfactual "What If?" Ripple Map (BFS over outbound Strata causal edges)
//   #9  3D "Belief Evolution Tree" (Immutable supersedes DAG lineage walk + spline coordinates)
//   #10 Silent "Orbit Drift" Seismograph (Physical FSRS-6 retrievability -> orbital radius + violet shift)
import type { OwnerMemory } from './desktop/runtime';
import { identities, type Change } from './rsb';
import { moment, nameOf, kindOf } from './universe';

export type CausalEdge = {
  from: string;
  to: string;
  kind: 'rsb' | 'supersedes' | 'entity';
  label: string;
};

export type CounterfactualRipple = {
  originId: string;
  affectedIds: Set<string>;
  hops: Map<string, number>;
  edges: CausalEdge[];
  affectedEntities: string[];
  directCount: number;
  downstreamCount: number;
};

export type BeliefNode = {
  memory: OwnerMemory;
  versionIndex: number;
  timestampMs: number;
  yearLabel: string;
  dateLabel: string;
  catalyst?: string;
  isCurrent: boolean;
  /** Normalized 3D spline coords in [-1, 1] for canvas/WebGL rendering. */
  x: number;
  y: number;
  z: number;
};

export type BeliefTree = {
  id: string;
  topic: string;
  entityTag: string | null;
  verifiedSupersession: boolean;
  nodes: BeliefNode[];
  spanLabel: string;
};

export type OrbitDriftNode = {
  id: string;
  stabilityDays: number;
  elapsedDays: number;
  retrievability: number;
  /** Normalized orbital radius multiplier: 0.30 (warm core) -> 0.96 (cold outer rim). */
  orbitalRadius: number;
  /** 0 = warm gold/rose near Heart, 1 = cold twilight violet on outer rim. */
  coldness: number;
  drifting: boolean;
};

export type AnchorDrift = {
  tag: string;
  name: string;
  kind: 'person' | 'place' | 'thing' | 'topic';
  count: number;
  retrievability: number;
  daysSinceActive: number;
  orbitalRadius: number;
  coldness: number;
  drifting: boolean;
  mostRecentId: string | null;
};

export type OrbitDriftReport = {
  offsetDays: number;
  byMemory: Map<string, OrbitDriftNode>;
  byAnchor: Map<string, AnchorDrift>;
  driftingAnchors: AnchorDrift[];
};

const DAY_MS = 86_400_000;

function memoryTimeMs(m: OwnerMemory): number {
  return moment(m) ?? Date.parse(m.createdAt) ?? Date.now();
}

/**
 * #4 Counterfactual "What If?" Ripple Map
 * Builds outbound causal edges from Strata's recorded graph (RSB receipts, supersedes chains,
 * and forward-in-time shared exact identity nodes) and runs BFS from `originId`.
 */
export function computeCounterfactualRipple(
  originId: string,
  memories: readonly OwnerMemory[],
  changes: readonly Change[],
  maxDepth = 4
): CounterfactualRipple {
  const byId = new Map<string, OwnerMemory>();
  for (const m of memories) byId.set(m.id, m);

  const origin = byId.get(originId);
  const affectedIds = new Set<string>();
  const hops = new Map<string, number>();
  const edges: CausalEdge[] = [];

  if (!origin) {
    return { originId, affectedIds, hops, edges, affectedEntities: [], directCount: 0, downstreamCount: 0 };
  }

  // Build adjacency list of directed outbound causal edges.
  const out = new Map<string, CausalEdge[]>();
  const addEdge = (from: string, to: string, kind: CausalEdge['kind'], label: string) => {
    if (from === to || !byId.has(from) || !byId.has(to)) return;
    const list = out.get(from) ?? [];
    if (list.some(e => e.to === to && e.kind === kind)) return;
    list.push({ from, to, kind, label });
    out.set(from, list);
  };

  // 1. Explicit RSB causal receipts (both trigger -> recalled and recalled -> later trigger).
  for (const c of changes) {
    if (c.direction === 'undo') continue;
    const label = c.entity ? nameOf(c.entity) : 'salience';
    if (byId.has(c.triggerId) && byId.has(c.memoryId)) {
      const tTrigger = memoryTimeMs(byId.get(c.triggerId)!);
      const tMem = memoryTimeMs(byId.get(c.memoryId)!);
      if (tMem <= tTrigger) {
        // Older memory influenced the newer trigger moment, AND removing trigger undoes its RSB raise.
        addEdge(c.memoryId, c.triggerId, 'rsb', label);
        addEdge(c.triggerId, c.memoryId, 'rsb', label);
      } else {
        addEdge(c.triggerId, c.memoryId, 'rsb', label);
      }
    }
  }

  // 2. Immutable supersedes edges (older version -> newer version).
  for (const m of memories) {
    if (m.supersededBy && byId.has(m.supersededBy)) {
      addEdge(m.id, m.supersededBy, 'supersedes', 'evolved belief');
    }
    const sup = (m as OwnerMemory & { supersedes?: string }).supersedes;
    if (sup && byId.has(sup)) {
      addEdge(sup, m.id, 'supersedes', 'evolved belief');
    }
  }

  // 3. Forward-in-time exact identity edges (person:, place:, project:, pet:, topic:).
  const byEntity = new Map<string, OwnerMemory[]>();
  for (const m of memories) {
    for (const tag of identities(m.tags)) {
      const bucket = byEntity.get(tag) ?? [];
      bucket.push(m);
      byEntity.set(tag, bucket);
    }
  }
  for (const [tag, list] of byEntity) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => memoryTimeMs(a) - memoryTimeMs(b) || a.id.localeCompare(b.id));
    const label = nameOf(tag);
    // Connect each node forward to subsequent memories sharing this exact identity.
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      for (let j = i + 1; j < Math.min(sorted.length, i + 5); j++) {
        addEdge(a.id, sorted[j].id, 'entity', label);
      }
    }
  }

  // BFS traversal from originId
  const queue: { id: string; depth: number }[] = [{ id: originId, depth: 0 }];
  const visited = new Set<string>([originId]);
  hops.set(originId, 0);

  while (queue.length) {
    const cur = queue.shift()!;
    if (cur.depth >= maxDepth) continue;
    const nextEdges = out.get(cur.id) ?? [];
    for (const edge of nextEdges) {
      if (!visited.has(edge.to)) {
        visited.add(edge.to);
        affectedIds.add(edge.to);
        hops.set(edge.to, cur.depth + 1);
        edges.push(edge);
        queue.push({ id: edge.to, depth: cur.depth + 1 });
      }
    }
  }

  const entityCounts = new Map<string, number>();
  for (const id of affectedIds) {
    const m = byId.get(id);
    if (!m) continue;
    for (const tag of identities(m.tags)) {
      entityCounts.set(tag, (entityCounts.get(tag) ?? 0) + 1);
    }
  }
  const affectedEntities = [...entityCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => nameOf(t))
    .slice(0, 6);

  let directCount = 0;
  for (const [id, d] of hops) {
    if (id !== originId && d === 1) directCount++;
  }

  return {
    originId,
    affectedIds,
    hops,
    edges,
    affectedEntities,
    directCount,
    downstreamCount: affectedIds.size,
  };
}

/**
 * #9 3D "Belief Evolution Tree"
 * Walks Strata's immutable `supersedes` / `supersededBy` DAG chains (oldest -> newest),
 * plus chronological evolution trajectories for multi-memory topics/entities so users
 * can watch their own mind evolve across time.
 */
export function buildBeliefEvolutionTrees(
  allMemoriesWithHistory: readonly OwnerMemory[],
  changes: readonly Change[] = []
): BeliefTree[] {
  const byId = new Map<string, OwnerMemory>();
  for (const m of allMemoriesWithHistory) byId.set(m.id, m);

  // Build parent -> child map from supersedes / supersededBy links
  const nextOf = new Map<string, string>();
  const prevOf = new Map<string, string>();
  for (const m of allMemoriesWithHistory) {
    const sup = (m as OwnerMemory & { supersedes?: string }).supersedes;
    if (sup && byId.has(sup)) {
      nextOf.set(sup, m.id);
      prevOf.set(m.id, sup);
    }
    if (m.supersededBy && byId.has(m.supersededBy)) {
      nextOf.set(m.id, m.supersededBy);
      prevOf.set(m.supersededBy, m.id);
    }
  }

  // Catalyst lookup from RSB receipts (what trigger caused a memory to resurface/evolve)
  const catalystFor = new Map<string, string>();
  for (const c of changes) {
    if (c.direction === 'raise' && c.triggerId && byId.has(c.triggerId)) {
      const trig = byId.get(c.triggerId)!;
      if (!catalystFor.has(c.memoryId)) {
        catalystFor.set(c.memoryId, trig.content.slice(0, 96));
      }
    }
  }

  const trees: BeliefTree[] = [];
  const usedInVerified = new Set<string>();

  const toTreeNodes = (chain: OwnerMemory[]): BeliefNode[] => {
    const n = chain.length;
    return chain.map((m, i) => {
      const ts = memoryTimeMs(m);
      const d = new Date(ts);
      const u = n <= 1 ? 0.5 : i / (n - 1);
      // Graceful ascending 3D helix-spline curve across [-0.85, +0.85]
      const x = -0.82 + u * 1.64;
      const y = 0.55 - u * 1.1 + Math.sin(u * Math.PI * 1.5) * 0.14;
      const z = Math.cos(u * Math.PI * 1.6) * 0.45;
      return {
        memory: m,
        versionIndex: i + 1,
        timestampMs: ts,
        yearLabel: String(d.getFullYear()),
        dateLabel: d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }),
        catalyst: catalystFor.get(m.id),
        isCurrent: i === n - 1 && !m.supersededBy,
        x,
        y,
        z,
      };
    });
  };

  // 1. Walk true immutable supersedes chains first!
  for (const m of allMemoriesWithHistory) {
    if (prevOf.has(m.id) || !nextOf.has(m.id)) continue;
    const chain: OwnerMemory[] = [];
    const seen = new Set<string>();
    let cur: OwnerMemory | undefined = m;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      usedInVerified.add(cur.id);
      chain.push(cur);
      const nxt = nextOf.get(cur.id);
      cur = nxt ? byId.get(nxt) : undefined;
    }
    if (chain.length < 2) continue;
    const latest = chain[chain.length - 1];
    const entityTag = identities(latest.tags)[0] ?? identities(chain[0].tags)[0] ?? null;
    const topic = entityTag ? nameOf(entityTag) : latest.content.slice(0, 34).trim();
    const nodes = toTreeNodes(chain);
    const spanLabel = nodes[0].yearLabel === nodes[nodes.length - 1].yearLabel
      ? `${nodes[0].dateLabel} → ${nodes[nodes.length - 1].dateLabel}`
      : `${nodes[0].yearLabel} → ${nodes[nodes.length - 1].yearLabel}`;
    trees.push({
      id: `tree-sup-${chain[0].id}`,
      topic,
      entityTag,
      verifiedSupersession: true,
      nodes,
      spanLabel,
    });
  }

  // 2. Also surface multi-moment chronological belief trajectories per exact identity/topic
  //    (preference/fact/decision evolution over time) so users see growth even before manual edits.
  const active = allMemoriesWithHistory.filter(m => !m.supersededBy && !m.importInvalidated);
  const byTag = new Map<string, OwnerMemory[]>();
  for (const m of active) {
    if (usedInVerified.has(m.id)) continue;
    for (const tag of identities(m.tags)) {
      const list = byTag.get(tag) ?? [];
      list.push(m);
      byTag.set(tag, list);
    }
  }
  const extraTrees: BeliefTree[] = [];
  for (const [tag, list] of byTag) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => memoryTimeMs(a) - memoryTimeMs(b) || a.id.localeCompare(b.id)).slice(-6);
    const nodes = toTreeNodes(sorted);
    const spanLabel = nodes[0].yearLabel === nodes[nodes.length - 1].yearLabel
      ? `${nodes[0].dateLabel} → ${nodes[nodes.length - 1].dateLabel}`
      : `${nodes[0].yearLabel} → ${nodes[nodes.length - 1].yearLabel}`;
    extraTrees.push({
      id: `tree-arc-${tag}`,
      topic: nameOf(tag),
      entityTag: tag,
      verifiedSupersession: false,
      nodes,
      spanLabel,
    });
  }
  extraTrees.sort((a, b) => b.nodes.length - a.nodes.length);

  return [...trees, ...extraTrees.slice(0, 8)];
}

/**
 * FSRS-6 power-law retrievability curve: R(t, S) = (1 + t / (9 * S))^-1
 * Returns a value in (0, 1] where 1.0 = freshly recalled at the Heart, 0.2 = cold outer rim.
 */
export function fsrsRetrievability(elapsedDays: number, stabilityDays: number): number {
  const t = Math.max(0, elapsedDays);
  const s = Math.max(0.5, stabilityDays);
  return 1 / (1 + t / (9 * s));
}

/**
 * #10 Silent "Orbit Drift" Seismograph
 * Maps live FSRS-6 retrievability R(t + offsetDays) directly to orbital radius & twilight violet shift.
 * Supports a "+0d .. +180d" time-scrub slider to preview future neglect before a drift happens.
 */
export function computeOrbitDrift(
  memories: readonly OwnerMemory[],
  changes: readonly Change[],
  offsetDays = 0,
  nowMs = Date.now()
): OrbitDriftReport {
  const boostCount = new Map<string, number>();
  const lastTouch = new Map<string, number>();
  for (const c of changes) {
    if (c.direction === 'raise') {
      boostCount.set(c.memoryId, (boostCount.get(c.memoryId) ?? 0) + 1);
      if (c.at && c.at > (lastTouch.get(c.memoryId) ?? 0)) {
        lastTouch.set(c.memoryId, c.at);
      }
    }
  }

  const byMemory = new Map<string, OrbitDriftNode>();
  const anchorBuckets = new Map<string, { mems: OwnerMemory[]; nodes: OrbitDriftNode[] }>();

  for (const m of memories) {
    if (m.supersededBy || m.importInvalidated) continue;
    const baseMs = Math.max(memoryTimeMs(m), lastTouch.get(m.id) ?? 0);
    const ageDays = Math.max(0, (nowMs - baseMs) / DAY_MS);
    const elapsedDays = ageDays + Math.max(0, offsetDays);
    const ret = typeof m.retentionStrength === 'number' && Number.isFinite(m.retentionStrength) ? m.retentionStrength : 0.72;
    const raises = boostCount.get(m.id) ?? 0;
    const stabilityDays = Math.max(3, ret * 18 * (1 + 0.55 * raises));
    const retrievability = fsrsRetrievability(elapsedDays, stabilityDays);
    const coldness = Math.min(1, Math.max(0, (1 - retrievability) * 1.45));
    const orbitalRadius = Math.min(0.97, 0.30 + coldness * 0.66);
    const drifting = elapsedDays >= 45 || retrievability < 0.62;

    const node: OrbitDriftNode = {
      id: m.id,
      stabilityDays,
      elapsedDays,
      retrievability,
      orbitalRadius,
      coldness,
      drifting,
    };
    byMemory.set(m.id, node);

    for (const tag of new Set(identities(m.tags))) {
      const bucket = anchorBuckets.get(tag) ?? { mems: [], nodes: [] };
      bucket.mems.push(m);
      bucket.nodes.push(node);
      anchorBuckets.set(tag, bucket);
    }
  }

  const byAnchor = new Map<string, AnchorDrift>();
  for (const [tag, { mems, nodes }] of anchorBuckets) {
    // An anchor's warmth is led by its freshest/strongest active memory.
    let bestR = 0;
    let minElapsed = Infinity;
    let freshestId: string | null = null;
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].retrievability >= bestR) {
        bestR = nodes[i].retrievability;
        freshestId = mems[i].id;
      }
      if (nodes[i].elapsedDays < minElapsed) minElapsed = nodes[i].elapsedDays;
    }
    const coldness = Math.min(1, Math.max(0, (1 - bestR) * 1.55));
    const orbitalRadius = Math.min(0.96, 0.34 + coldness * 0.60);
    const drifting = minElapsed >= 45 || bestR < 0.64;

    byAnchor.set(tag, {
      tag,
      name: nameOf(tag),
      kind: kindOf(tag),
      count: mems.length,
      retrievability: bestR,
      daysSinceActive: Math.round(minElapsed),
      orbitalRadius,
      coldness,
      drifting,
      mostRecentId: freshestId,
    });
  }

  const driftingAnchors = [...byAnchor.values()]
    .filter(a => a.drifting)
    .sort((a, b) => a.retrievability - b.retrievability || b.daysSinceActive - a.daysSinceActive);

  return { offsetDays, byMemory, byAnchor, driftingAnchors };
}
