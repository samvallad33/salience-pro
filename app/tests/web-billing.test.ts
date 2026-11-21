import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {onRequestGet} from '../functions/api/pro/config';
const organization='fda84e25-7b55-4d67-916d-60ead04ff61f';
const benefit='32a8eda4-56cf-4a94-8228-792d324a519e';
const env={POLAR_ORGANIZATION_ID:organization,POLAR_BENEFIT_ID:benefit,POLAR_CHECKOUT_URL:'https://buy.polar.sh/polar_cl_example',POLAR_WEB_PRO_READY:'true'};
beforeEach(()=>vi.resetModules());afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
describe('Polar web configuration',()=>{
 it('times out stalled configuration and permits a later retry',async()=>{
  vi.useFakeTimers();vi.stubGlobal('fetch',vi.fn(()=>new Promise(()=>{})));
  const billing=await import('../src/lib/web/billing');const attempt=billing.billingConfig();
  const rejected=expect(attempt).rejects.toThrow('Pro could not be reached');
  await vi.advanceTimersByTimeAsync(3001);await rejected;
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({available:false})));
  expect(await billing.billingConfig()).toMatchObject({available:false});
 });
 it('stays closed with missing product details or without the launch switch',async()=>{
  expect((await onRequestGet({env:{}}).json()).available).toBe(false);
  expect((await onRequestGet({env:{...env,POLAR_WEB_PRO_READY:'false'}}).json()).checkout).toBeNull();
 });
 it('permits existing Polar licenses while new checkout remains closed',async()=>{
  const config=await onRequestGet({env:{...env,POLAR_WEB_PRO_READY:'false'}}).json();
  expect(config).toMatchObject({available:false,activationAvailable:true,checkout:null});
  expect((await onRequestGet({env:{}}).json()).activationAvailable).toBe(false);
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json(config)).mockResolvedValueOnce(Response.json({status:'granted',organization_id:organization,benefit_id:benefit,expires_at:null})));
  expect((await(await import('../src/lib/web/billing')).validateLicense('SALIENCE-TEST-KEY')).key).toBe('SALIENCE-TEST-KEY');
 });
 it('rejects external and mixed-environment checkout URLs',async()=>{
  for(const url of ['https://evil.test','https://buy.polar.sh.evil.test','javascript:alert(1)','https://sandbox.polar.sh/checkout/test','https://user:pass@buy.polar.sh/x'])expect((await onRequestGet({env:{...env,POLAR_CHECKOUT_URL:url}}).json()).available).toBe(false);
  expect((await onRequestGet({env}).json()).available).toBe(true);
 });
});
describe('Polar public client license validation',()=>{
 async function setup(value:unknown){
  const configuration=await onRequestGet({env}).json();
  const fetcher=vi.fn().mockResolvedValueOnce(Response.json(configuration)).mockResolvedValueOnce(Response.json(value));
  vi.stubGlobal('fetch',fetcher);return {billing:await import('../src/lib/web/billing'),fetcher};
 }
 it('accepts only a granted key for the exact organization and Pro benefit',async()=>{
  const {billing,fetcher}=await setup({status:'granted',organization_id:organization,benefit_id:benefit,display_key:'****-TEST',expires_at:null});
  expect((await billing.validateLicense('SALIENCE-TEST-KEY')).displayKey).toBe('****-TEST');
  expect(fetcher.mock.calls[1][0]).toBe('https://api.polar.sh/v1/customer-portal/license-keys/validate');
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({key:'SALIENCE-TEST-KEY',organization_id:organization,benefit_id:benefit});
 });
 it.each([{status:'revoked'}, {benefit_id:organization}, {organization_id:benefit}, {expires_at:'2020-01-01T00:00:00Z'}, {expires_at:'bad-date'}])('refuses an invalid entitlement (%j)',async override=>{
  const {billing}=await setup({status:'granted',organization_id:organization,benefit_id:benefit,expires_at:null,...override});
  await expect(billing.validateLicense('SALIENCE-TEST-KEY')).rejects.toMatchObject({code:'pro_refused'});
 });
});
