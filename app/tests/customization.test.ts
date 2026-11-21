import {beforeEach,afterEach,expect,it,vi} from 'vitest';
beforeEach(()=>{
 vi.resetModules();const values=new Map<string,string>();
 vi.stubGlobal('localStorage',{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value)});
 vi.stubGlobal('matchMedia',()=>({matches:false}));
});
afterEach(()=>vi.unstubAllGlobals());
it('keeps names, reply choices and topic boundaries after reopening',async()=>{
 const {savePersona}=await import('../src/lib/persona.svelte');
 const {savePrefs}=await import('../src/lib/prefs.svelte');
 savePersona({user:' Taylor ',companion:' Nova '});
 savePrefs({tone:'calm',length:'short',avoid:[' work on weekends '],keepChats:false});
 vi.resetModules();
 expect((await import('../src/lib/persona.svelte')).persona).toMatchObject({user:'Taylor',companion:'Nova'});
 const reopened=await import('../src/lib/prefs.svelte');
 expect(reopened.prefs.keepChats).toBe(false);
 expect(reopened.style()).toEqual({tone:'calm',length:'short',avoid:['work on weekends']});
});
it('applies the saved motion choice after reopening',async()=>{
 const {motion,saveMotion}=await import('../src/lib/motion.svelte');
 saveMotion('reduced');expect(motion.reduced).toBe(true);
 vi.resetModules();const reopened=await import('../src/lib/motion.svelte');
 expect(reopened.motion.reduced).toBe(true);
 reopened.saveMotion('full');expect(reopened.motion.reduced).toBe(false);
});
it('skips travelling orbs when Reduced is chosen inside the app',async()=>{
 const {saveMotion}=await import('../src/lib/motion.svelte');saveMotion('reduced');
 const createElement=vi.fn(),dock=vi.fn();
 vi.stubGlobal('document',{createElement});
 const {fly}=await import('../src/lib/mind/flight');
 await fly({from:{x:0,y:0,r:4},to:()=>({x:100,y:100,r:4}),onDock:dock});
 expect(dock).toHaveBeenCalledOnce();expect(createElement).not.toHaveBeenCalled();
});
it('uses safe defaults with broken stored customization',async()=>{
 localStorage.setItem('vestige.prefs.v1','{"tone":"invalid","length":"invalid","avoid":null}');
 localStorage.setItem('vestige.persona.v1','broken JSON');
 const {prefs}=await import('../src/lib/prefs.svelte');
 expect(prefs).toMatchObject({tone:'warm',length:'balanced',avoid:[],keepChats:true,askFollowUp:true,customInstructions:''});
 expect((await import('../src/lib/persona.svelte')).persona.companion).toBe('Stara');
});
it('keeps custom personality instructions and follow-up preference after reopening',async()=>{
 const {savePrefs}=await import('../src/lib/prefs.svelte');
 savePrefs({askFollowUp:false,customInstructions:'  Be crisp, poetic, and challenge blind spots gently.  '});
 vi.resetModules();
 const reopened=await import('../src/lib/prefs.svelte');
 expect(reopened.prefs.askFollowUp).toBe(false);
 expect(reopened.prefs.customInstructions).toBe('Be crisp, poetic, and challenge blind spots gently.');
 expect(reopened.style()).toEqual({tone:undefined,length:undefined,avoid:[],askFollowUp:false,customInstructions:'Be crisp, poetic, and challenge blind spots gently.'});
});
