// The same heart and memory sky for WebViews without a WebGPU adapter.
// Decorative dust is procedural; memory lights always come from real records.
import {kindColor} from './palette';
import type {FieldMemory} from './engine';

function random(seed:number){return()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};}
const tau=Math.PI*2;
export class FallbackSky {
 private ctx:CanvasRenderingContext2D|null;
 private heart:{x:number;y:number;z:number;phase:number;size:number}[]=[];
 private dust:{x:number;y:number;phase:number;size:number}[]=[];
 private lights=new Map<string,{x:number;y:number;r:number}>();
 private sprite:HTMLCanvasElement;
 constructor(private canvas:HTMLCanvasElement,private reduced=false){
  this.ctx=canvas.getContext('2d');
  const r=random(0x5eed);
  for(let i=0;i<(reduced?1100:2400);i++){
   const t=r()*tau,f=Math.pow(r(),.32);
   this.heart.push({x:16*Math.sin(t)**3*f*.01625,y:-(13*Math.cos(t)-5*Math.cos(2*t)-2*Math.cos(3*t)-Math.cos(4*t))*f*.01625-.04,z:(r()-.5)*.15,phase:r()*tau,size:.5+r()*.8});
  }
  for(let i=0;i<(reduced?450:1000);i++)this.dust.push({x:r(),y:r(),phase:r()*tau,size:.25+r()*.8});
  this.sprite=document.createElement('canvas');this.sprite.width=this.sprite.height=32;
  const s=this.sprite.getContext('2d')!;
  const glow=s.createRadialGradient(16,16,0,16,16,16);
  glow.addColorStop(0,'#faf0ff');glow.addColorStop(.12,'#d9aaff');glow.addColorStop(.35,'#a45affaa');glow.addColorStop(1,'#7738ee00');
  s.fillStyle=glow;s.fillRect(0,0,32,32);
 }
 draw(time:number,opts:{panel:number;room:string;memories:FieldMemory[]}){
  const c=this.ctx;if(!c)return;
  const w=innerWidth,h=innerHeight,dpr=Math.min(devicePixelRatio||1,2);
  if(this.canvas.width!==Math.round(w*dpr)||this.canvas.height!==Math.round(h*dpr)){this.canvas.width=Math.round(w*dpr);this.canvas.height=Math.round(h*dpr);}
  c.setTransform(dpr,0,0,dpr,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';c.clearRect(0,0,w,h);
  const open=opts.room==='talk'&&opts.panel>0?opts.panel:w;
  const cx=open/2,cy=h*.51,unit=Math.min(open,h)*.72;
  const t=this.reduced?0:time/1000;
  const nebula=(x:number,y:number,r:number,color:string)=>{const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,'#13052300');c.fillStyle=g;c.fillRect(0,0,w,h);};
  nebula(cx,cy,Math.max(open,h)*.7,'#36116b88');nebula(cx+open*.22,cy-h*.22,Math.max(open,h)*.52,'#50228c55');
  c.globalCompositeOperation='lighter';
  for(const p of this.dust){
   const drift=this.reduced?0:Math.sin(t*.05+p.phase)*5;
   c.globalAlpha=.18+.42*(.5+.5*Math.sin(t*.4+p.phase));
   const s=p.size*3;c.drawImage(this.sprite,p.x*w+drift,p.y*h,s,s);
  }
  // A slowly turning cloud around the heart gives the universe its depth.
  for(let i=0;i<400;i++){
   const p=this.dust[i%this.dust.length],angle=p.phase+t*.025;
   const radius=(.36+p.x*.65)*unit;
   const x=cx+Math.cos(angle)*radius,y=cy+Math.sin(angle)*radius*.46;
   c.globalAlpha=.12+p.y*.28;const s=1.5+p.size*3;c.drawImage(this.sprite,x-s/2,y-s/2,s,s);
  }
  const beat=1+(this.reduced?0:.028*Math.sin(t*2.5)+.012*Math.sin(t*5));
  const lean=this.reduced?0:Math.sin(t*.15)*.18;
  const halo=c.createRadialGradient(cx,cy,0,cx,cy,unit*.43);
  halo.addColorStop(0,'#a158ff32');halo.addColorStop(.55,'#8d36eb18');halo.addColorStop(1,'#6d24c900');
  c.globalAlpha=1;c.fillStyle=halo;c.fillRect(0,0,w,h);
  for(const p of this.heart){
   const x=cx+(p.x*Math.cos(lean)+p.z*Math.sin(lean))*unit*beat;
   const y=cy+p.y*unit*beat;
   const size=p.size*(2.2+(p.z+.075)*7);
   c.globalAlpha=.36+.42*(.5+.5*Math.sin(t*.7+p.phase));
   c.drawImage(this.sprite,x-size/2,y-size/2,size,size);
  }
  this.lights.clear();
  opts.memories.slice(0,80).forEach((m,i)=>{
   let hash=2166136261;for(const ch of m.id)hash=Math.imul(hash^ch.charCodeAt(0),16777619);
   const angle=(hash>>>0)/4294967296*tau+t*.012;
   const radius=unit*(.4+(i%5)*.12);
   const x=cx+Math.cos(angle)*radius,y=cy+Math.sin(angle)*radius*.63;
   const size=3+Math.min(1,Math.max(0,m.retention))*3;
   this.lights.set(m.id,{x,y,r:size});
   const g=c.createRadialGradient(x,y,0,x,y,size*5);g.addColorStop(0,kindColor(m.nodeType));g.addColorStop(.2,kindColor(m.nodeType)+'aa');g.addColorStop(1,kindColor(m.nodeType)+'00');
   c.globalAlpha=.8;c.fillStyle=g;c.fillRect(x-size*5,y-size*5,size*10,size*10);
   c.globalAlpha=1;c.fillStyle='#f5ecff';c.beginPath();c.arc(x,y,1.2,0,tau);c.fill();
  });
  c.globalCompositeOperation='source-over';c.globalAlpha=1;
 }
 pick(x:number,y:number){for(const [id,p] of this.lights)if(Math.hypot(x-p.x,y-p.y)<p.r+9)return id;return null;}
}
