import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir:'tests/ui', fullyParallel:false, workers:1, reporter:[['list']],
  use:{channel:'chrome',headless:true,launchOptions:{args:['--enable-unsafe-webgpu']},viewport:{width:1440,height:1000},screenshot:'only-on-failure',trace:'retain-on-failure'},
  projects:[{name:'browser-http',use:{baseURL:'http://127.0.0.1:4173'},testIgnore:/companion/},{name:'desktop-js-adapter',use:{baseURL:'http://127.0.0.1:4174'},testIgnore:/companion/},
    // The Companion app (native mode) against the in-memory Vestige in tests/ui/companion-harness.ts.
    {name:'companion',use:{baseURL:'http://127.0.0.1:4177'},testMatch:/companion\.spec\.ts/}],
  webServer:[
    {command:'npm run dev -- --mode browser --port 4173',url:'http://127.0.0.1:4173',reuseExistingServer:false},
    {command:'npm run dev -- --mode desktop --port 4174',url:'http://127.0.0.1:4174',reuseExistingServer:false},
    {command:'npm run dev -- --mode native --port 4177',url:'http://127.0.0.1:4177',reuseExistingServer:false},
  ],
});
