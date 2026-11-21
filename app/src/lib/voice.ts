// Memories are written for every AI that shares the store, so they say "The user …". The Companion
// shows them about the person instead, by the name they gave. Display only: the stored memory, and
// what a correction edits, stay exactly as written.
export function voice(text: string, name: string | null | undefined,verbatim=false): string {
  if(verbatim)return text;
  const who = name?.trim();
  if (!who || !text) return text;
  return text
    .replace(/\b[Tt]he user['’]s\b/g, `${who}’s`)
    .replace(/\b[Tt]he user\b/g, who);
}
type QuotedMemory={content:string;tags:string[];importBatch?:string};
export const isImported=(m:QuotedMemory|undefined)=>!!m&&(!!m.importBatch||m.tags.some(t=>t.startsWith('import:')));
export const memoryVoice=(m:QuotedMemory,name:string|null|undefined)=>voice(m.content,name,isImported(m));
