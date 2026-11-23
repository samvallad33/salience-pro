import {afterEach,describe,expect,it,vi} from 'vitest';
import {followViewport,visibleLayout,mobileHeart,TYPING_DOCK_HEIGHT} from '../src/lib/mind/viewport';

afterEach(()=>vi.unstubAllGlobals());
describe('phone keyboard layout',()=>{
 it.each([[390,400,238,760],[375,330,120,667],[430,455,0,850],[667,270,0,390]])('keeps the heart and a usable composer in the visible area (%i × %i)',(width,height,top,layoutHeight)=>{
  const view=visibleLayout(width,height,top,layoutHeight,true);
  const heart=mobileHeart(width,height);
  const heartRadius=heart.unit*.26;
  expect(heart.y-heartRadius).toBeGreaterThan(50);
  expect(heart.y+heartRadius).toBeLessThan(view.sky);
  expect(height-view.sky).toBeGreaterThanOrEqual(160);
  expect(view.top).toBe(top);
  expect(view.compact).toBe(true);
 });
 it('leaves desktop layout alone and does not treat pinch zoom as keyboard input',()=>{
  expect(visibleLayout(1440,500,80,1000,true)).toMatchObject({sky:0,compact:false});
  expect(visibleLayout(390,400,100,760,false).compact).toBe(false);
  expect(visibleLayout(390,760,238,760,true).top).toBe(0);
 });
 it.each([270,330,400,455])('keeps the larger typing heart above the composer in %i visible pixels',height=>{
  const heart=mobileHeart(390,height,true);
  expect(heart.y-heart.unit*.26).toBeGreaterThan(0);
  expect(heart.y+heart.unit*.26).toBeLessThan(height-TYPING_DOCK_HEIGHT);
 });
 it('follows Safari visual-only resize and panning, restores after dismissal, and removes listeners',()=>{
  class Input {isContentEditable=false;compose=false;hidden=false;closest(){return this.hidden?{}:null;}matches(selector:string){return selector==='[data-stara-compose]'?this.compose:true;}}
  vi.stubGlobal('HTMLElement',Input);
  const viewport=Object.assign(new EventTarget(),{height:760,offsetTop:0,scale:1});
  const doc=Object.assign(new EventTarget(),{activeElement:null as Input|null});
  const win=Object.assign(new EventTarget(),{visualViewport:viewport,document:doc,innerWidth:390,innerHeight:760,requestAnimationFrame:vi.fn(),cancelAnimationFrame:vi.fn()});
  const props=new Map<string,string>();const classes=new Set<string>();
  const root={style:{getPropertyValue:(key:string)=>props.get(key),setProperty:(key:string,value:string)=>props.set(key,value),removeProperty:(key:string)=>props.delete(key)},classList:{toggle:(key:string,on:boolean)=>on?classes.add(key):classes.delete(key),remove:(key:string)=>classes.delete(key)}};
  const compose=vi.fn();
  const stop=followViewport(root as unknown as HTMLElement,win as unknown as Window,compose);
  expect(props.get('--view-h')).toBe('760px');
  const anchored=[...props.entries()];viewport.scale=2;viewport.height=380;viewport.offsetTop=110;
  viewport.dispatchEvent(new Event('resize'));viewport.dispatchEvent(new Event('scroll'));
  expect([...props.entries()]).toEqual(anchored);expect(classes.has('keyboard-open')).toBe(false);
  viewport.scale=1;viewport.height=760;viewport.offsetTop=0;
  doc.activeElement=new Input();viewport.height=400;viewport.offsetTop=238;
  viewport.dispatchEvent(new Event('resize'));viewport.dispatchEvent(new Event('scroll'));
  expect(win.requestAnimationFrame).not.toHaveBeenCalled();
  expect(props.get('--view-h')).toBe('400px');expect(props.get('--view-top')).toBe('238px');
  expect(classes.has('keyboard-open')).toBe(true);
  doc.activeElement.compose=true;viewport.dispatchEvent(new Event('scroll'));
  expect(classes.has('composing')).toBe(true);expect(props.get('--sky-h')).toBe('264px');
  expect(compose).toHaveBeenLastCalledWith(true);
  // Route switches can hide a textarea before Safari delivers its blur event.
  doc.activeElement.hidden=true;viewport.dispatchEvent(new Event('resize'));
  expect(classes.has('composing')).toBe(false);expect(props.get('--sky-h')).toBe('152px');
  expect(compose).toHaveBeenLastCalledWith(false);
  doc.activeElement.hidden=false;viewport.height=760;viewport.offsetTop=238;
  viewport.dispatchEvent(new Event('resize'));
  expect(props.get('--view-h')).toBe('760px');expect(classes.has('keyboard-open')).toBe(false);
  expect(classes.has('composing')).toBe(false);
  expect(props.get('--view-top')).toBe('0px');
  stop();const calls=compose.mock.calls.length;
  viewport.dispatchEvent(new Event('resize'));doc.dispatchEvent(new Event('focusin'));
  expect(compose).toHaveBeenCalledTimes(calls);expect(props.size).toBe(0);
 });
 it('handles a shrinking layout viewport and native page pan without requiring a manual scroll',()=>{
  class Input {isContentEditable=false;closest(){return null;}matches(){return true;}}
  vi.stubGlobal('HTMLElement',Input);
  let appTop=0;
  const viewport=Object.assign(new EventTarget(),{height:844,offsetTop:0});
  const doc=Object.assign(new EventTarget(),{activeElement:null as Input|null,getElementById:()=>({getBoundingClientRect:()=>({top:appTop})})});
  const win=Object.assign(new EventTarget(),{visualViewport:viewport,document:doc,innerWidth:390,innerHeight:844,scrollY:0,scrollTo:vi.fn()});
  const props=new Map<string,string>(),classes=new Set<string>();
  const root={style:{getPropertyValue:(k:string)=>props.get(k),setProperty:(k:string,v:string)=>props.set(k,v),removeProperty:(k:string)=>props.delete(k)},classList:{toggle:(k:string,on:boolean)=>on?classes.add(k):classes.delete(k),remove:(k:string)=>classes.delete(k)}};
  const stop=followViewport(root as unknown as HTMLElement,win as unknown as Window);
  // Taller iPhones can leave >520px above the keyboard. innerHeight also
  // shrinks, so comparing visualViewport only to innerHeight misses it.
  doc.activeElement=new Input();win.innerHeight=560;viewport.height=560;appTop=-84;win.scrollY=84;
  viewport.dispatchEvent(new Event('resize'));
  expect(classes.has('composing')).toBe(true);
  expect(props.get('--view-top')).toBe('84px');
  expect(props.get('--sky-h')).toBe('424px');
  expect(win.scrollTo).toHaveBeenLastCalledWith(0,0);
  // Dismissing the keyboard recovers even when WebKit retains a stale pan.
  win.innerHeight=844;viewport.height=844;win.scrollY=0;
  viewport.dispatchEvent(new Event('resize'));
  expect(classes.has('composing')).toBe(false);expect(props.get('--view-top')).toBe('0px');
  stop();
 });
 it('reserves ~30% top sky for the centerpiece heartbeat and ~70% height for visible chat on portrait phones',()=>{
  for(const [width,height] of [[390,844],[430,932],[375,667]]){
   const view=visibleLayout(width,height,0,height,false);
   const heart=mobileHeart(width,height,false);
   const heartRadius=heart.unit*.26;
   expect(view.sky/height).toBeCloseTo(0.30,2);
   expect((height-view.sky)/height).toBeCloseTo(0.70,2);
   expect(heart.y-heartRadius).toBeGreaterThan(56);
   expect(heart.y+heartRadius).toBeLessThan(view.sky);
  }
 });
});
