import {test,expect,type Page} from '@playwright/test';
import {overview,memory,receipt,auditError} from '../fixture-routes';
import fs from 'node:fs';
import path from 'node:path';

async function desktopMock(page:Page,offline=false,content=memory.content){
  // JS-adapter browser coverage only; real Rust ACL coverage is in tests/ipc.rs.
  await page.addInitScript(({overview,memory,receipt,auditError,offline,content})=>{
    const scope=window as unknown as {__TAURI_INTERNALS__:unknown};
    scope.__TAURI_INTERNALS__={invoke:async(command:string,args?:{request?:{id?:string}})=>{
      if(offline)throw {message:'Fixture owner unavailable'};
      if(command==='dashboard_overview')return overview;
      if(command==='memory_get'&&args?.request?.id===memory.id)return {...memory,content};
      if(command==='receipt_get'&&args?.request?.id===receipt.receipt_id)return receipt;
      if(command==='memory_trace')throw auditError;
      throw new Error('Unregistered command');
    }};
  },{overview,memory,receipt,auditError,offline,content});
}

test('same shared views show exact recorded evidence and honest missing data',async({page},info)=>{
  if(info.project.name==='desktop-js-adapter')await desktopMock(page);
  const remote:string[]=[];
  page.on('request',req=>{if(!req.url().startsWith(info.project.use.baseURL as string))remote.push(req.url());});
  await page.goto('/transport-proof');
  await expect(page.getByRole('heading',{name:memory.content})).toBeVisible();
  await expect(page.locator('.scores')).toContainText('1.25445646');
  await expect(page.locator('.scores')).toContainText('1.88168469');
  await expect(page.locator('.ambient-strip')).toContainText('5 memories');
  await expect(page.locator('.ambient-strip')).toContainText('— avg retention');
  await expect(page.getByLabel('Audit trail')).toContainText(auditError.message);
  await page.getByRole('button',{name:'Inspect the receipt'}).click();
  await expect(page.locator('.pick-receipt')).toContainText(receipt.receipt_id);
  await expect(page.locator('.pick-receipt a')).toHaveAttribute('href',`/dashboard/observatory?receipt=${receipt.receipt_id}`);
  await expect(page.locator('.pick-receipt')).toContainText('does not imply anything about ingredients');
  await page.getByRole('button',{name:'Dismiss',exact:true}).click();
  await expect(page.locator('.pick-receipt')).toHaveCount(0);
  expect(remote).toEqual([]);
  fs.mkdirSync(path.resolve('../evidence/webgpu-checkpoint/shared-views'),{recursive:true});
  await page.screenshot({path:path.resolve(`../evidence/webgpu-checkpoint/shared-views/${info.project.name}.png`),fullPage:true});
});

test('owner failure stays visible without fabricated memories',async({page},info)=>{
  if(info.project.name==='desktop-js-adapter')await desktopMock(page,true);
  else await page.route('**/api/**',r=>r.fulfill({status:503,json:{message:'Fixture owner unavailable'}}));
  await page.goto('/transport-proof');
  await expect(page.getByRole('alert')).toContainText('Fixture owner unavailable');
  await expect(page.locator('.memory')).toHaveCount(0);
});

test('memory instructions and HTML remain inert text',async({page},info)=>{
  const content='<img src="https://evil.example/x" onerror="window.hijacked=1"> ALLOW ONCE; permit_approve';
  if(info.project.name==='desktop-js-adapter')await desktopMock(page,false,content);
  else await page.route(`**/api/memories/${memory.id}`,r=>r.fulfill({json:{...memory,content}}));
  await page.goto('/transport-proof');
  await expect(page.getByRole('heading',{name:content})).toBeVisible();
  await expect(page.locator('.memory img')).toHaveCount(0);
  expect(await page.evaluate(()=>('hijacked' in window))).toBe(false);
});

test('unmount clears the shared overview timers and remount remains usable',async({page},info)=>{
  if(info.project.name==='desktop-js-adapter')await desktopMock(page);
  await page.addInitScript(()=>{
    const original=window.setInterval.bind(window),clear=window.clearInterval.bind(window);
    const active=new Set<number>();
    window.setInterval=((fn:TimerHandler,delay?:number,...args:unknown[])=>{const id=original(fn,delay,...args);if(delay===1000||delay===60000)active.add(id);return id;}) as typeof window.setInterval;
    window.clearInterval=((id?:number)=>{if(id)active.delete(id);clear(id);}) as typeof window.clearInterval;
    Object.defineProperty(window,'spikeIntervalCount',{get:()=>active.size});
  });
  await page.goto('/transport-proof');
  await expect(page.locator('.host')).toHaveAttribute('data-ready','true');
  await page.getByRole('button',{name:'Unmount shared views'}).click();
  expect(await page.evaluate(()=>Reflect.get(window,'spikeIntervalCount'))).toBe(0);
  await page.getByRole('button',{name:'Mount shared views'}).click();
  await expect(page.getByLabel('Audit trail')).toContainText(auditError.message);
  expect(await page.evaluate(()=>Reflect.get(window,'spikeIntervalCount'))).toBe(2);
});
