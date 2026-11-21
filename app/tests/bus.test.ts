import {describe,expect,it} from 'vitest';
import {emit,on,takeSection,takeCompose,cache,supersede,activeMemories,memories,isTalkSave} from '../src/lib/mind/bus';
import type {OwnerMemory} from '../src/lib/desktop/runtime';

// Talk's saves and Stara's own writes (the link behind a raise she picked, her filings) are never
// "another AI": their raises play as Talk's, with no "<source>'s save brought back" line.
describe('whose save it was',()=>{
 const mem=(id:string,tags:string[],source:string):OwnerMemory=>({id,content:id,nodeType:'note',tags,createdAt:'2026-10-27T17:04:13Z',retentionStrength:1,source});
 it('counts Talk saves, Stara’s links and her filings as Talk’s, and another AI’s save as theirs',()=>{
  cache([mem('t1',['companion','symbol:rsb-1'],'companion'),mem('l1',['companion-link','symbol:rsb-1'],'Vestige companion link'),
   mem('f1',['companion-filing','applies:animal-unwell'],'companion'),mem('o1',['person:Maya'],'Claude Desktop')]);
  expect(['t1','l1','f1','o1'].map(isTalkSave)).toEqual([true,true,true,false]);
 });
 it('keeps corrected wording out of Explore while preserving the old receipt lookup',()=>{
  cache([mem('version-old',['person:Maya'],'Stara'),mem('version-new',['person:Maya'],'Stara')]);
  supersede('version-old','version-new');
  expect(activeMemories().some(m=>m.id==='version-old')).toBe(false);
  expect(activeMemories().some(m=>m.id==='version-new')).toBe(true);
  expect(memories.get('version-old')).toMatchObject({content:'version-old',supersededBy:'version-new'});
 });
});

// The menu talks to Talk and the overview only through the bus. A request made while the
// receiving room is still opening must not be lost, and must be handed over exactly once.
describe('the menu’s requests on the bus',()=>{
 it('holds a section asked for before the overview opens, then hands it over once',()=>{
  emit('section','ais');
  expect(takeSection()).toBe('ais');
  expect(takeSection()).toBeNull();
 });
 it('delivers to a room that is open, and holds nothing back',()=>{
  const got:string[]=[];
  const off=on('section',s=>got.push(s));
  emit('section','who');
  off();
  expect(got).toEqual(['who']);
  expect(takeSection()).toBeNull();
 });
 it('carries new chat, off the record and choose to whoever listens',()=>{
  const seen:unknown[]=[];
  const offs=[on('newChat',v=>seen.push(['new',v])),on('offRecord',v=>seen.push(['off',v])),on('choose',v=>seen.push(['choose',v]))];
  emit('newChat',true);emit('offRecord',true);emit('offRecord',false);emit('choose',true);
  offs.forEach(off=>off());
  expect(seen).toEqual([['new',true],['off',true],['off',false],['choose',true]]);
 });
 it('drops menu actions nobody is listening for, but keeps a waiting compose',()=>{
  emit('newChat',true);
  emit('compose','What do you remember about Maya?');
  expect(takeCompose()).toBe('What do you remember about Maya?');
  expect(takeCompose()).toBeNull();
 });
});
