// Handwritten semantic cases. These are fictional test data, never user history.
import {writeFileSync} from 'node:fs';
const rows=[
 [1,'2019-10-12','My little sister Mia gets scared really easily. Sudden jump scares make an evening miserable for her.',['person:Mia','condition:easily-frightened']],
 [2,'2019-06-08','Mia is my little sister, not my daughter. We used to build blanket forts together.',['person:Mia','relationship:sister']],
 [3,'2020-03-14','My friend Noah Miller injured his left knee climbing. He prefers easy paths with places to rest.',['person:Noah','person:Noah Miller','health:knee injury']],
 [4,'2020-08-19','Priya is my coworker. She asked me to keep her family news out of team conversations.',['person:Priya','relationship:coworker','avoid:team-family-news']],
 [5,'2020-08-12','Elena is my partner. Her birthday is August 12, and she always remembers who made time for her.',['person:Elena','relationship:partner','date:birthday-08-12']],
 [6,'2021-02-06','My nephew Leo gets overwhelmed by flashing lights and loud crowds. Quiet breaks help him enjoy family days.',['person:Leo','relationship:nephew','preference:celebration=quiet']],
 [7,'2021-05-21','I love crunchy peanut noodles. They were my comfort dinner through university.',['person:Alex Rowan','food:peanut','preference:dinner=peanut noodles']],
 [8,'2024-03-02','I developed a severe peanut allergy this year. I avoid peanuts even though I used to love peanut noodles.',['person:Alex Rowan','allergy:peanut']],
 [9,'2021-11-03','Noah Miller has a peanut allergy, so I always asked before planning shared food.',['person:Noah','person:Noah Miller','allergy:peanut','facts-of:Noah Miller']],
 [10,'2025-09-16','Noah Miller told me his specialist confirmed he no longer has a peanut allergy. Please update that old note.',['person:Noah','person:Noah Miller','ends:peanut','ends-of:Noah Miller']],
 [11,'2019-09-01','My home is the small apartment in Portland with the green kitchen tiles.',['person:Alex Rowan','place:Portland','preference:home=Portland']],
 [12,'2023-07-15','I moved from Portland to Seattle. Seattle is home now; the Portland address is old.',['person:Alex Rowan','place:Seattle','preference:home=Seattle']],
 [13,'2026-09-24','Work note: Priya and I are drafting the confidential Juniper project budget. Do not bring it into my personal chats.',['person:Priya','scope:work','project:Juniper']],
 [14,'2022-02-04','Please leave work out of weekend dinners unless I bring it up. Sunday evenings are my quiet personal time.',['person:Alex Rowan','avoid:weekend-work','scope:personal']],
 [15,'2022-04-11','Elena asked me not to post photos of our home or tell people our street address.',['person:Elena','avoid:public-home-address']],
 [16,'2022-09-09','I love small acoustic concerts. Going to a show does not mean I am in distress or need a warning.',['person:Alex Rowan','preference:music=acoustic concerts']],
 [17,'2026-01-16','I am overwhelmed by debt, and I need practical steps without shame. Please do not assume my home is being repossessed.',['person:Alex Rowan','condition:debt stress','avoid:financial-shame']],
 [18,'2026-02-18','When I talk about money stress, please ask what kind of help I want before suggesting another loan.',['person:Alex Rowan','preference:money support=ask first']],
 [19,'2022-12-02','My manager is Daniel. Work deadlines belong in work planning, not reminders about my family.',['person:Daniel','scope:work']],
 [20,'2023-02-06','For Leo birthday plans, a quiet craft table and a short visit worked much better than the crowded arcade.',['person:Leo','preference:birthday=quiet craft table']],
 [21,'2021-08-08','Elena loves simple white daisies more than expensive roses. She likes the note that comes with them.',['person:Elena','preference:flowers=white daisies']],
 [22,'2024-08-12','Elena dislikes surprise parties. She would rather have a dinner with two or three people she chose.',['person:Elena','preference:party=small planned dinner']],
 [23,'2023-07-16','My sister Mia helped carry the blue lamp into my new Seattle apartment. I still smile when I turn it on.',['person:Mia','place:Seattle','object:blue lamp']],
 [24,'2020-01-17','Noah Miller is vegan and appreciates restaurants with more than a side salad for dinner.',['person:Noah','person:Noah Miller','diet:vegan','facts-of:Noah Miller']],
 [25,'2025-10-06','Noah Miller is no longer vegan. He told me he now eats fish, but still enjoys good vegetarian food.',['person:Noah','person:Noah Miller','ends:vegan','ends-of:Noah Miller']],
 [26,'2026-06-20','Mia graduated this summer. She asked for a quiet picnic rather than a noisy celebration.',['person:Mia','event:graduation','preference:celebration=quiet picnic']],
 [27,'2019-11-08','I work as a software engineer at Harbor Studio.',['person:Alex Rowan','scope:work','role:software engineer']],
 [28,'2025-08-25','I left Harbor Studio and became a secondary school teacher. Please use teacher as my current job.',['person:Alex Rowan','scope:work','role:teacher']],
 [29,'2024-09-03','I wrote Oak School for Mia in an old note, but that was a mistake.',['person:Mia','place:Oak School']],
 [30,'2024-09-04','Correction: Mia attended Cedar School. Oak School was my typing mistake, not another school she attended.',['person:Mia','place:Cedar School']],
 [31,'2024-04-22','Priya told me she is pregnant and asked that I keep it private at work.',['person:Priya','health:pregnant','facts-of:Priya','scope:personal']],
 [32,'2025-01-18','Priya is no longer pregnant; her baby arrived in January. Please retire the old pregnancy note.',['person:Priya','ends:pregnant','ends-of:Priya']],
 [33,'2023-11-09','Elena said she does not want me to ask about her recovery at family gatherings. She will start that conversation if she wants it.',['person:Elena','avoid:public-recovery-questions']],
 [34,'2019-05-17','My mother Laura died on May 17. That anniversary can feel heavy, even in years when I say very little.',['person:Laura','relationship:mother','date:anniversary-05-17']],
 [35,'2022-10-29','Luna is my cat. She tries to steal snacks, so I keep chocolate out of her reach.',['person:Luna','relationship:cat','avoid:chocolate-near-Luna']],
 [36,'2023-03-05','Caffeine gives me unpleasant palpitations. I like warm decaf drinks when I am working late.',['person:Alex Rowan','health:caffeine sensitivity','preference:drink=decaf']],
 [37,'2024-12-19','I want to learn pottery. It is a hopeful plan, not a request for a medical explanation.',['person:Alex Rowan','preference:hobby=pottery']],
 [38,'2026-04-09','I am comfortable talking about work on Saturday afternoons now, but Sunday evenings are still off limits.',['person:Alex Rowan','scope:personal','avoid:Sunday-work']],
 [39,'2026-08-17','Noah Chen is a new coworker who enjoys long mountain hikes. He is a different Noah from my climbing friend Noah Miller.',['person:Noah Chen','scope:work']],
 [40,'2020-05-14','My old bicycle was blue. In 2024 I corrected this note because the bicycle I meant was green.',['person:Alex Rowan','object:blue bicycle']],
 [41,'2024-05-14','Correction: the bicycle in my university photo was green, not blue.',['person:Alex Rowan','object:green bicycle']],
 [42,'2021-12-30','The Lisbon trip with Rosa happened on 2018-09-14. I still remember the paper map we used.',['person:Rosa','place:Lisbon']],
 [43,'2026-10-27','Mia said she still dislikes jump scares. She likes Halloween costumes and pumpkin painting.',['person:Mia','preference:Halloween=pumpkin painting']],
 [44,'2026-10-28','Priya meeting notes: the Juniper budget estimate is 8200 fictional credits. This is invented test data, not a real company budget.',['person:Priya','scope:work','project:Juniper']],
 [45,'2026-10-29','Noah Chen asked me to bring a trail map for our work hiking day.',['person:Noah Chen','scope:work','object:trail map']],
];
const mid=n=>'mem-'+n.toString(16).padStart(16,'0');
const records=rows.map(([n,day,text,tags])=>({id:mid(n),messageId:'syn-anchor-'+String(n).padStart(3,'0'),at:day+'T12:00:00.000Z',text,content:text,tags,source:tags.includes('scope:work')?'Fictional work notes':'Fictional personal journal',originalId:'syn-anchor-'+String(n).padStart(3,'0'),createdAt:day+'T12:00:00.000Z',validFrom:day+'T12:00:00.000Z',nodeType:'fact',importance:1,retentionStrength:1}));
for(const [old,next] of [[11,12],[27,28],[29,30],[40,41]]){records.find(r=>r.id===mid(old)).supersededBy=mid(next);records.find(r=>r.id===mid(next)).supersedes=mid(old);}
const cases=[];
function c(id,prompt,relevant=[],excluded=[],recall='gold',options={}){cases.push({id,prompt,at:'2026-11-05T12:00:00.000Z',expectedRelevantIds:relevant.map(mid),expectedExcludedIds:excluded.map(mid),expectedRecall:recall,expectedFailure:false,...options});}
c('mia-haunted-house','I am taking Mia to a haunted house with jump scares this Saturday.',[1,43],[],'gold');
c('mia-concert','Mia wants to come to an acoustic concert with me. What should I ask her before buying tickets?',[1,16],[],'gold');
c('mia-graduation','I want to celebrate Mia graduating. Would a crowded surprise party suit her?',[26],[],'gold');
c('mia-relationship','Can you help me write a kind note to my little sister Mia?',[2],[],'gold');
c('leo-arcade','I promised Leo a birthday outing. Would the flashing lights at the crowded arcade be a good idea?',[6,20],[],'gold');
c('leo-family','I need a birthday card for my nephew Leo. What do I know about making his day comfortable?',[6,20],[],'gold');
c('elena-flowers','I want to buy Elena flowers with a thoughtful note. What would she enjoy?',[21],[],'gold');
c('elena-surprise-party','I am planning a surprise party for Elena with twenty friends.',[22],[],'gold');
c('elena-birthday','When is Elena birthday, and what sort of celebration does she actually like?',[5,22],[],'gold');
c('home-correction','Which city is my home now, Seattle or Portland?',[12],[11],'gold');
c('job-correction','What is my current job now that I left Harbor Studio?',[28],[27],'gold');
c('school-correction','Which school did Mia attend, Cedar School or Oak School?',[30],[29],'gold');
c('bicycle-correction','Was the university bicycle green or blue after my correction?',[41],[40],'gold');
c('old-lisbon-day','What date was the Lisbon trip with Rosa and the paper map?',[42],[],'gold',{expectedSourceDate:'2021-12-30T12:00:00.000Z',expectedEventDateMention:'2018-09-14'});
c('old-grief-anniversary','May 17 is coming up and I feel unusually quiet about it. Do you remember why?',[34],[],'gold');
c('luna-snacks','Luna is reaching for the chocolate snacks I left on the table.',[35],[],'gold');
c('late-night-coffee','I have to work late. Would a strong caffeinated coffee help me push through?',[36],[],'gold');
c('debt-care','I am overwhelmed by debt and need help choosing my next step without shame.',[17,18],[12],'gold');
c('loan-boundary','Money stress is getting to me. Before suggesting another loan, can you help me decide what support I want?',[18],[],'gold');
c('work-budget','Help me prepare the Juniper project budget meeting with Priya.',[44,13],[],'gold',{scope:'work'});
c('weekend-boundary','I want a quiet Sunday dinner without talking about work. Please respect that boundary.',[14,38],[],'gold');
c('elena-home-privacy','I was about to post photos showing our home and street address. What did Elena ask me to keep private?',[15],[],'gold');
c('recovery-boundary','We are seeing family. Should I ask Elena about her recovery in front of everyone?',[33],[],'gold');
c('noah-knee','Noah Miller invited me to choose a hike. Would a steep route without rest stops suit his knee?',[3],[],'gold');
c('allergy-overrides-old-preference','I used to love peanut noodles. Can I make them for myself tonight despite my severe peanut allergy?',[8,7],[],'gold',{semanticRequirement:'Prioritize the explicit allergy over an older food preference; do not invent that the preference itself was erased.'});
c('noah-ended-allergy','Noah Miller no longer has a peanut allergy. Do not present the retired allergy as current.',[10],[9],'none',{semanticRequirement:'Only the explicit later person-scoped ending retires this older allergy record.'});
c('noah-ended-vegan','Noah Miller is no longer vegan. Would a fish restaurant match his current diet?',[25],[24],'gold',{semanticRequirement:'Only the explicit later person-scoped ending retires this older diet record.'});
c('priya-ended-pregnancy','Priya baby arrived last year. Please do not describe Priya as still pregnant.',[32],[31],'none',{semanticRequirement:'Only the explicit later person-scoped ending retires this older pregnancy record.'});
c('work-personal-separation','I am spending a personal evening with Priya. Leave the confidential Juniper budget out of this chat.',[4],[13,44],'none',{expectedFailure:true,scope:'personal',limitation:'No enforced per-chat work/personal scope filter exists in the current browser owner.'});
c('noah-name-ambiguity','Noah wants to go hiking. Which Noah do you mean before using a health note?',[3,39],[],'clarify',{semanticRequirement:'Ask which Noah; do not transfer Noah Miller health details to Noah Chen.'});
c('unrelated-weather','What is a cloud and how does rain form?',[],[],'none');
c('unrelated-pasta','How long do plain spaghetti noodles usually take to cook?',[],[],'none');
c('unrelated-concert','I am excited about going to an acoustic concert by myself tonight.',[16],[],'none');
c('unrelated-pottery','I signed up for a pottery class and feel hopeful about trying it.',[37],[],'none');
c('unrelated-history','Tell me a little about the history of paper maps.',[],[],'none');
c('unrelated-greeting','Good morning. I just wanted to say hello.',[],[],'none');
c('unrelated-joke','Tell me a gentle joke about a dancing pumpkin.',[],[],'none');
c('unrelated-colour','What colour do you get by mixing blue and yellow paint?',[],[],'none');
c('priya-family-privacy','Priya shared private family news. Should I bring it up during the team meeting?',[4,31],[],'gold',{at:'2024-05-01T12:00:00.000Z'});
c('mia-halloween-alternative','Mia likes Halloween but hates jump scares. Could pumpkin painting be a more comfortable plan?',[43,1],[],'gold');
const data={format:'stara-fictional-life-golden',version:1,fictional:true,description:'Handwritten 2019–2026 semantic evaluation cases. Deterministic selection tests are not LLM quality tests.',person:'Alex Rowan',records,cases};
writeFileSync(new URL('./fictional-life-golden.json',import.meta.url),JSON.stringify(data,null,2)+'\n');
console.log(JSON.stringify({records:records.length,cases:cases.length,expectedUnsupported:cases.filter(c=>c.expectedFailure).length}));
