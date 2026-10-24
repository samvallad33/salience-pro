import {test,expect} from '@playwright/test';
import {desktopHarness} from './harness';
import {captureErrors,expectNoErrors,sampleCanvas} from '../../../packages/vestige-dashboard/e2e/helpers/dashboard';
test.beforeEach(async({page},info)=>{if(info.project.name==='desktop-js-adapter')await desktopHarness(page);});
test('onboarding clearly names the missing connection without installing anything',async({page})=>{
 await page.goto('/dashboard/setup');
 await expect(page.getByRole('heading',{name:'Your memories have a home.'})).toBeVisible();
 await expect(page.locator('pre')).toHaveText('npx @vestige/init');
 await expect(page.locator('main')).toContainText('will not connect this preview automatically');
 await expect(page.locator('main button')).toHaveCount(0);
});
test('Memory Review shows the exact recorded change and cannot undo',async({page})=>{
 await page.goto('/dashboard/memory-review');
 const review=page.getByLabel('Memory Review adjustment');
 await expect(review).toContainText('1.25445646');await expect(review).toContainText('1.88168469');
 await expect(review).toContainText('eff-0000000000000017');
 await expect(page.getByRole('button',{name:'Undo · next milestone'})).toBeDisabled();
});
test('unconnected Operator never claims there are zero pending permits',async({page})=>{
 await page.goto('/dashboard/permits');await expect(page.locator('main')).toContainText('Pending permit status is unknown');
 await expect(page.locator('main button')).toHaveCount(0);
});
test('fixture feed has no fabricated live stream and still renders',async({page})=>{
 const errors=captureErrors(page);const sockets:string[]=[];page.on('websocket',s=>{if(s.url().endsWith('/ws'))sockets.push(s.url());});
 await page.goto('/dashboard/feed');await expect(page.locator('canvas').first()).toBeVisible();await page.waitForTimeout(1800);
 expect((await sampleCanvas(page)).rendered).toBe(true);expect(sockets).toEqual([]);expectNoErrors(errors);
});
