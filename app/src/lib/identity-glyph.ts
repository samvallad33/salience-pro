// A stable celestial signature for a real identity tag. These are decorative
// marks, not inferred portraits or additional memory data.
export function identityGlyph(tag:string){
 let seed=2166136261;
 for(let i=0;i<tag.length;i++){seed^=tag.charCodeAt(i);seed=Math.imul(seed,16777619);}
 seed>>>=0;
 const kind=tag.split(':',1)[0];
 const hue=kind==='person'?264+seed%55:kind==='place'?174+seed%47:kind==='food'?8+seed%27:kind==='service'||kind==='file'||kind==='symbol'?214+seed%39:[245,278,315,194,347][seed%5];
 const accent=`hsl(${hue} 88% 77%)`,soft=`hsl(${hue} 94% 65% / .34)`;
 const family=(seed>>>6)%6,rotation=(seed>>>10)%72-36;
 const points=Array.from({length:4},(_,i)=>{
  const angle=(i*Math.PI*.56)+((seed>>>(i*5))&15)*.035;
  const radius=5+((seed>>>(i*4))&7)*.48;
  return {x:16+Math.cos(angle)*radius,y:16+Math.sin(angle)*radius,r:i===0?1.65:1.05+((seed>>>(i+9))&1)*.3};
 });
 return {accent,soft,family,rotation,points,path:points.map((p,i)=>`${i?'L':'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' '),duration:8+(seed%45)/10,delay:-(seed%70)/10};
}
