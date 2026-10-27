// Test harness for the Engram Field. Synthetic memories live only here; the app
// feeds the engine the user's real store.
import {MindEngine, type FieldMemory} from './lib/mind/engine';
import {fly} from './lib/mind/flight';
import {tabAnchor} from './lib/mind/bus';

const q = new URLSearchParams(location.search);
const canvas = document.getElementById('c') as HTMLCanvasElement;
const status = document.getElementById('status')!;
const panel = document.getElementById('panel')!;
const bubble = document.getElementById('bubble')!;
const composer = document.getElementById('composer')!;
const engine = new MindEngine(canvas, {reduced: q.has('reduced')});
const day = (d: number) => new Date(Date.UTC(2026, 9, 24) - d * 864e5).toISOString();
const kinds = ['note', 'fact', 'event', 'decision', 'pattern', 'correction'];
const count = Math.max(4, Number(q.get('n') ?? 25));
const mems: FieldMemory[] = [];
for (let i = 0; i < count - 3; i++) mems.push({id: `mem-lab-${i}`, createdAt: day(i * 0.7 + 1), retention: 0.3 + ((i * 37) % 70) / 100, tags: [], nodeType: kinds[i % kinds.length]});
const dinner: FieldMemory = {id: 'mem-lab-dinner', createdAt: day(30), retention: 0.35, tags: ['person:Maya', 'place:Bangkok Garden'], nodeType: 'event'};
const coffee: FieldMemory = {id: 'mem-lab-coffee', createdAt: day(12), retention: 0.6, tags: ['person:Maya'], nodeType: 'event'};
const cursorMem: FieldMemory = {id: 'mem-lab-cursor', createdAt: day(3), retention: 0.7, tags: ['service:Cursor'], nodeType: 'fact'};
mems.push(dinner, coffee, cursorMem);

const place = () => engine.setPanel(panel.getBoundingClientRect().left, innerWidth < 900);
void engine.ok.then(ok => {
  status.textContent = ok ? `WebGPU running · ${mems.length} synthetic memories` : 'WebGPU unavailable';
  if (!ok) return;
  engine.setMemories(mems);
  place(); addEventListener('resize', place);
  engine.wake(); engine.loop();
});
addEventListener('pointermove', e => {
  const inside = e.clientX < panel.getBoundingClientRect().left;
  engine.setCursor(e.clientX, e.clientY, inside);
  engine.focus(inside ? engine.pick(e.clientX, e.clientY) : null);
});
composer.addEventListener('focus', () => engine.setTyping(true));
composer.addEventListener('blur', () => engine.setTyping(false));
composer.addEventListener('keydown', () => { const r = composer.getBoundingClientRect(); engine.keystroke(r.top + r.height / 2); });

document.getElementById('came')!.onclick = () => {
  if (!engine.swell(dinner.id, 'person:Maya')) return;
  setTimeout(() => {
    const v = engine.release(dinner.id);
    if (!v) return;
    void fly({from: v, to: () => tabAnchor(), tone: 'gold', duration: 1100,
      via: (f, t) => [{x: f.x, y: 6}, {x: t.x - 60, y: 6}],
      onDock: () => { const el = document.querySelector('.tab-orb') as HTMLElement; el.style.background = '#ffd58a'; el.style.boxShadow = '0 0 22px #ffd58a'; }});
  }, 2600);
};
document.getElementById('remember')!.onclick = () => {
  const m: FieldMemory = {id: `mem-lab-allergy-${Date.now()}`, createdAt: new Date().toISOString(), retention: 1, tags: ['person:Maya', 'allergy:peanut'], nodeType: 'fact'};
  const b = bubble.getBoundingClientRect();
  void fly({from: {x: b.left, y: b.top + b.height / 2, r: 5}, to: () => { const h = engine.heart(); return {x: h.x, y: h.y, r: 4}; }, tone: 'violet', duration: 700,
    via: (f, t) => [{x: f.x - 120, y: f.y}, {x: t.x + engine.heart().r + 160, y: t.y}],
    onDock: () => { engine.takeIn(); setTimeout(() => engine.born(m), 900); }});
};
document.getElementById('other')!.onclick = () => engine.comet({id: `mem-lab-other-${Date.now()}`, createdAt: new Date().toISOString(), retention: 0.8, tags: ['service:Cursor'], nodeType: 'fact'});
let thinking = false;
document.getElementById('think')!.onclick = () => { thinking = !thinking; engine.setThinking(thinking); };
let linked: number | null = null;
document.getElementById('link')!.onclick = () => {
  if (linked !== null) { engine.unthread(linked); engine.focus(null); linked = null; return; }
  const b = bubble.getBoundingClientRect();
  engine.focus(coffee.id);
  linked = engine.link(coffee.id, b.top + b.height / 2);
};
document.getElementById('wake')!.onclick = () => engine.wake();
let idle = false;
document.getElementById('idle')!.onclick = () => { idle = !idle; engine.setIdle(idle); };
