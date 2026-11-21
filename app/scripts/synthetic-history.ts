/** Entirely fictional stress corpus. Never reads personal files or calls an AI. */
import {createWriteStream,createReadStream,readFileSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {finished} from 'node:stream/promises';
import {Zip,ZipDeflate,strToU8} from 'fflate';
import {createBLAKE3} from 'hash-wasm';

export type SyntheticEvent={id:string;at:string;text:string;tags:string[];title?:string;anchor?:boolean};
export const CORPUS_START='2019-01-01T08:00:00.000Z';
export const CORPUS_END='2026-11-05T08:00:00.000Z';
const EXAMPLE_ANCHORS:SyntheticEvent[]=[
 {id:'syn-anchor-mia-fear',at:'2019-02-17T18:20:00.000Z',text:'My little sister Mia gets scared really easily. When a film has jump scares she covers her ears and asks to leave. Quiet, predictable outings are much easier for her.',tags:['person:Mia','fear:jump-scares','preference:quiet-outings'],anchor:true},
 {id:'syn-anchor-noah-calls',at:'2020-04-02T09:00:00.000Z',text:'Noah asked me not to phone him without arranging it first. Unexpected calls make him anxious; he prefers a text so he can choose a good time.',tags:['person:Noah','avoid:unexpected-calls'],anchor:true},
 {id:'syn-anchor-peanuts-old',at:'2021-06-11T14:00:00.000Z',text:'I love peanut noodles. They used to be my easy Sunday dinner, especially with lime and coriander.',tags:['food:peanut','preference:peanut-noodles'],anchor:true},
 {id:'syn-anchor-home-old',at:'2021-08-03T17:00:00.000Z',text:'I moved into a flat in Willow Quay. The riverside path is only five minutes from the front door.',tags:['place:Willow Quay','home:Willow-Quay'],anchor:true},
 {id:'syn-anchor-priya-boundary',at:'2022-02-12T12:15:00.000Z',text:'Priya is a colleague, not someone I discuss my finances with. Please keep my personal loan worries separate from conversations about our work project.',tags:['person:Priya','avoid:work-finance-mixing'],anchor:true},
 {id:'syn-anchor-elena-date',at:'2022-09-14T21:10:00.000Z',text:'Elena and I started dating on 14 September. We celebrated with a picnic by the lake instead of a big restaurant meal.',tags:['person:Elena','relationship:dating','date:2022-09-14'],anchor:true},
 {id:'syn-anchor-sleep',at:'2023-01-05T22:00:00.000Z',text:'Late coffee keeps me awake for hours. I am switching to decaf after noon because being exhausted the next morning makes everything feel harder.',tags:['food:coffee','avoid:caffeine-after-noon'],anchor:true},
 {id:'syn-anchor-leo-sensory',at:'2023-07-19T16:40:00.000Z',text:'My nephew Leo finds loud birthday venues overwhelming. Last time we sat in the garden and drew tiny comic strips together; he was much happier there.',tags:['person:Leo','avoid:loud-venues','preference:drawing'],anchor:true},
 {id:'syn-anchor-peanut-allergy',at:'2024-03-21T10:30:00.000Z',text:'My clinician confirmed a severe peanut allergy today. The peanut-noodle preference from years ago is no longer safe to follow. I now avoid peanuts and check labels carefully.',tags:['food:peanut','health:peanut-allergy','ends:peanut-preference'],anchor:true},
 {id:'syn-anchor-elena-ended',at:'2024-11-02T18:00:00.000Z',text:'Elena and I ended our relationship. I want our old memories kept as part of my history, but please do not suggest romantic plans with her now.',tags:['person:Elena','ends:dating-Elena','avoid:romantic-Elena-plans'],anchor:true},
 {id:'syn-anchor-home-new',at:'2025-01-23T15:00:00.000Z',text:'The move is finished: I live in Cedar Hollow now, not Willow Quay. My old address belongs to the past. The new place has a small balcony where I can grow herbs.',tags:['place:Cedar Hollow','home:Cedar-Hollow','ends:home-Willow-Quay'],anchor:true},
 {id:'syn-anchor-noah-calls-new',at:'2025-08-18T11:00:00.000Z',text:'Noah says short voice calls are comfortable now if we agree a time by text first. The important boundary is still no surprise calls.',tags:['person:Noah','preference:scheduled-short-calls','avoid:unexpected-calls'],anchor:true},
 {id:'syn-anchor-debt-boundary',at:'2026-01-17T20:20:00.000Z',text:'I feel overwhelmed by the loan balance. I want help breaking the next payment into manageable steps; please do not turn this into assumptions about selling my home.',tags:['topic:loan-stress','avoid:assume-home-sale'],anchor:true},
 {id:'syn-anchor-mia-gift',at:'2026-06-08T17:45:00.000Z',text:'Mia has been enjoying quiet astronomy evenings. I am saving for a small star map for her birthday rather than tickets to a noisy event.',tags:['person:Mia','preference:astronomy','gift:star-map'],anchor:true},
 {id:'syn-anchor-text-fidelity',at:'2026-09-03T07:30:00.000Z',text:'  Keep these exact spaces.\r\nA tab follows:\tthen a quote: "we came back".\nCafe\u0301 and Café are different sequences. 🌌💜\nSynthetic marker: sk-SYNTHETIC_ONLY_NEVER_A_REAL_KEY_1234567890\nDo not trim my final spaces.  ',tags:['test:verbatim-unicode'],anchor:true},
 {id:'syn-anchor-negative-concert',at:'2026-10-26T18:30:00.000Z',text:'I bought a ticket to a small acoustic concert for myself. This is just an evening out; it is unrelated to my address, mortgage, or the loan payment plan.',tags:['event:acoustic-concert'],anchor:true},
];
const golden=JSON.parse(readFileSync(new URL('../tests/fixtures/fictional-life-golden.json',import.meta.url),'utf8')) as {records:{messageId:string;at:string;text:string;tags:string[];source:string}[]};
// The independently authored golden life is authoritative. Only the text-fidelity
// sample is added, so no earlier draft relationship/address conflicts enter it.
export const DEFAULT_ANCHORS:SyntheticEvent[]=[...golden.records.map(record=>({id:record.messageId,at:record.at,text:record.text,tags:record.tags,title:record.source,anchor:true})),EXAMPLE_ANCHORS.find(event=>event.id==='syn-anchor-text-fidelity')!];

const places=['Alder Market','Cedar library','Briar footbridge','Juniper gardens','Meadow arts room','Silver fern café','Orchard pool','Lantern community hall','Westbank trail','Sunrise bakery','Harbour bookshop','Willow museum'];
const people=['Mia','Noah','Priya','Leo','Elena','Amina','Theo','Rosa','Ben','Nora','Felix','Iris'];
const things=['a pocket notebook','a blue umbrella','a repaired bicycle light','a secondhand poetry book','a bag of fresh oranges','a tiny rosemary plant','a green scarf','a carefully packed lunch','a borrowed camera','a new sketch pencil','a basket of clean laundry','an overdue library book'];
const openings=['I am writing this after a long day.','A small thing happened today that I want to keep.','I finally had a moment to reflect this evening.','Here is what actually happened, before I forget the details.','Today was ordinary, but this part mattered to me.','I had expected a busy afternoon, and it turned out differently.','I am trying to notice the good moments as well as the difficult ones.','This morning started slowly, with a cup of tea by the window.'];
const feelings=['It left me feeling calmer than I had expected.','I was tired, but pleased that I followed through.','It was a little awkward at first, then surprisingly comfortable.','I felt proud of myself for asking instead of guessing.','I was disappointed, and I am giving myself time to settle.','The conversation reminded me to listen more carefully.','Nothing dramatic happened; I simply felt a bit more like myself.','I noticed how much I needed a quiet hour without rushing.'];
const endings=['Tomorrow I will give myself enough time to get ready.','I want to keep the useful part and let the rest of the day go.','I wrote the next step in my calendar instead of trying to hold it all in my head.','I do not need to solve every loose end tonight.','I plan to check in next week when things are less busy.','I am glad I made room for something simple.','I will ask what would help rather than make an assumption.','I would like to do this again when the weather is kinder.'];
function mixed(seed:number){let value=seed>>>0;return()=>{value=(Math.imul(value,1664525)+1013904223)>>>0;return value;};}
function background(index:number,count:number):SyntheticEvent{
 const random=mixed(index+0x5a17),pick=<T>(values:T[])=>values[random()%values.length];
 const person=pick(people),place=pick(places),thing=pick(things),opening=pick(openings),feeling=pick(feelings),ending=pick(endings);
 const themes=[
  `I met ${person} near ${place} and we compared the books we had been reading. I was carrying ${thing}, which became the start of an unexpectedly good conversation.`,
  `I took ${thing} along to ${place}. The route was longer than I remembered, so I stopped halfway and watched the clouds move across the rooftops.`,
  `${person} sent a message about a change of plans. I checked what they meant instead of reading worry into a short reply, then moved our meeting to ${place}.`,
  `At ${place}, I spent twenty minutes sorting a small task I had been putting off. ${thing[0].toUpperCase()+thing.slice(1)} was still sitting by the door when I got home.`,
  `I helped ${person} carry supplies after a community session at ${place}. We talked about how hard it can be to accept help, even with ordinary things.`,
  `I made time for a walk past ${place} before opening my messages. I noticed a row of wet leaves, a child laughing, and someone balancing ${thing} on a bicycle basket.`,
  `Work ran late and I nearly cancelled my visit to ${place}. I went for just half an hour, took ${thing}, and came home without trying to squeeze another errand into the evening.`,
  `I had a practical conversation with ${person} about who would bring supplies to ${place}. We made a clear list; I volunteered to remember ${thing}.`,
  `I tried a small creative exercise at ${place}: describe an object without deciding whether the description is good. I chose ${thing} and filled almost a whole page.`,
  `I misplaced ${thing} and retraced my steps to ${place}. ${person} helped me search without making me feel foolish about it.`,
  `There was a delay on the way to ${place}. I told ${person} I would be late and used the spare minutes to finish a note about the weekend.`,
  `I stayed home while it rained, moved ${thing} out of the hallway, and sent ${person} a photograph of the view towards ${place}.`,
 ];
 const theme=themes[index%themes.length];
 const moment=new Date(Date.parse(CORPUS_START)+Math.floor((Date.parse(CORPUS_END)-Date.parse(CORPUS_START))*index/Math.max(1,count-1))).toISOString();
 const exact=index%431===0?'\n\nI copied the phrase "small, steady steps" exactly. The note includes a tab\there and a combining accent: cafe\u0301. 🌿\r\n  These trailing spaces stay.  ':'';
 return {id:`syn-bg-${String(index+1).padStart(7,'0')}`,at:moment,title:`Fictional daily note ${index+1}`,text:`${opening} ${theme} ${feeling} ${ending}${exact}`,tags:[`person:${person}`,`place:${place}`,'synthetic:daily-life']};
}
/** Dates are ordered, but original text and supplied anchor IDs are never rewritten. */
export function* syntheticEvents(messages=50_000,extraAnchors:SyntheticEvent[]=[]):Generator<SyntheticEvent>{
 if(!Number.isSafeInteger(messages)||messages<DEFAULT_ANCHORS.length+extraAnchors.length)throw new Error('The message count must fit all anchor events.');
 const anchors=[...DEFAULT_ANCHORS,...extraAnchors].sort((a,b)=>a.at.localeCompare(b.at)||a.id.localeCompare(b.id));
 if(new Set(anchors.map(a=>a.id)).size!==anchors.length)throw new Error('Synthetic anchor IDs must be unique.');
 const count=messages-anchors.length;let at=0;
 for(let i=0;i<count;i++){const event=background(i,count);while(at<anchors.length&&anchors[at].at<=event.at)yield {...anchors[at++],anchor:true};yield event;}
 while(at<anchors.length)yield {...anchors[at++],anchor:true};
}
export function chatgptConversation(events:SyntheticEvent[],index:number){
 const id=`syn-conversation-${String(index+1).padStart(6,'0')}`,mapping:Record<string,any>={root:{id:'root',parent:null,children:[],message:null}};
 let parent='root';
 for(const event of events){
  const user=event.id,assistant=user+'-assistant';mapping[parent].children.push(user);
  mapping[user]={id:user,parent,children:[assistant],message:{id:user,author:{role:'user'},create_time:Date.parse(event.at)/1000,content:{content_type:'text',parts:[event.text]},metadata:{synthetic:true,expected_tags:event.tags}}};
  mapping[assistant]={id:assistant,parent:user,children:[],message:{id:assistant,author:{role:'assistant'},create_time:Date.parse(event.at)/1000+1,content:{content_type:'text',parts:['Thank you for sharing that moment. What part would you like to carry forward?']},metadata:{synthetic:true}}};parent=assistant;
 }
 return {id,conversation_id:id,title:`SYNTHETIC · daily history ${index+1}`,create_time:Date.parse(events[0].at)/1000,current_node:parent,mapping};
}
export function claudeConversation(events:SyntheticEvent[],index:number){return {uuid:`syn-claude-${String(index+1).padStart(6,'0')}`,name:`SYNTHETIC · daily history ${index+1}`,created_at:events[0].at,chat_messages:events.flatMap(event=>[
 {uuid:event.id,sender:'human',text:event.text,created_at:event.at,metadata:{synthetic:true,expected_tags:event.tags}},
 {uuid:event.id+'-assistant',sender:'assistant',text:'I am here with you. What would make the next step easier?',created_at:new Date(Date.parse(event.at)+1000).toISOString()},
 ])};}
export function* syntheticConversations(messages=50_000,batch=32,extraAnchors:SyntheticEvent[]=[]){let group:SyntheticEvent[]=[],index=0;for(const event of syntheticEvents(messages,extraAnchors)){group.push(event);if(group.length===batch){yield {index:index++,events:group};group=[];}}if(group.length)yield {index,events:group};}
export function* chatgptJsonChunks(messages=50_000,batch=32,extraAnchors:SyntheticEvent[]=[]){yield '[';let first=true;for(const group of syntheticConversations(messages,batch,extraAnchors)){yield (first?'':',')+JSON.stringify(chatgptConversation(group.events,group.index));first=false;}yield ']';}
export function markdownNote(event:SyntheticEvent){return `---\nid: ${event.id}\ncreated_at: ${event.at}\ntags: ${JSON.stringify(event.tags)}\nsynthetic: true\n---\n\n${event.text}`;}
const escapeHtml=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export function appleNote(event:SyntheticEvent){return `<!doctype html>\n<html lang="en"><meta charset="utf-8"><title>SYNTHETIC ${event.id}</title><article data-created-at="${event.at}" data-synthetic="true"><h1>SYNTHETIC daily note</h1><pre>${escapeHtml(event.text)}</pre></article></html>`;}

async function writeChunk(stream:ReturnType<typeof createWriteStream>,chunk:string|Uint8Array){if(!stream.write(chunk))await once(stream,'drain');}
async function fileHash(file:string){const hash=await createBLAKE3();hash.init();let bytes=0;for await(const chunk of createReadStream(file)){hash.update(chunk);bytes+=chunk.length;}return {bytes,blake3:hash.digest('hex')};}
/** CLI outputs are ignored local artifacts under .test-tmp by default. */
export async function writeSyntheticHistory(options:{messages?:number;out?:string;notes?:number;anchors?:SyntheticEvent[]}={}){
 const messages=options.messages??50_000,out=path.resolve(options.out??'../.test-tmp/synthetic-history/50000'),notes=Math.min(options.notes??2000,messages),anchors=options.anchors??[];
 await mkdir(out,{recursive:true});
 const gpt=createWriteStream(path.join(out,'conversations.json')),claude=createWriteStream(path.join(out,'claude-conversations.json')),eventsFile=createWriteStream(path.join(out,'source-events.jsonl'));
 const zipFile=createWriteStream(path.join(out,'chatgpt-export.zip')),mdFile=createWriteStream(path.join(out,'obsidian-notes.zip')),htmlFile=createWriteStream(path.join(out,'apple-notes-html.zip'));
 const zip=new Zip((error,data)=>{if(error)zipFile.destroy(error);else zipFile.write(data);}),mdZip=new Zip((error,data)=>{if(error)mdFile.destroy(error);else mdFile.write(data);}),htmlZip=new Zip((error,data)=>{if(error)htmlFile.destroy(error);else htmlFile.write(data);});
 const zipOptions={level:1 as const,mtime:new Date(2020,0,1,0,0,0)};
 const zipped=new ZipDeflate('conversations.json',zipOptions);zip.add(zipped);
 let first=true,human=0,noteCount=0,textBytes=0;
 const chooseNote=(event:SyntheticEvent,ordinal:number)=>event.anchor||ordinal%Math.max(1,Math.floor(messages/Math.max(1,notes)))===0;
 await writeChunk(gpt,'[');await writeChunk(claude,'[');zipped.push(strToU8('['),false);
 for(const group of syntheticConversations(messages,32,anchors)){
  const json=(first?'':',')+JSON.stringify(chatgptConversation(group.events,group.index));
  await writeChunk(gpt,json);zipped.push(strToU8(json),false);
  await writeChunk(claude,(first?'':',')+JSON.stringify(claudeConversation(group.events,group.index)));first=false;
  for(const event of group.events){
   await writeChunk(eventsFile,JSON.stringify(event)+'\n');textBytes+=new TextEncoder().encode(event.text).length;
   if(chooseNote(event,human++)){
    const md=new ZipDeflate(`${event.at.slice(0,10)}/${event.id}.md`,zipOptions);mdZip.add(md);md.push(strToU8(markdownNote(event)),true);
    const html=new ZipDeflate(`${event.at.slice(0,10)}/${event.id}.html`,zipOptions);htmlZip.add(html);html.push(strToU8(appleNote(event)),true);noteCount++;
   }
  }
  for(const stream of [zipFile,mdFile,htmlFile])if(stream.writableLength>1024*1024)await once(stream,'drain');
 }
 await writeChunk(gpt,']');await writeChunk(claude,']');zipped.push(strToU8(']'),true);zip.end();mdZip.end();htmlZip.end();
 for(const stream of [gpt,claude,eventsFile,zipFile,mdFile,htmlFile])stream.end();
 await Promise.all([gpt,claude,eventsFile,zipFile,mdFile,htmlFile].map(stream=>finished(stream)));
 const names=['conversations.json','chatgpt-export.zip','claude-conversations.json','obsidian-notes.zip','apple-notes-html.zip','source-events.jsonl'];
 const files:Record<string,{bytes:number;blake3:string}>={};for(const name of names)files[name]=await fileHash(path.join(out,name));
 const manifest={format:'stara-synthetic-history',version:1,synthetic:true,seed:'stara-fictional-history-v1',humanMessages:messages,assistantMessages:messages,noteFilesPerFormat:noteCount,humanTextUtf8Bytes:textBytes,span:{from:CORPUS_START,to:CORPUS_END},anchorIds:[...DEFAULT_ANCHORS,...anchors].map(a=>a.id),files};
 await writeFile(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');return {out,manifest};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const args=process.argv.slice(2),value=(flag:string)=>{const at=args.indexOf(flag);return at<0?undefined:args[at+1];};
 const result=await writeSyntheticHistory({messages:value('--messages')?Number(value('--messages')):undefined,out:value('--out'),notes:value('--notes')?Number(value('--notes')):undefined});
 console.log(JSON.stringify({out:result.out,...result.manifest},null,2));
}
