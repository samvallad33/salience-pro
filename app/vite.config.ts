import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import { fixtureRoutes } from './tests/fixture-routes.ts';
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig(({mode}) => ({
  plugins: [svelte(), fixtureRoutes()],
  define: { __DESKTOP__: mode === 'desktop' },
  resolve: { dedupe: ['svelte'], alias: {
    '$stores/api': at('./src/lib/dashboard-adapter.ts'),
    '$stores/websocket': at('./src/lib/telemetry.ts'),
    '$app/paths': at('./src/lib/paths.ts'),
    'vitest': at('./node_modules/vitest/dist/index.js'),
  } },
  server: {host: '127.0.0.1', strictPort: true, fs:{ allow:[at('..')] }},
  build: {outDir: mode === 'desktop' ? 'build' : 'build-browser'},
  test: {include:['tests/**/*.test.ts','../packages/vestige-dashboard/src/**/*.test.ts'], environment:'node'},
}));
