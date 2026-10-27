import {describe,expect,it} from 'vitest';
import {emit,on,takeSection,takeCompose} from '../src/lib/mind/bus';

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
