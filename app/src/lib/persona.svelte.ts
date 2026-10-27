// Who is talking to whom. Vestige is the memory; Stara is the companion the person talks with,
// and both names are the person's to change. Kept on this Mac only (a per-person convenience,
// never sent anywhere except into the person's own turn).
const KEY = 'vestige.persona.v1';

// oriented: the first-run notes (the heart, Your universe, Talk) were shown once and closed.
type Persona = { companion: string; user: string | null; onboarded: boolean; oriented: boolean };

function read(): Persona {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Persona> | null;
    if (v && typeof v === 'object') {
      return {
        companion: typeof v.companion === 'string' && v.companion.trim() ? v.companion.trim().slice(0, 40) : 'Stara',
        user: typeof v.user === 'string' && v.user.trim() ? v.user.trim().slice(0, 40) : null,
        onboarded: v.onboarded === true,
        oriented: v.oriented === true,
      };
    }
  } catch { /* private window or blocked storage: start fresh */ }
  return { companion: 'Stara', user: null, onboarded: false, oriented: false };
}

export const persona = $state<Persona>(read());

export function savePersona(next: Partial<Persona>) {
  if (next.companion !== undefined) persona.companion = next.companion.trim().slice(0, 40) || 'Stara';
  if (next.user !== undefined) persona.user = next.user?.trim().slice(0, 40) || null;
  if (next.onboarded !== undefined) persona.onboarded = next.onboarded;
  if (next.oriented !== undefined) persona.oriented = next.oriented;
  try { localStorage.setItem(KEY, JSON.stringify(persona)); } catch { /* per-viewer convenience only */ }
}
