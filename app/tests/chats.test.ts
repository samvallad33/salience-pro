import { describe, expect, it } from 'vitest';
import { blank, grouped, load, prune, save, saveManagement, savedChat, search, titleOf, transcript, type Library } from '../src/lib/chats';

type L = { role: string; text: string };

function memoryStorage(seed: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(seed));
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k); },
    setItem: (k: string, v: string) => { m.set(k, v); },
  };
}

describe('chat history', () => {
  it('can rename and pin old chats while saving is off without persisting new words or a new chat',()=>{
    const storage=memoryStorage(),old={...blank<L>(1),lines:[{role:'user',text:'Already saved.'}]};
    save({current:old.id,chats:[old]},storage);
    const continued={...old,title:'Renamed',named:true,pinned:true,lines:[...old.lines,{role:'user',text:'Never save this continuation.'}]};
    const unsaved={...blank<L>(2),lines:[{role:'user',text:'Never save this new chat.'}]};
    saveManagement({current:unsaved.id,chats:[unsaved,continued]},false,undefined,storage);
    const reopened=load<L>(storage);
    expect(reopened.chats).toHaveLength(1);expect(reopened.chats[0]).toMatchObject({title:'Renamed',pinned:true});
    expect(reopened.chats[0].lines).toEqual(old.lines);
    expect(JSON.stringify(reopened)).not.toContain('Never save');
  });
  it('deletes and restores only the previously saved snapshot when saving is off',()=>{
    const storage=memoryStorage(),old={...blank<L>(1),lines:[{role:'user',text:'Already saved.'}]};
    save({current:old.id,chats:[old]},storage);
    const snapshot=savedChat<L>(old.id,storage)!;
    const unsaved={...blank<L>(2),lines:[{role:'user',text:'Unsaved.'}]};
    saveManagement({current:unsaved.id,chats:[unsaved]},false,undefined,storage);
    expect(savedChat(old.id,storage)).toBeNull();
    const continued={...old,lines:[...old.lines,{role:'user',text:'Never save this continuation.'}]};
    saveManagement({current:old.id,chats:[continued,unsaved]},false,snapshot,storage);
    expect(load<L>(storage).chats).toHaveLength(1);
    expect(load<L>(storage).chats[0].lines).toEqual(old.lines);
  });
  it('does not leak the first unsaved message through an automatic chat title',()=>{
    const storage=memoryStorage(),old=blank<L>(1);
    save({current:old.id,chats:[old]},storage);
    const continued={...old,title:'Private unsaved message',pinned:true,lines:[{role:'user',text:'Private unsaved message'}]};
    saveManagement({current:old.id,chats:[continued]},false,undefined,storage);
    expect(load<L>(storage).chats[0]).toMatchObject({title:'New chat',lines:[],pinned:true});
  });
  it('moves the old single thread in as the first chat, titled by what you said', () => {
    const old = [{ role: 'user', text: 'Diego just found out he has asthma' }, { role: 'assistant', text: 'I am sorry to hear that.' }];
    const lib = load<L>(memoryStorage({ 'vestige.talk.v1': JSON.stringify(old) }), 1000);
    expect(lib.chats).toHaveLength(1);
    expect(lib.chats[0].lines).toEqual(old);
    expect(lib.chats[0].title).toBe('Diego just found out he has asthma');
    expect(lib.current).toBe(lib.chats[0].id);
  });

  it('starts empty with one new chat when nothing was kept', () => {
    const lib = load<L>(memoryStorage(), 1000);
    expect(lib.chats).toHaveLength(1);
    expect(lib.chats[0].title).toBe('New chat');
  });

  it('keeps chats across a save and a load, and drops empty ones that are not open', () => {
    const storage = memoryStorage();
    const a = { ...blank<L>(1), lines: [{ role: 'user', text: 'hello' }], updatedAt: 5 };
    const b = blank<L>(2);
    const c = blank<L>(3);
    save({ current: c.id, chats: [a, b, c] }, storage);
    const back = load<L>(storage);
    expect(back.chats.map(x => x.id).sort()).toEqual([a.id, c.id].sort());
    expect(back.current).toBe(c.id);
  });

  it('titles a long first message to 60 characters', () => {
    expect(titleOf([{ role: 'user', text: 'x'.repeat(100) }])).toHaveLength(60);
    expect(titleOf([{ role: 'assistant', text: 'hi' }])).toBe('New chat');
  });

  it('groups by recency with pinned first', () => {
    const now = new Date('2026-10-25T20:00:00').getTime();
    const DAY = 86_400_000;
    const mk = (t: number, pinned = false): ReturnType<typeof blank<L>> => ({ ...blank<L>(t), updatedAt: t, pinned, lines: [{ role: 'user', text: String(t) }] });
    const groups = grouped([mk(now - 1000), mk(now - DAY), mk(now - 3 * DAY), mk(now - 20 * DAY), mk(now - 90 * DAY), mk(now - 5 * DAY, true)], now);
    expect(groups.map(g => g.label).slice(0, 5)).toEqual(['Pinned', 'Today', 'Yesterday', 'Previous 7 days', 'Previous 30 days']);
  });

  it('finds chats by title or by words said in them, and copies one as text', () => {
    const a = { ...blank<L>(1), title: 'Maya', lines: [{ role: 'user', text: 'peanut allergy' }, { role: 'assistant', text: 'noted' }] };
    const b = { ...blank<L>(2), title: 'Work', lines: [{ role: 'user', text: 'deadline' }] };
    expect(search([a, b], 'PEANUT').map(c => c.title)).toEqual(['Maya']);
    expect(search([a, b], '').length).toBe(2);
    expect(transcript(a, 'Sam', 'Stara')).toContain('Sam: peanut allergy\n\nStara: noted');
  });

  it('never keeps more than the newest 200 chats besides pinned and the open one', () => {
    const chats = Array.from({ length: 230 }, (_, i) => ({ ...blank<L>(i), updatedAt: i, lines: [{ role: 'user', text: 'x' }] }));
    const lib: Library<L> = { current: chats[0].id, chats };
    const kept = prune(lib);
    expect(kept.chats.length).toBe(201);
    expect(kept.chats.some(c => c.id === chats[0].id)).toBe(true);
  });
});
