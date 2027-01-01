// How the person wants Stara to be with them, and how the app behaves, chosen in Settings and
// kept on this Mac. Tone, length and the topics never to raise go into every turn; keepChats
// decides whether conversations are kept on this Mac at all. Notifications live in Rust (prefs.json).
const KEY = 'vestige.prefs.v1';

export type Tone = 'warm' | 'calm' | 'playful' | 'direct';
export type Length = 'short' | 'balanced' | 'detailed';
export type Pushback = 'gentle' | 'balanced' | 'direct';
type Prefs = { tone: Tone; length: Length; pushback: Pushback; avoid: string[]; keepChats: boolean; askFollowUp: boolean; customInstructions: string };

export const DEFAULT_PERSONALITY_SUMMARY = 'Direct, warm, and human. Talks like a close friend who actually remembers, with zero therapy-speak or bot filler.';

const TONES: Tone[] = ['warm', 'calm', 'playful', 'direct'];
const LENGTHS: Length[] = ['short', 'balanced', 'detailed'];
const PUSHBACKS: Pushback[] = ['gentle', 'balanced', 'direct'];

function read(): Prefs {
  const base: Prefs = { tone: 'warm', length: 'balanced', pushback: 'balanced', avoid: [], keepChats: true, askFollowUp: true, customInstructions: '' };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Prefs> | null;
    if (v && typeof v === 'object') {
      return {
        tone: TONES.includes(v.tone as Tone) ? (v.tone as Tone) : base.tone,
        length: LENGTHS.includes(v.length as Length) ? (v.length as Length) : base.length,
        pushback: PUSHBACKS.includes(v.pushback as Pushback) ? (v.pushback as Pushback) : base.pushback,
        avoid: Array.isArray(v.avoid) ? v.avoid.filter((t): t is string => typeof t === 'string' && !!t.trim()).map(t => t.trim().slice(0, 60)).slice(0, 12) : [],
        keepChats: v.keepChats !== false,
        askFollowUp: v.askFollowUp !== false,
        customInstructions: typeof v.customInstructions === 'string' ? v.customInstructions.trim().slice(0, 1200) : '',
      };
    }
  } catch { /* private window or blocked storage: the defaults */ }
  return base;
}

export const prefs = $state<Prefs>(read());

export function savePrefs(next: Partial<Prefs>) {
  if (next.tone && TONES.includes(next.tone)) prefs.tone = next.tone;
  if (next.length && LENGTHS.includes(next.length)) prefs.length = next.length;
  if (next.pushback && PUSHBACKS.includes(next.pushback)) prefs.pushback = next.pushback;
  if (next.avoid) prefs.avoid = next.avoid.map(t => t.trim().slice(0, 60)).filter(Boolean).slice(0, 12);
  if (next.keepChats !== undefined) prefs.keepChats = next.keepChats;
  if (next.askFollowUp !== undefined) prefs.askFollowUp = next.askFollowUp;
  if (next.customInstructions !== undefined) prefs.customInstructions = next.customInstructions.trim().slice(0, 1200);
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* per-viewer convenience only */ }
}

/** What goes into each turn, so the reply follows what the person chose. */
export const style = () => ({
  tone: prefs.tone === 'warm' ? undefined : prefs.tone,
  length: prefs.length === 'balanced' ? undefined : prefs.length,
  ...(prefs.pushback === 'balanced' ? {} : { pushback: prefs.pushback }),
  avoid: prefs.avoid,
  ...(prefs.askFollowUp ? {} : { askFollowUp: false }),
  ...(prefs.customInstructions ? { customInstructions: prefs.customInstructions } : {}),
});
