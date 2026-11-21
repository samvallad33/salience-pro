import {expect,it} from 'vitest';
import {rankMemories} from '../src/lib/web/retrieval';
import corpus from './fixtures/fictional-life-golden.json';
import {syntheticEvents} from '../scripts/synthetic-history';
const id=(n:number)=>'mem-'+n.toString(16).padStart(16,'0');
it('honors explicit endings by original date and exact person while keeping historical bytes',()=>{
 const result=rankMemories(corpus.records,'Noah Miller is no longer vegan or allergic to peanuts.');
 expect(result.map(m=>m.id)).not.toContain(id(9));expect(result.map(m=>m.id)).not.toContain(id(24));
 expect(result.map(m=>m.id)).toContain(id(8));
 expect(corpus.records.find(m=>m.id===id(9))?.text).toContain('has a peanut allergy');
});
it('does not infer that a new allergy erases an older food preference',()=>{
 const result=rankMemories(corpus.records,'I used to love peanut noodles but developed an allergy.');
 expect(result.map(m=>m.id)).toContain(id(7));expect(result.map(m=>m.id)).toContain(id(8));
});
it('uses actual original dates even when archives arrived in reverse order',()=>{
 const records=corpus.records.filter(m=>[id(9),id(10)].includes(m.id)).map(m=>({...m,createdAt:m.id===id(9)?'2026-11-05T16:00:00Z':'2026-11-05T15:00:00Z'}));
 expect(rankMemories(records,'Noah peanut allergy').map(m=>m.id)).toEqual([id(10)]);
});
it('does not invent an original date from an undated archive arrival',()=>{
 const records=corpus.records.filter(m=>[id(9),id(10)].includes(m.id)).map(m=>({...m,importSource:{createdAt:m.id===id(10)?null:m.createdAt,source:'Fictional archive',title:'Unknown source date regression'},validFrom:m.id===id(10)?null:m.validFrom,createdAt:'2026-11-05T18:00:00Z'}));
 expect(rankMemories(records,'Noah peanut allergy').map(m=>m.id)).toContain(id(9));
});
it('keeps old safety constraints discoverable beneath fifty thousand fictional source records',()=>{
 const known=new Map(corpus.records.map(m=>[m.messageId,m]));let index=1000;
 const records=[...syntheticEvents(50000)].map(event=>known.get(event.id)??{id:id(index++),content:event.text,tags:event.tags,createdAt:event.at,validFrom:event.at,nodeType:'note',retentionStrength:1});
 const ranked=rankMemories(records,'Taking Mia to the big haunted house for Halloween on Saturday!');
 expect(records).toHaveLength(50000);
 expect(ranked.slice(0,4).map(m=>m.id)).toContain(id(1));
},30_000);
