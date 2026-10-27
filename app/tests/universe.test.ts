import {describe,expect,it} from 'vitest';
import {tally,layout,ribbon,events,sentence,between,halo} from '../src/lib/universe';
import type {OwnerMemory} from '../src/lib/desktop/runtime';
import type {Change} from '../src/lib/rsb';

// Your universe is a projection of real records: stable places, honest counts, updates grouped by
// the trigger that caused them, and a replay that only redraws what the receipts recorded.
const mem=(id:string,tags:string[],createdAt='2024-01-01T00:00:00Z'):OwnerMemory=>({id,content:`memory ${id}`,nodeType:'event',tags,createdAt,retentionStrength:1});
const chg=(memoryId:string,triggerId:string,entity:string,o:Partial<Change>={}):Change=>({receiptId:`eff-${memoryId}-${triggerId}`,memoryId,triggerId,entity,reason:'',before:2,after:3,direction:'raise',at:1000,...o});

describe('anchors',()=>{
 it('counts live records per identity, once per memory',()=>{
  const t=tally([mem('a',['person:Tessa','person:Tessa','companion']),mem('b',['person:Tessa','place:Planetarium']),mem('c',['person:Leo'])]);
  expect(t).toEqual([{tag:'person:Tessa',count:2},{tag:'person:Leo',count:1},{tag:'place:Planetarium',count:1}]);
 });
 it('keeps an anchor where it was when others arrive',()=>{
  const before=layout([{tag:'person:Tessa',count:3}]);
  const after=layout([{tag:'person:Tessa',count:3},{tag:'place:Far Away Cafe',count:1}]);
  const t0=before.find(a=>a.tag==='person:Tessa')!,t1=after.find(a=>a.tag==='person:Tessa')!;
  expect(Math.hypot(t0.x-t1.x,t0.y-t1.y)).toBeLessThan(130);
  expect(layout([{tag:'person:Tessa',count:3}])).toEqual(before);
 });
 it('keeps labels apart and on the stage, and shows at most the limit',()=>{
  const many=Array.from({length:20},(_,i)=>({tag:`person:P${i}`,count:20-i}));
  const a=layout(many,12);
  expect(a).toHaveLength(12);
  for(const p of a){expect(p.x).toBeGreaterThanOrEqual(70);expect(p.x).toBeLessThanOrEqual(930);expect(p.y).toBeGreaterThanOrEqual(60);expect(p.y).toBeLessThanOrEqual(560);}
 });
 it('never merges two people who share a display name in different kinds',()=>{
  const a=layout(tally([mem('a',['person:Jordan']),mem('b',['place:Jordan'])]));
  expect(a.map(x=>`${x.kind}:${x.name}`).sort()).toEqual(['person:Jordan','place:Jordan']);
 });
});

describe('the ribbon',()=>{
 it('runs oldest to newest left to right',()=>{
  const p=ribbon([mem('new',[],'2026-10-01T00:00:00Z'),mem('old',[],'2021-06-12T00:00:00Z'),mem('mid',[],'2023-03-02T00:00:00Z')]);
  expect(p.map(x=>x.id)).toEqual(['old','mid','new']);
  expect(p[0].x).toBeLessThan(p[1].x);expect(p[1].x).toBeLessThan(p[2].x);
 });
 it('sets undated memories apart instead of inventing a date',()=>{
  const p=ribbon([mem('a',[],'not a date'),mem('b',[],'2024-01-01T00:00:00Z')]);
  expect(p.find(x=>x.id==='a')).toMatchObject({t:null,x:900});
 });
});

describe('updates',()=>{
 it('groups receipts by the trigger that produced them, not by name or day',()=>{
  const e=events([chg('m1','t1','person:Tessa',{at:5}),chg('m2','t1','person:Tessa',{at:6}),chg('m3','t2','person:Tessa',{at:5})]);
  expect(e.map(x=>x.triggerId)).toEqual(['t1','t2']);
  expect(e[0].raised).toEqual(['m1','m2']);
 });
 it('keeps unique memories apart from total changes',()=>{
  const [e]=events([chg('m1','t1','person:Tessa'),chg('m1','t1','person:Tessa',{receiptId:'eff-again'})]);
  expect(e.changes).toHaveLength(2);
  expect(e.raised).toEqual(['m1']);
 });
 it('says what happened in plain words from the data alone',()=>{
  expect(sentence(events([chg('a','t','person:Tessa'),chg('b','t','person:Tessa'),chg('c','t','person:Tessa')])[0])).toBe('Your new note about Tessa brought 3 earlier memories back into focus.');
  expect(sentence(events([chg('a','t','place:Bangkok Garden')])[0])).toBe('Your new note about Bangkok Garden brought an earlier memory back into focus.');
  expect(sentence(events([chg('a','t','person:Maya',{direction:'lower',before:4,after:2})])[0])).toBe('Your new note about Maya eased an older memory back.');
  expect(sentence(events([chg('a','t','person:Maya',{direction:'undo'})])[0])).toBe('A change from your note about Maya was undone.');
 });
 it('never names Stara’s join handle as if it were someone',()=>{
  expect(sentence(events([chg('a','t','symbol:rsb-492c743a9bdf0b6f')])[0])).toBe('Your new note brought an earlier memory back into focus.');
  expect(sentence(events([chg('a','t','symbol:rsb-492c743a9bdf0b6f',{direction:'undo'})])[0])).toBe('A change from your note was undone.');
 });
});

describe('replay',()=>{
 it('interpolates between the recorded values for display only',()=>{
  expect(between(2,4,0)).toBe(2);expect(between(2,4,1)).toBe(4);expect(between(2,4,0.5)).toBe(3);
  expect(between(2,4,7)).toBe(4);
  expect(between(null,4,0.2)).toBeNull();expect(between(null,4,0.9)).toBe(4);
 });
 it('draws a bigger halo for more stability, within bounds',()=>{
  expect(halo(10)).toBeGreaterThan(halo(2));
  expect(halo(1e9)).toBeLessThanOrEqual(23);
  expect(halo(null)).toBe(7);
 });
});

describe('replay glow and dates',()=>{
 it('makes a recorded raise visibly larger after than before',async()=>{
  const {glow}=await import('../src/lib/universe');
  const before=glow(2.3,3.4,0,3.4),after=glow(2.3,3.4,1,3.4);
  expect(after.r-before.r).toBeGreaterThan(8);
  expect(after.o).toBeGreaterThan(before.o);
 });
 it('labels close moments by day and long spans by month',async()=>{
  const {dated}=await import('../src/lib/universe');
  const day=Date.UTC(2026,9,25,12);
  expect(dated([day,day-86_400_000])(day)).toMatch(/25/);
  expect(dated([day,Date.UTC(2021,5,12)])(day)).toMatch(/2026/);
  expect(dated([day])(null)).toBe('Undated');
 });
});

describe('the timeline as the replay control',()=>{
 it('says what was learned in the words of the scene',async()=>{
  const {learned,events}=await import('../src/lib/universe');
  expect(learned(events([chg('a','t','person:Tessa'),chg('b','t','person:Tessa'),chg('c','t','person:Tessa')])[0])).toBe('Something you learned about Tessa brought 3 earlier memories back into focus.');
  expect(learned(events([chg('a','t','person:Maya',{direction:'lower',before:4,after:2})])[0])).toBe('Something you learned about Maya eased an earlier memory back.');
  expect(learned(events([chg('a','t','symbol:rsb-492c743a9bdf0b6f')])[0])).toBe('Something you said brought an earlier memory back into focus.');
  expect(learned(events([chg('a','t','symbol:rsb-492c743a9bdf0b6f',{direction:'undo'})])[0])).toBe('A change from something you said was undone.');
 });
 it('walks the handle along the timeline by length and finds where a drag lands',async()=>{
  const {along,nearest}=await import('../src/lib/universe');
  const line=[{x:0,y:0},{x:100,y:0},{x:100,y:100}];
  expect(along(line,0)).toEqual({x:0,y:0});
  expect(along(line,0.25)).toEqual({x:50,y:0});
  expect(along(line,0.75)).toEqual({x:100,y:50});
  expect(along(line,1)).toEqual({x:100,y:100});
  expect(nearest(line,{x:50,y:-30})).toBeCloseTo(0.25);
  expect(nearest(line,{x:130,y:50})).toBeCloseTo(0.75);
  expect(nearest(line,{x:-500,y:0})).toBe(0);
 });
 it('keeps floating words inside the window',async()=>{
  const {within}=await import('../src/lib/universe');
  expect(within(10,300,1000)).toBe(24);
  expect(within(990,300,1000)).toBe(676);
  expect(within(500,300,1000)).toBe(350);
 });
});

describe('time labels and kinds',()=>{
 it('shows recorded times under one day caption when everything is from one day',async()=>{
  const {chrono}=await import('../src/lib/universe');
  const a=new Date(2026,9,25,19,38).getTime(),b=new Date(2026,9,25,19,58).getTime();
  const c=chrono([a,b]);
  expect(c.caption).toMatch(/2026/);
  expect(c.label(a,0)).not.toEqual(c.label(b,1));
  expect(c.label(a,0)).toMatch(/7:38/);
 });
 it('shows the year where it changes across years, and never invents a date',async()=>{
  const {chrono}=await import('../src/lib/universe');
  const t=[new Date(2021,5,12).getTime(),new Date(2021,7,1).getTime(),new Date(2026,9,25).getTime(),null];
  const c=chrono(t);
  const labels=t.map((ms,i)=>c.label(ms,i));
  expect(labels[0]).toMatch(/2021/);
  expect(labels[1]).not.toMatch(/2021/);
  expect(labels[2]).toMatch(/2026/);
  expect(labels[3]).toBe('Undated');
 });
 it('reads a memory kind only from its recorded type and tags',async()=>{
  const {memoryKind}=await import('../src/lib/universe');
  expect(memoryKind({nodeType:'event',tags:[]})).toBe('event');
  expect(memoryKind({nodeType:'fact',tags:['preference:food=sushi']})).toBe('preference');
  expect(memoryKind({nodeType:'note',tags:[]})).toBe('fact');
  expect(memoryKind({nodeType:'concept',tags:[]})).toBe('neutral');
 });
});

describe('the overview keeps a place for every kind',()=>{
 it('shows places and things even when people have far more memories',async()=>{
  const {balanced}=await import('../src/lib/universe');
  const people=Array.from({length:12},(_,i)=>({tag:`person:P${i}`,count:20-i}));
  const others=[{tag:'place:Gjelina',count:1},{tag:'place:Sushi Nozawa',count:1},{tag:'food:in-n-out burger',count:1}];
  const b=balanced([...people,...others]);
  expect(b.filter(x=>x.tag.startsWith('place:'))).toHaveLength(2);
  expect(b.filter(x=>x.tag.startsWith('food:'))).toHaveLength(1);
  expect(b.length).toBe(14);
  expect(b.filter(x=>x.tag.startsWith('person:')).length).toBe(11);
 });
});

describe('what the person talks about most',()=>{
 it('ranks whole-store tag counts and leaves out bookkeeping',async()=>{
  const {topics,kindOf}=await import('../src/lib/universe');
  const t=topics({'arc-agi-3':525,'OP-001':136,'architecture':130,'2026-09':27,'person:Tessa':5,'companion':300,'op-receipt-abc':3,'place:Gjelina':1});
  expect(t.map(x=>x.tag)).toEqual(['arc-agi-3','architecture','person:Tessa','place:Gjelina']);
  expect(kindOf('arc-agi-3')).toBe('topic');
  expect(kindOf('food:sushi')).toBe('thing');
  expect(kindOf('person:Tessa')).toBe('person');
 });
});

describe('what Talk announces from other AIs',()=>{
 it('leaves the gate\'s own receipts out and keeps what a person or an AI said',async()=>{
  const {machine}=await import('../src/lib/universe');
  expect(machine({tags:['operator','op-receipt-1c2f0528edca8fbc']})).toBe(true);
  expect(machine({tags:['operator-stop','recall-before-grep']})).toBe(true);
  expect(machine({tags:['arc-agi-3','operator']})).toBe(false);
  expect(machine({tags:[]})).toBe(false);
 });
});

describe('an imported memory keeps its own moment',()=>{
 it('places it at the original moment the import kept, never later than its save',async()=>{
  const {moment}=await import('../src/lib/universe');
  const saved='2026-10-25T17:40:00Z';
  expect(moment({createdAt:saved,validFrom:'2019-05-04T00:00:00Z'})).toBe(Date.parse('2019-05-04T00:00:00Z'));
  expect(moment({createdAt:saved,validFrom:saved})).toBe(Date.parse(saved));
  expect(moment({createdAt:saved,validFrom:'2030-01-01T00:00:00Z'})).toBe(Date.parse(saved));
  expect(moment({createdAt:saved})).toBe(Date.parse(saved));
  expect(moment({createdAt:'not a date',validFrom:null})).toBeNull();
 });
});

describe('island names', () => {
  it('names a key=value tag by its value, and every other tag by what follows its kind', async () => {
    const { nameOf } = await import('../src/lib/universe');
    expect(nameOf('preference:topic=Thai food')).toBe('Thai food');
    expect(nameOf('preference:food=sushi')).toBe('sushi');
    expect(nameOf('person:Maya')).toBe('Maya');
    expect(nameOf('place:Bangkok Garden')).toBe('Bangkok Garden');
    expect(nameOf('peanuts')).toBe('peanuts');
  });
});
