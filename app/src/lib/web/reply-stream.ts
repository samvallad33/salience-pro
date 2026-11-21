// A deliberately small incremental JSON lexer. Only the FIRST property of the
// root object can produce a preview, and only when it is a string named reply.
// Never search ahead for a reply-shaped key inside metadata or reasoning.
type StringPrefix={value:string;next:number;closed:boolean;valid:boolean};
const whitespace=(char:string|undefined)=>char===' '||char==='\t'||char==='\r'||char==='\n';
const hex=(char:string)=>char.length===1&&((char>='0'&&char<='9')||(char>='a'&&char<='f')||(char>='A'&&char<='F'));
const simpleEscapes:Record<string,string>={'"':'"','\\':'\\','/':'/','b':'\b','f':'\f','n':'\n','r':'\r','t':'\t'};

function stringPrefix(text:string,start:number):StringPrefix{
 let value='',pendingHigh='',index=start+1;
 const result=(closed=false,valid=true):StringPrefix=>({value,next:index,closed,valid});
 const append=(unit:string)=>{
  const code=unit.charCodeAt(0);
  if(pendingHigh){
   if(code<0xdc00||code>0xdfff)return false;
   value+=pendingHigh+unit;pendingHigh='';return true;
  }
  if(code>=0xd800&&code<=0xdbff){pendingHigh=unit;return true;}
  if(code>=0xdc00&&code<=0xdfff)return false;
  value+=unit;return true;
 };
 while(index<text.length){
  const char=text[index++];
  if(char==='"')return result(!pendingHigh,!pendingHigh);
  if(char.charCodeAt(0)<0x20)return result(false,false);
  if(char!=='\\'){
   if(!append(char))return result(false,false);
   continue;
  }
  if(index===text.length)return result();
  const escape=text[index++];
  if(escape==='u'){
   const digits=text.slice(index,index+4);
   if([...digits].some(char=>!hex(char)))return result(false,false);
   if(digits.length<4)return result();
   index+=4;
   if(!append(String.fromCharCode(Number.parseInt(digits,16))))return result(false,false);
  }else{
   const decoded=simpleEscapes[escape];
   if(decoded===undefined||!append(decoded))return result(false,false);
  }
 }
 return result();
}

/** Read the complete Unicode prefix of a first-property JSON reply string.
 * Pass the accumulated model output, not an individual transport chunk.
 * Incomplete escapes/surrogate pairs are withheld. Invalid data stops at the
 * last decoded prefix; it is never scanned for another, reply-looking key.
 * Full response validation remains required before saving a finished turn. */
export function extractReplyPrefix(text:string):string{
 let index=0;
 const skip=()=>{while(whitespace(text[index]))index++;};
 skip();if(text[index++]!=='{')return '';
 skip();if(text[index]!=='"')return '';
 const key=stringPrefix(text,index);
 if(!key.valid||!key.closed||key.value!=='reply')return '';
 index=key.next;skip();if(text[index++]!==':')return '';
 skip();if(text[index]!=='"')return '';
 return stringPrefix(text,index).value;
}
