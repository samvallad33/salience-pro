// Zero-hardcode 1-tap "Living Demo Life" loader: fetches the public fictional-life-golden.json
// asset and commits it through the real Strata import_commit pipeline so first-time visitors
// experience instant 5-scene RSB Cinema within 5 seconds of landing.
import { owner } from '../desktop/runtime';
import { invoke } from './owner';
import type { ImportCheckpoint, ImportItem } from './import-types';

interface GoldenRecord {
  id?: string;
  originalId?: string;
  content?: string;
  text?: string;
  tags?: string[];
  source?: string;
  createdAt?: string;
  at?: string;
  nodeType?: string;
}

interface GoldenQuery {
  prompt?: string;
  expectedRecall?: string;
}

interface GoldenBundle {
  person?: string;
  records?: GoldenRecord[];
  queries?: GoldenQuery[];
  cases?: GoldenQuery[];
}

let savedPriorPrefs: { adult?: boolean; health?: boolean } | null = null;

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function sanitizeTag(raw: string): string | null {
  const idx = raw.indexOf(':');
  if (idx <= 0) return null;
  const ns = raw.slice(0, idx).toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const val = raw.slice(idx + 1).trim().replace(/\s+/g, '-');
  const clean = `${ns}:${val}`;
  return clean.length <= 80 && /^[a-z][a-z0-9_-]*:\S/.test(clean) ? clean : null;
}

export async function loadLivingDemoLife(): Promise<{
  saved: number;
  person: string;
  samplePrompts: string[];
}> {
  const res = await fetch('/test-data/fictional-life-golden.json');
  if (!res.ok) throw new Error('Demo universe data could not be loaded.');
  const bundle = (await res.json()) as GoldenBundle;
  const records = (bundle.records ?? []).filter(r => (r.content ?? r.text)?.trim());
  if (!records.length) throw new Error('Demo universe contained no memories.');

  if (!savedPriorPrefs) {
    try {
      const cur = await owner.prefs();
      savedPriorPrefs = { adult: cur.adult ?? undefined, health: cur.health ?? undefined };
    } catch {
      savedPriorPrefs = null;
    }
  }
  await owner.setPrefs({ adult: true, health: true });

  const jobId = 'demo-life-golden:run1';
  const items: ImportItem[] = [];
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const content = (rec.content ?? rec.text ?? '').trim().slice(0, 1800);
    const createdRaw = rec.createdAt ?? rec.at ?? null;
    const createdAt = createdRaw && Number.isFinite(Date.parse(createdRaw)) && Date.parse(createdRaw) <= Date.now() ? createdRaw : null;
    const tags = [...new Set((rec.tags ?? []).map(sanitizeTag).filter((t): t is string => Boolean(t)))].slice(0, 32);
    const key = await sha256Hex(`demo-life:${i}:${rec.originalId ?? rec.id ?? content}`);
    items.push({
      jobId,
      key,
      ordinal: i,
      keep: true,
      removed: 0,
      content,
      kind: rec.nodeType === 'event' || rec.nodeType === 'fact' || rec.nodeType === 'preference' ? rec.nodeType : 'note',
      tags,
      createdAt,
      source: (rec.source ?? 'Demo Life Journal').slice(0, 200),
      title: (bundle.person ?? 'Demo Life').slice(0, 200),
      originalId: rec.originalId ?? rec.id,
    });
  }

  let cursor = -1;
  let saved = 0;
  for (let offset = 0; offset < items.length; offset += 25) {
    const batch = items.slice(offset, offset + 25);
    const nextCursor = batch[batch.length - 1].ordinal;
    const r = await invoke<ImportCheckpoint>('import_commit', {
      request: {
        jobId,
        cursor,
        nextCursor,
        items: batch,
        tags: ['demo:living-life'],
        healthConsent: true,
      },
    });
    saved = r.saved;
    cursor = r.cursor;
  }

  const samplePrompts = (bundle.cases ?? bundle.queries ?? [])
    .filter(q => q.expectedRecall === 'gold' && typeof q.prompt === 'string' && q.prompt.trim().length > 10)
    .map(q => q.prompt!.trim())
    .slice(0, 4);

  return {
    saved,
    person: bundle.person ?? 'Alex',
    samplePrompts,
  };
}

export async function resetLivingDemoLife(): Promise<void> {
  await invoke('store_reset', { request: { ui: {} } });
  if (savedPriorPrefs) {
    await owner.setPrefs(savedPriorPrefs).catch(() => {});
    savedPriorPrefs = null;
  }
}
