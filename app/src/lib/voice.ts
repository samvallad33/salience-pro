// Memories are written for every AI that shares the store, so they say "The user …". The Companion
// shows them about the person instead, by the name they gave. Display only: the stored memory, and
// what a correction edits, stay exactly as written.
export function voice(text: string, name: string | null | undefined): string {
  const who = name?.trim();
  if (!who || !text) return text;
  return text
    .replace(/\b[Tt]he user['’]s\b/g, `${who}’s`)
    .replace(/\b[Tt]he user\b/g, who);
}
