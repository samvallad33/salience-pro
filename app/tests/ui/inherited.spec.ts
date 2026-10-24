import {test} from '@playwright/test';
import {desktopHarness} from './harness';
// The original spec modules and helpers are imported byte-for-byte. A local
// fixture API target replaces the live-owner address; no owner store is opened.
process.env.VESTIGE_API_TARGET='http://127.0.0.1:4173';
test.beforeEach(async({page},info)=>{if(info.project.name==='desktop-js-adapter')await desktopHarness(page);});
await import('../../../packages/vestige-dashboard/e2e/organ-feed.spec');
await import('../../../packages/vestige-dashboard/e2e/organ-activation.spec');
