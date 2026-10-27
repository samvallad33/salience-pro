import {describe,expect,it} from 'vitest';
import {zipSync,strToU8} from 'fflate';
import {parseQuickStart,conversationsFrom,readArchive,passageOf,steps,scrub,day,ArchiveError} from '../src/lib/import';

// Bringing memories home runs on this Mac: the paste and the archive are read here, credentials
// never travel, abandoned ChatGPT branches are not history, and dates are never invented.
const gpt=[{
 id:'c1',title:'Tessa birthday',create_time:1623456000,current_node:'m4',
 mapping:{
  root:{message:null,parent:null},
  m1:{message:{author:{role:'user'},content:{content_type:'text',parts:['Took Tessa to the planetarium, she loved the blue star map']},create_time:1623456000},parent:'root'},
  m2:{message:{author:{role:'assistant'},content:{parts:['That sounds lovely']}},parent:'m1'},
  abandoned:{message:{author:{role:'user'},content:{parts:['an edit I threw away']}},parent:'m2'},
  m3:{message:{author:{role:'user'},content:{parts:['She wants a telescope next']}},parent:'m2'},
  m4:{message:{author:{role:'assistant'},content:{parts:['Nice']}},parent:'m3'},
 },
}];
const claude=[{uuid:'u1',name:'Dinner',created_at:'2024-03-02T18:00:00Z',chat_messages:[
 {sender:'human',text:'Maya reacted to peanuts at dinner',created_at:'2024-03-02T18:00:00Z'},
 {sender:'assistant',text:'I am sorry to hear that'},
 {sender:'human',text:'',content:[{type:'text',text:'She carries an EpiPen now'}]},
]}];

describe('Quick Start paste',()=>{
 it('reads the prompt’s date | kind | memory lines and keeps unknown dates unknown',()=>{
  const {passages}=parseQuickStart('2021-06-12 | event | Took Tessa to the planetarium\n[date unknown] | preference | Likes short answers\nThat is the complete list.','ChatGPT');
  expect(passages).toHaveLength(2);
  expect(passages[0]).toMatchObject({text:'Took Tessa to the planetarium',date:'2021-06-12',kind:'event',source:'pasted from ChatGPT'});
  expect(passages[1].date).toBeUndefined();
  expect(passages[0].key).toBe(parseQuickStart('2021-06-12 | event | Took Tessa to the planetarium').passages[0].key);
 });
 it('accepts plain bullet lists too',()=>{
  expect(parseQuickStart('- Maya is allergic to peanuts\n* Omar loves sushi').passages.map(p=>p.text)).toEqual(['Maya is allergic to peanuts','Omar loves sushi']);
 });
 it('removes credentials before anything is read',()=>{
  const {passages,removed}=parseQuickStart('My key is sk-ant-abcdefghijklmnop1234 for work\npassword: hunter2 at home');
  expect(removed).toBe(2);
  expect(passages.map(p=>p.text).join(' ')).not.toMatch(/sk-ant|hunter2/);
 });
 it('never invents or accepts a future date',()=>{
  expect(day('2999-01-01')).toBeUndefined();
  expect(day(1623456000)).toBe('2021-06-12');
  expect(parseQuickStart('2999-01-01 | event | A trip').passages[0].date).toBeUndefined();
 });
});

describe('Deep Import',()=>{
 it('follows only the ChatGPT branch that happened',()=>{
  const [c]=conversationsFrom(gpt)!;
  expect(c).toMatchObject({key:'chatgpt:c1',title:'Tessa birthday',date:'2021-06-12',source:'ChatGPT'});
  expect(c.said).toEqual(['Took Tessa to the planetarium, she loved the blue star map','She wants a telescope next']);
 });
 it('reads Claude’s human turns, from text or content blocks',()=>{
  const [c]=conversationsFrom(claude)!;
  expect(c).toMatchObject({key:'claude:u1',date:'2024-03-02',source:'Claude'});
  expect(c.said).toEqual(['Maya reacted to peanuts at dinner','She carries an EpiPen now']);
 });
 it('opens the export ZIP as downloaded, newest first, without duplicates',async()=>{
  const zip=zipSync({'chat.html':strToU8('<html>'),'conversations.json':strToU8(JSON.stringify([...gpt,...gpt]))});
  const file=new File([zip],'export.zip');
  const found=await readArchive(file);
  expect(found).toHaveLength(1);
  expect(found[0].key).toBe('chatgpt:c1');
 });
 it('says plainly when an archive is not one it can read',async()=>{
  const zip=zipSync({'notes.txt':strToU8('hi')});
  await expect(readArchive(new File([zip],'x.zip'))).rejects.toBeInstanceOf(ArchiveError);
  await expect(readArchive(new File([strToU8('{"a":1}')],'x.json'))).rejects.toBeInstanceOf(ArchiveError);
 });
 it('turns a conversation into one bounded, scrubbed passage and groups passages into steps',()=>{
  const [c]=conversationsFrom(gpt)!;
  const {passage}=passageOf({...c,said:[...c.said,'ghp_abcdefghijklmnopqrstuvwxyz123456']});
  expect(passage.text).not.toContain('ghp_');
  expect(passage).toMatchObject({key:'chatgpt:c1',date:'2021-06-12',title:'Tessa birthday'});
  const many=Array.from({length:30},(_,i)=>({...passage,key:`k${i}`,text:'x'.repeat(5000)}));
  const grouped=steps(many);
  expect(grouped.every(g=>g.reduce((n,p)=>n+p.text.length,0)<=11_000)).toBe(true);
  expect(grouped.flat()).toHaveLength(30);
 });
 it('scrub leaves ordinary words alone',()=>{
  expect(scrub('My password manager is great').removed).toBe(0);
 });
});
