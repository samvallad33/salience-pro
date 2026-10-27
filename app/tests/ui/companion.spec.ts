import {test,expect,type Page} from '@playwright/test';
import {companionHarness,callsOf,type Fake} from './companion-harness';

// The Vestige Companion app end to end in a browser: Talk, the moment a memory comes back, the
// overview, the menu, choosing an AI and connecting other AIs, all through the same `invoke`
// boundary the real app uses, with an in-memory Vestige behind it.
test.use({reducedMotion:'reduce'});

async function open(page:Page,fake:Fake={}){
 await companionHarness(page,fake);
 await page.goto('/');
}
async function say(page:Page,text:string){
 await page.getByLabel('Message').fill(text);
 await page.getByRole('button',{name:'Send',exact:true}).click();
}
const turns=async(page:Page)=>(await callsOf(page)).filter(c=>c.command==='companion_turn').map(c=>c.args.request as Record<string,unknown>);
const menu=(page:Page)=>page.getByRole('button',{name:/^Vestige/});

test('Talk opens on the free model and the person’s own memory',async({page})=>{
 await open(page);
 await expect(page.locator('.talk header')).toContainText('qwen3.6:35b-a3b-q4_K_M on this Mac');
 await expect(page.locator('.talk header')).toContainText('3');
 await expect(page.locator('.talk')).toContainText('Hi, I\'m Vestige');
});

test('a message is remembered with exact tags and the reply arrives',async({page})=>{
 await open(page);
 await say(page,'Lunch with Maya today was lovely');
 const bubble=page.locator('article.user').last();
 await expect(bubble.locator('.chip.lead')).toHaveText('remembered');
 await expect(bubble.locator('.chip',{hasText:'Maya'})).toBeVisible();
 await expect(page.locator('article.reply').last()).toContainText('Got it.');
 expect((await turns(page))[0]).toMatchObject({message:'Lunch with Maya today was lovely',remember:true,deep:false});
});

test('a new health fact brings the older memory back, with proof',async({page})=>{
 await open(page);
 await say(page,'Maya told me she has a severe peanut allergy');
 const card=page.locator('aside.came').first();
 await expect(card).toContainText('CAME BACK · Maya');
 await expect(card).toContainText('Bangkok Garden');
 await expect(card.locator('.proof-id')).toHaveText(/^eff-/);
 await expect(page.locator('article.reply').last()).toContainText('Bangkok Garden');
 // The moment reaches the overview's tab even when nothing moves on screen.
 await expect(page.locator('nav .badge')).toHaveText('1');
});

test('the overview shows what came back and what to do about it',async({page})=>{
 await open(page);
 await say(page,'Maya told me she has a severe peanut allergy');
 await expect(page.locator('aside.came').first()).toBeVisible();
 await page.getByRole('button',{name:/Your universe/}).click();
 await expect(page.getByRole('heading',{level:1})).toHaveText('Hi Sam');
 const hero=page.locator('.hero');
 await expect(hero).toContainText('JUST CAME BACK · Maya');
 await expect(hero).toContainText('2.4');
 await hero.getByRole('button',{name:'Talk about it'}).click();
 await expect(page.getByLabel('Message')).toHaveValue(/Bangkok Garden|Maya/);
});

test('the menu opens, moves with the keyboard and closes',async({page})=>{
 await open(page);
 await menu(page).click();
 const panel=page.getByRole('menu',{name:'Vestige'});
 await expect(panel).toBeVisible();
 for(const name of ['New chat','What came back','People and places','What would it bring back?','Check my memory’s seal','Choose your AI','Connect your AIs','Open your dashboard'])
  await expect(panel.getByRole('menuitem',{name:new RegExp(name.replace(/[?]/g,'\\?'))})).toBeVisible();
 await expect(panel.getByRole('menuitemcheckbox',{name:/Off the record/})).toHaveAttribute('aria-checked','false');
 await expect(panel.getByRole('menuitem',{name:/New chat/})).toBeFocused();
 await page.keyboard.press('ArrowDown');
 await expect(panel.getByRole('menuitemcheckbox',{name:/Off the record/})).toBeFocused();
 await page.keyboard.press('End');
 await expect(panel.getByRole('menuitem',{name:/Open your dashboard/})).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(panel).toBeHidden();
 await expect(menu(page)).toBeFocused();
});

test('New chat starts the conversation over and keeps the memory',async({page})=>{
 await open(page);
 await say(page,'Lunch with Maya today was lovely');
 await expect(page.locator('article.reply').last()).toContainText('Got it.');
 await menu(page).click();
 await page.getByRole('menuitem',{name:/New chat/}).click();
 await expect(page.locator('article.user')).toHaveCount(0);
 expect(await page.evaluate(()=>localStorage.getItem('vestige.talk.v1'))).toBe('[]');
 await expect(page.getByLabel('Message')).toBeFocused();
 // Nothing in the store was touched: the header still counts the saved memory.
 await expect(page.locator('.talk header')).toContainText('4');
});

test('⌘N starts a new chat from anywhere',async({page})=>{
 await open(page);
 await say(page,'Lunch with Maya today was lovely');
 await expect(page.locator('article.reply').last()).toContainText('Got it.');
 await page.getByRole('button',{name:/Your universe/}).click();
 await page.keyboard.press('Meta+n');
 await expect(page.locator('.talkroom')).not.toHaveClass(/away/);
 await expect(page.locator('article.user')).toHaveCount(0);
});

test('off the record saves nothing and keeps nothing on this Mac',async({page})=>{
 await open(page);
 await menu(page).click();
 await page.getByRole('menuitemcheckbox',{name:/Off the record/}).click();
 await expect(page.locator('.offrecord')).toContainText('nothing you say now is saved');
 await say(page,'Maya told me she has a severe peanut allergy');
 const bubble=page.locator('article.user').last();
 await expect(bubble.locator('.chip')).toHaveText('off the record');
 await expect(page.locator('aside.came')).toHaveCount(0);
 expect((await turns(page)).at(-1)).toMatchObject({remember:false});
 const kept=await page.evaluate(()=>localStorage.getItem('vestige.talk.v1')??'[]');
 expect(kept).not.toContain('peanut');
 await page.locator('.offrecord').getByRole('button',{name:'Remember again'}).click();
 await expect(page.locator('.offrecord')).toBeHidden();
 await say(page,'Lunch with Maya today was lovely');
 await expect(page.locator('article.reply').last()).toContainText('Got it.');
 expect((await turns(page)).at(-1)).toMatchObject({remember:true});
 await menu(page).click();
 await expect(page.getByRole('menuitemcheckbox',{name:/Off the record/})).toHaveAttribute('aria-checked','false');
});

test('the seal is recomputed by the person’s own Vestige',async({page})=>{
 await open(page);
 await menu(page).click();
 await page.getByRole('menuitem',{name:/Check my memory’s seal/}).click();
 await expect(page.getByRole('menu')).toContainText('Sealed · 472 entries rechecked');
 expect((await callsOf(page)).some(c=>c.command==='memory_seal')).toBe(true);
});

test('Choose your AI lists every model on this Mac and switches to the one picked',async({page})=>{
 await open(page);
 await menu(page).click();
 await page.getByRole('menuitem',{name:/Choose your AI/}).click();
 const chooser=page.getByRole('complementary',{name:'Choose your AI'});
 await expect(chooser).toBeVisible();
 const pick=chooser.getByLabel('Model on this Mac');
 await expect(pick.locator('option')).toHaveText(['qwen3.6:35b-a3b-q4_K_M','gemma4:26b']);
 await pick.selectOption('gemma4:26b');
 await chooser.locator('.pickrow').getByRole('button',{name:'Use it'}).click();
 await expect(page.locator('.talk header')).toContainText('gemma4:26b on this Mac');
 const set=(await callsOf(page)).filter(c=>c.command==='ai_provider_set').at(-1)?.args.request;
 expect(set).toMatchObject({kind:'ollama',model:'gemma4:26b'});
});

test('a key for another service is saved for that service only',async({page})=>{
 await open(page);
 await menu(page).click();
 await page.getByRole('menuitem',{name:/Choose your AI/}).click();
 const chooser=page.getByRole('complementary',{name:'Choose your AI'});
 await chooser.getByText(/Another service/).click();
 await chooser.getByLabel('Service address').fill('https://openrouter.ai/api/v1');
 await chooser.getByLabel('Model').fill('some/model');
 await chooser.getByLabel('Key for this service').fill('sk-or-test-0123456789abcdefghij');
 await chooser.locator('form.other').getByRole('button',{name:'Use it'}).click();
 const calls=await callsOf(page);
 const key=calls.find(c=>c.command==='ai_key_set')?.args.request;
 expect(key).toMatchObject({kind:'open_ai',url:'https://openrouter.ai/api/v1'});
 const order=calls.map(c=>c.command);
 expect(order.indexOf('ai_key_set')).toBeLessThan(order.lastIndexOf('ai_provider_set'));
 await expect(page.locator('.talk header')).toContainText('some/model');
});

test('the Claude key is saved for Claude',async({page})=>{
 await open(page,{ai:false});
 const chooser=page.getByRole('complementary',{name:'Choose your AI'});
 await expect(chooser).toBeVisible();
 await chooser.getByLabel('AI key').fill('sk-ant-test-0123456789abcdefghij');
 await chooser.getByRole('button',{name:'Save'}).click();
 const key=(await callsOf(page)).find(c=>c.command==='ai_key_set')?.args.request;
 expect(key).toMatchObject({kind:'anthropic'});
 await expect(page.locator('.talk header')).toContainText('Claude');
});

test('Connect your AIs shows the exact entry before anything is written',async({page})=>{
 await open(page);
 await menu(page).click();
 await page.getByRole('menuitem',{name:/Connect your AIs/}).click();
 const card=page.locator('section',{has:page.locator('#ais')});
 await expect(card).toBeInViewport();
 await card.getByRole('button',{name:'Connect Claude Desktop'}).click();
 const entry=card.locator('pre.cmd').first();
 await expect(entry).toContainText('vestige-mcp');
 await expect(entry).toContainText('--data-dir');
 expect((await callsOf(page)).some(c=>c.command==='agents_connect')).toBe(false);
 await card.getByRole('button',{name:'Add it'}).click();
 await expect(card.locator('.ai.linked')).toContainText('saving to your Vestige');
 const connect=(await callsOf(page)).find(c=>c.command==='agents_connect')?.args.request;
 expect(connect).toEqual({id:'claude_desktop'});
 // Claude Code is added with its own command, never by editing its config.
 await expect(card.locator('.ai',{hasText:'Claude Code'}).locator('pre.cmd')).toContainText('claude mcp add --scope user vestige');
 await expect(card.locator('.ai',{hasText:'Cursor'})).toHaveCount(0);
});

test('Not now leaves the AI unconnected',async({page})=>{
 await open(page);
 await page.getByRole('button',{name:/Your universe/}).click();
 const card=page.locator('section',{has:page.locator('#ais')});
 await card.getByRole('button',{name:'Connect Claude Desktop'}).click();
 await card.getByRole('button',{name:'Not now'}).click();
 await expect(card.getByRole('button',{name:'Connect Claude Desktop'})).toBeVisible();
 expect((await callsOf(page)).some(c=>c.command==='agents_connect')).toBe(false);
});

test('people and places open their own memories',async({page})=>{
 await open(page);
 await menu(page).click();
 await page.getByRole('menuitem',{name:/People and places/}).click();
 const who=page.locator('section',{has:page.locator('#who')});
 await who.getByRole('button',{name:/Maya/}).click();
 await expect(who.locator('.entity')).toContainText('Bangkok Garden');
 await who.getByRole('button',{name:/Talk about Maya/}).click();
 await expect(page.getByLabel('Message')).toHaveValue('What do you remember about Maya?');
});

test('when Vestige isn’t answering, both rooms say so and offer the fix',async({page})=>{
 await open(page,{connected:false});
 await expect(page.locator('.talk header')).toContainText('Your Vestige isn\'t answering yet');
 await page.getByRole('button',{name:/Your universe/}).click();
 await expect(page.locator('.setup')).toContainText('Connect your memory');
 await expect(page.locator('.setup pre')).toContainText('vestige dashboard --no-open --port 3939');
});

test('with no AI chosen yet, Talk asks the person to choose one',async({page})=>{
 await open(page,{ai:false});
 const chooser=page.getByRole('complementary',{name:'Choose your AI'});
 await expect(chooser).toContainText('Free on this Mac');
 await expect(chooser.getByLabel('Model on this Mac')).toHaveValue('qwen3.6:35b-a3b-q4_K_M');
});

test('a kept conversation reads memory words back from the store, never from this Mac',async({page})=>{
 const thread=[
  {role:'user',text:'Maya told me she has a severe peanut allergy',turn:{model:'m',reply:'',saved:{id:'mem-0000000000000300',memory:'',tags:['person:Maya','allergy:peanut']},save_error:null,used:[],
   came_back:[{memory_id:'mem-0000000000000101',content:'',shared_entity:'person:Maya',reason:'r',old_score:2.4,new_score:3.6,receipt_id:'eff-000000000901'}]}},
  {role:'assistant',text:'That might connect to Bangkok Garden.',turn:{model:'m',reply:'That might connect to Bangkok Garden.',saved:null,save_error:null,used:['mem-0000000000000101'],
   came_back:[{memory_id:'mem-0000000000000101',content:'',shared_entity:'person:Maya',reason:'r',old_score:2.4,new_score:3.6,receipt_id:'eff-000000000901'}]}},
 ];
 await open(page,{thread});
 await expect(page.locator('aside.came').first()).toContainText('Dinner with Maya at Bangkok Garden');
});

test('a turn that fails says why and the next one works',async({page})=>{
 await open(page);
 await say(page,'fail: please');
 await expect(page.locator('article.user').last().locator('.note')).toContainText('Open Ollama');
 await say(page,'Lunch with Maya today was lovely');
 await expect(page.locator('article.reply').last()).toContainText('Got it.');
});

test('what the mind pulls up most never shows a count it doesn’t have',async({page})=>{
 await open(page);
 await page.getByRole('button',{name:/Your universe/}).click();
 const pulled=page.locator('section',{has:page.locator('#pulled')});
 await expect(pulled).toContainText('pulled up 3 times');
 await expect(pulled).toContainText('pulled up 1 time ');
 await expect(pulled).toContainText('70% strong');
 await expect(pulled).not.toContainText('undefined');
});

test('Open your dashboard asks the app to open it',async({page})=>{
 await open(page);
 await menu(page).click();
 await page.getByRole('menuitem',{name:/Open your dashboard/}).click();
 expect((await callsOf(page)).some(c=>c.command==='dashboard_open')).toBe(true);
});
