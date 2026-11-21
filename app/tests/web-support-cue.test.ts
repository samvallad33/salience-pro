import {expect,it} from 'vitest';
import {supportCue} from '../src/lib/web/support-cue';
it('keeps support links out of ordinary conversation',()=>{
 for(const text of ['My sister Mia gets scared easily.','Taking Mia to a haunted house.','This bug is killing me.','I am not suicidal.'])expect(supportCue(text)).toBe(false);
});
it('shows support links for direct personal distress language',()=>{
 for(const text of ['I want to die.','I might hurt myself.','I am suicidal.'])expect(supportCue(text)).toBe(true);
});
