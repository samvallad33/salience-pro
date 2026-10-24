import {test,expect} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {desktopHarness,instrumentGPU} from './harness';
import {captureErrors,expectNoErrors,sampleCanvas,isAnimating} from '../../../packages/vestige-dashboard/e2e/helpers/dashboard';
const out=path.resolve('../evidence/webgpu-checkpoint');
test.beforeEach(async({page},info)=>{if(info.project.name==='desktop-js-adapter')await desktopHarness(page);await page.addInitScript(instrumentGPU);});
test('real Observatory stack renders the exact Maya record and survives resize and recreation',async({page},info)=>{
 const errors=captureErrors(page);const requests:{method:string;url:string}[]=[];
 page.on('request',r=>requests.push({method:r.method(),url:r.url()}));
 await page.goto('/dashboard/field');
 await expect(page.locator('.salience-root')).toHaveAttribute('data-renderer','webgpu');
 await expect(page.locator('.salience-evidence')).toContainText('1.25445646');
 await expect(page.locator('.salience-evidence')).toContainText('1.88168469');
 await expect(page.locator('.salience-evidence')).toHaveAttribute('data-receipt','eff-0000000000000017');
 await page.waitForTimeout(3500);
 const pixels=await sampleCanvas(page);expect(pixels.rendered).toBe(true);
 expect(await isAnimating(page)).toBe(true);
 await expect(page.locator('canvas').first()).toHaveAttribute('width','1440');
 fs.mkdirSync(out,{recursive:true});await page.screenshot({path:path.join(out,`${info.project.name}-webgpu.png`)});
 await page.setViewportSize({width:1100,height:800});
 await expect(page.locator('canvas').first()).toHaveAttribute('width','1100');
 await page.getByRole('link',{name:'observatory',exact:true}).click();
 await page.waitForTimeout(1500);
 await page.getByRole('link',{name:'field',exact:true}).click();
 await page.waitForTimeout(1500);
 const proof=await page.evaluate(()=>Reflect.get(window,'gpuProof'));
 expect(proof.submissions).toBeGreaterThan(30);expect(proof.devices).toBeGreaterThanOrEqual(3);
 expect(proof.shaderErrors).toEqual([]);expect(proof.uncaptured).toEqual([]);expect(proof.losses).toEqual([]);
 expectNoErrors(errors);
 expect(requests.filter(r=>r.method!=='GET')).toEqual([]);
 expect(requests.filter(r=>!r.url.startsWith(info.project.use.baseURL as string))).toEqual([]);
 if(info.project.name==='desktop-js-adapter'){
  expect(requests.filter(r=>r.url.includes('/api/'))).toEqual([]);
  const calls=await page.evaluate(()=>Reflect.get(window,'desktopCalls') as string[]);
  expect(calls.length).toBeGreaterThan(0);expect(calls.every(c=>['dashboard_overview','memory_get','memory_trace','receipt_get'].includes(c))).toBe(true);
 }
 fs.writeFileSync(path.join(out,`${info.project.name}-gpu.json`),JSON.stringify({pixels,proof,requests},null,2));
});
test('forced-off WebGPU uses actual 2D canvas and keeps exact receipt values',async({page},info)=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'gpu',{value:undefined,configurable:true}));
 await page.goto('/dashboard/field?webgpu=off');
 await expect(page.locator('.salience-root')).toHaveAttribute('data-renderer','canvas2d');
 await expect(page.getByRole('status')).toContainText('2D canvas');
 await expect(page.locator('.salience-evidence')).toHaveAttribute('data-receipt','eff-0000000000000017');
 expect(await page.locator('canvas').evaluate(c=>!!(c as HTMLCanvasElement).getContext('2d'))).toBe(true);
 expect((await sampleCanvas(page)).rendered).toBe(true);
 await page.screenshot({path:path.join(out,`${info.project.name}-fallback.png`)});
});
for(const route of ['cinema','importance','explore','feed','blackbox','patterns','activation']){
 test(`unchanged ${route} route mounts without GPU errors`,async({page})=>{
  const errors=captureErrors(page);await page.goto('/dashboard/'+route);await page.waitForTimeout(2200);
  await expect(page.locator('canvas').first()).toBeVisible();
  expect((await sampleCanvas(page)).rendered).toBe(true);expectNoErrors(errors);
 });
}
