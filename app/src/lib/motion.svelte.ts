type Choice='full'|'reduced';
const KEY='vestige.motion.v1';
const system=()=>typeof matchMedia!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
function read():Choice{
 try{const value=JSON.parse(localStorage.getItem(KEY)??'null')?.motion;if(value==='full'||value==='reduced')return value;}catch{/* Use the device preference. */}
 return system()?'reduced':'full';
}
export const motion=$state({choice:read(),get reduced(){return this.choice==='reduced';}});
export function saveMotion(choice:Choice){
 motion.choice=choice;
 try{const value=JSON.parse(localStorage.getItem(KEY)??'{}');localStorage.setItem(KEY,JSON.stringify({...value,motion:choice}));}catch{/* Still applies for this visit. */}
}
