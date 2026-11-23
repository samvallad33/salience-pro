// iOS moves/shrinks the visual viewport for its keyboard, without resizing vh.
// Keep the field and the composer in the same visible coordinate space.
export const mobileSkyHeight=(height:number)=>Math.min(Math.max(0,height-160),Math.max(110,height*(height>520?.30:.38)));
export const TYPING_DOCK_HEIGHT=136;
export function mobileHeart(width:number,height:number,openOrComposing:number|boolean=false,composingArg?:boolean){
 const composing=typeof openOrComposing==='boolean'?openOrComposing:(composingArg??false);
 const sky=mobileSkyHeight(height);
 const open=typeof openOrComposing==='number'?Math.max(0,openOrComposing):Math.max(0,height-TYPING_DOCK_HEIGHT);
 return {x:width*.5,y:composing?open*.52:sky*(sky<150?.7:height>520?.61:.62),unit:composing?Math.min(width*.64,open*.68):Math.min(width*(height>520?.72:.7),sky*(height>520?.80:.85))};
}
export function visibleLayout(width:number,height:number,offsetTop:number,layoutHeight:number,editing:boolean){
 const phone=width<768;
 const compact=phone&&editing&&(layoutHeight-height>120||height<520);
 const sky=phone?mobileSkyHeight(height):0;
 // Safari can keep an old keyboard offset after dismissal. It must not push
 // the next page below the screen once the full viewport has returned.
 return {height,top:Math.min(Math.max(0,offsetTop),Math.max(0,layoutHeight-height)),sky,compact};
}

export function followViewport(root:HTMLElement,win:Window=window,onCompose?:(composing:boolean)=>void){
 const viewport=win.visualViewport;
 let expandedHeight=Math.max(win.innerHeight,viewport?.height??0);
 let lastWidth=win.innerWidth;
 let composingBefore=false;
 let settled:ReturnType<typeof setTimeout>|undefined;
 const update=()=>{
  // A pinch changes the visual viewport without changing the page's layout.
  // Resizing the field here would lift its centre and every memory orb.
  if(viewport&&Math.abs((viewport.scale??1)-1)>.02)return;
  const active=win.document.activeElement;
  const editable=active instanceof HTMLElement&&!active.closest?.('[hidden],[inert]');
  const editing=editable&&(active.matches('textarea,input')||active.isContentEditable);
  const height=viewport?.height??win.innerHeight;
  if(win.innerWidth!==lastWidth){expandedHeight=Math.max(win.innerHeight,height);lastWidth=win.innerWidth;}
  else expandedHeight=Math.max(expandedHeight,win.innerHeight,height);
  // WebKit can pan the entire fixed app while reporting offsetTop=0. Measure
  // an unshifted app root too, rather than mistaking that pan for empty space.
  const appTop=win.document.getElementById?.('app')?.getBoundingClientRect().top??0;
  const pan=Math.max(viewport?.offsetTop??0,-appTop,0);
  const view=visibleLayout(win.innerWidth,height,pan,expandedHeight,editing);
  const composing=view.compact&&editable&&active.matches('[data-stara-compose]');
  const set=(key:string,value:string)=>{if(root.style.getPropertyValue?.(key)!==value)root.style.setProperty(key,value);};
  set('--view-h',`${view.height}px`);
  set('--view-top',`${view.top}px`);
  set('--sky-h',`${composing?Math.max(0,view.height-TYPING_DOCK_HEIGHT):view.sky}px`);
  root.classList.toggle('keyboard-open',view.compact);
  root.classList.toggle('composing',composing);
  // The document is not a chat scroller. Only the thread and modal contents
  // scroll; undo Safari's automatic document scroll without moving either.
  if(win.innerWidth<768&&Math.abs(win.scrollY||0)>0)win.scrollTo(0,0);
  if(composing!==composingBefore){composingBefore=composing;onCompose?.(composing);}
 };
 // Layout must recover even when the GPU is busy and animation frames stall.
 const schedule=()=>update();
 // Some Safari versions publish the final keyboard size after focus has fired.
 const focus=()=>{schedule();clearTimeout(settled);settled=setTimeout(schedule,350);};
 update();
 viewport?.addEventListener('resize',schedule);
 viewport?.addEventListener('scroll',schedule);
 win.addEventListener('resize',schedule);
 win.addEventListener('scroll',schedule);
 win.document.addEventListener('focusin',focus);
 win.document.addEventListener('focusout',focus);
 return()=>{
  clearTimeout(settled);
  viewport?.removeEventListener('resize',schedule);
  viewport?.removeEventListener('scroll',schedule);
  win.removeEventListener('resize',schedule);
  win.removeEventListener('scroll',schedule);
  win.document.removeEventListener('focusin',focus);
  win.document.removeEventListener('focusout',focus);
  for(const key of ['--view-h','--view-top','--sky-h'])root.style.removeProperty(key);
  root.classList.remove('keyboard-open');root.classList.remove('composing');
 };
}
