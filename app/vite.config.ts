import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { developmentAtlas } from './tests/dev-atlas.ts';
import { fixtureRoutes } from './tests/fixture-routes.ts';
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const isWeb=(mode:string)=>!['native','desktop','browser'].includes(mode)&&!process.env.VITEST;
const isolationHeaders={'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'};
export default defineConfig(({mode,command}) => ({
  plugins: [{name:'test-only-local-atlas',resolveId(id,importer){if(process.env.VITEST && id==='../../../../static/msdf/jetbrains-mono.json' && importer?.endsWith('/msdf-layout.test.ts'))return at('../../vestige-release-v5.0.1/apps/dashboard/static/msdf/jetbrains-mono.json');}},svelte(), tailwindcss(), ...(isWeb(mode)?[]:[fixtureRoutes(), developmentAtlas()])],
  define: { __WEB__:isWeb(mode), __DESKTOP__: mode === 'desktop' || mode === 'native', __NATIVE__: mode === 'native', __LOCAL_ATLAS__: !isWeb(mode)&&command === 'serve' },
  resolve: { dedupe: ['svelte'], alias: {
    '$lib/stores/api': at('./src/lib/dashboard-adapter.ts'),
    '$lib/stores/websocket': at('./src/lib/telemetry.ts'),
    '$lib': at('../packages/vestige-dashboard/src/lib'),
    '$types': at('../packages/vestige-dashboard/src/lib/types'),
    '$components': at('../packages/vestige-dashboard/src/lib/components'),
    '$app/navigation': at('./src/lib/navigation.ts'),
    '$app/stores': at('./src/lib/navigation.ts'),
    '$app/environment': at('./src/lib/environment.ts'),
    'three/webgpu': at('./node_modules/three/build/three.webgpu.js'),
    'three/tsl': at('./node_modules/three/build/three.tsl.js'),
    'three/examples': at('./node_modules/three/examples'),
    'three/addons': at('./node_modules/three/examples/jsm'),
    'three': at('./node_modules/three/build/three.module.js'),
    'mediabunny': at('./node_modules/mediabunny/dist/modules/src/index.js'),
    'tailwindcss': at('./node_modules/tailwindcss'),
    '@sveltejs/kit': at('./node_modules/@sveltejs/kit/src/exports/index.js'),
    '$stores/api': at('./src/lib/dashboard-adapter.ts'),
    '$stores/websocket': at('./src/lib/telemetry.ts'),
    '$stores': at('../packages/vestige-dashboard/src/lib/stores'),
    '$app/paths': at('./src/lib/paths.ts'),
    'vitest': at('./node_modules/vitest/dist/index.js'),
  } },
  server: {host: '127.0.0.1', strictPort: true, headers:isolationHeaders, fs:{ allow:[at('..')] }},
  preview:{headers:isolationHeaders},
  build: {outDir: isWeb(mode)?'dist':mode === 'browser' ? 'build-browser' : 'build'},
  test: {include:['tests/**/*.test.ts','../packages/vestige-dashboard/src/**/*.test.ts'], environment:'node'},
}));
