import {withDeadline} from './deadline';
export type BillingConfig={available:boolean;activationAvailable?:boolean;organization:string|null;benefit:string|null;checkout:string|null;portal:string|null;api:string;sandbox:boolean};
export type WebLicense={key:string;checkedAt:number;displayKey:string;expiresAtMs:number|null};
let config:Promise<BillingConfig>|undefined;
export function billingConfig(){
  return config??=withDeadline(async signal=>{
   const r=await fetch('/api/pro/config',{cache:'no-store',signal});
  if(!r.ok)throw new Error('Pro could not be loaded. Please try again.');
  return await r.json() as BillingConfig;
  },3000,'Pro could not be reached. Your saved memories stay yours.').catch(e=>{config=undefined;throw e;});
}
export async function validateLicense(key:string):Promise<WebLicense>{
 key=key.trim();
 if(!/^[A-Za-z0-9_-]{8,128}$/.test(key))throw new Error('Copy your Salience Pro license key from your Polar purchase.');
 const c=await billingConfig();
 if(!(c.activationAvailable??c.available)||!c.organization||!c.benefit)throw new Error('Web Pro activation is not available yet. Your Free memories stay yours.');
 // Polar documents this public endpoint for client apps. No seller secret is sent to a browser.
 const expected=c.sandbox?'https://sandbox-api.polar.sh':'https://api.polar.sh';
 if(c.api!==expected)throw new Error('Pro configuration could not be verified.');
 const response=await fetch(expected+'/v1/customer-portal/license-keys/validate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,organization_id:c.organization,benefit_id:c.benefit}),signal:AbortSignal.timeout(15000)});
 if([400,404,422].includes(response.status))throw Object.assign(new Error('That Pro key is not active. Check the key on your Polar purchase.'),{code:'pro_refused'});
 if(!response.ok)throw new Error('Polar could not check the key right now. Please try again.');
 const value=await response.json();
 const expires=value.expires_at==null?null:Date.parse(value.expires_at);
 if(value.status!=='granted'||value.organization_id!==c.organization||value.benefit_id!==c.benefit||(expires!==null&&(!Number.isFinite(expires)||expires<=Date.now())))throw Object.assign(new Error('This is not an active Salience Pro key for this product.'),{code:'pro_refused'});
 return {key,checkedAt:Date.now(),displayKey:typeof value.display_key==='string'?value.display_key:`••••${key.slice(-4)}`,expiresAtMs:expires};
}
export async function openBilling(which:'checkout'|'portal'){
 const c=await billingConfig();
 const value=c[which];
 if(!(which==='checkout'?c.available:(c.activationAvailable??c.available))||!value)throw new Error('This Polar page is not connected yet.');
 const url=new URL(value);
 const hosts=c.sandbox?['sandbox.polar.sh','sandbox-api.polar.sh']:['polar.sh','buy.polar.sh'];
 if(url.protocol!=='https:'||!hosts.includes(url.hostname)||url.username||url.password||url.port)throw new Error('This Polar page could not be verified.');
 location.assign(url.href);
 return true;
}
