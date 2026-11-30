interface Env {POLAR_ORGANIZATION_ID?:string;POLAR_BENEFIT_ID?:string;POLAR_CHECKOUT_URL?:string;POLAR_PORTAL_URL?:string;POLAR_ENVIRONMENT?:string;POLAR_WEB_PRO_READY?:string;PRO_LEASE_PRIVATE_JWK?:string}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function polarURL(value:string|undefined,sandbox:boolean){
 try{const url=new URL(value??'');if(url.protocol!=='https:'||url.username||url.password||url.port)return null;
  return (sandbox?['sandbox.polar.sh','sandbox-api.polar.sh']:['polar.sh','buy.polar.sh']).includes(url.hostname)?url.href:null;
 }catch{return null;}
}
export function onRequestGet({env}:{env:Env}){
 const sandbox=env.POLAR_ENVIRONMENT==='sandbox';
 const organization=uuid.test(env.POLAR_ORGANIZATION_ID??'')?env.POLAR_ORGANIZATION_ID:null;
 const benefit=uuid.test(env.POLAR_BENEFIT_ID??'')?env.POLAR_BENEFIT_ID:null;
 const checkout=polarURL(env.POLAR_CHECKOUT_URL,sandbox);
 const portal=polarURL(env.POLAR_PORTAL_URL,sandbox);
 // Publishing a link is separate from confirming a saleable web offering.
 const available=env.POLAR_WEB_PRO_READY==='true'&&Boolean(env.PRO_LEASE_PRIVATE_JWK?.trim())&&!!organization&&!!benefit&&!!checkout;
 // Existing customers can use a real Polar key while new checkout stays gated.
 const activationAvailable=!!organization&&!!benefit;
 return Response.json({available,activationAvailable,organization,benefit,checkout:available?checkout:null,portal,api:sandbox?'https://sandbox-api.polar.sh':'https://api.polar.sh',sandbox},{headers:{'Cache-Control':'no-store'}});
}
