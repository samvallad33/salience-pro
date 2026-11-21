/** Runtime sizing only; never sent to a server. iPad desktop UA still uses WebKit. */
export function phoneRuntime(){
 if(typeof navigator==='undefined')return false;
 return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent??'')||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
}
