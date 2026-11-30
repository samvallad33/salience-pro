// One palette for the field, the chat and What came back. Gold means one thing
// (the past came back) and teal one thing (another AI), so no kind of memory
// wears either at rest.
export const KIND_COLOR: Record<string, string> = {
  note: '#d9d4ff',
  fact: '#6cb8ff',
  event: '#5ce0a0',
  decision: '#ff8fc8',
  correction: '#ff5c6c',
  pattern: '#b48cff',
};
export const GOLD = '#e8b86d';
export const GOLD_SOFT = '#c9964c';
export const TEAL = '#6ff3d6';
export const VIOLET = '#b48cff';
export const ROSE = '#e882b4';

export const GOLD_HDR: [number, number, number] = [0.64, 0.42, 0.16];
export const GENTLE_HDR: [number, number, number] = [0.68, 0.36, 0.46];
export const HEADSUP_HDR: [number, number, number] = [0.72, 0.32, 0.20];

export const kindColor = (type: string): string => KIND_COLOR[type] ?? '#9aa4c4';

export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Tags that make a save personal: Backfill fires on these. */
export const PERSONAL = ['allergy:', 'health:', 'condition:', 'medication:', 'diet:', 'preference:'];
export const isPersonal = (tags: readonly string[]) => tags.some(t => PERSONAL.some(p => t.startsWith(p)));
