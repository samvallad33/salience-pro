// UI visibility only, not a diagnosis or a clinical risk assessment.
export function supportCue(text:string){
 if(/\b(?:not suicidal|not going to (?:kill|hurt|harm) myself)\b/i.test(text))return false;
 // hardcode-scan: protocol (988 crisis safety lifeline UI trigger)
 return /\b(?:suicidal|(?:kill|hurt|harm) myself|end my life|want to die|wish i (?:was|were) dead)\b/i.test(text);
}
