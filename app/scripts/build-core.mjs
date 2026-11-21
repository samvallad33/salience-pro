import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(__dirname, '..');
const repoDir = resolve(appDir, '..');
const crateDir = resolve(repoDir, 'crates/salience-web-core');
const outDir = resolve(appDir, 'src/lib/web/instant-core');
const wasmPackBin = resolve(appDir, 'node_modules/.bin', process.platform === 'win32' ? 'wasm-pack.cmd' : 'wasm-pack');
const wasmPack = existsSync(wasmPackBin)
  ? (process.platform === 'win32' ? `"${wasmPackBin}"` : wasmPackBin)
  : 'wasm-pack';

const env = {
  ...process.env,
  RUSTC_WRAPPER: '',
  RUSTFLAGS: [process.env.RUSTFLAGS, '-C target-feature=+simd128,+bulk-memory'].filter(Boolean).join(' ')
};

console.log('[build-core] Building salience-web-core with +simd128,+bulk-memory...');
const res = spawnSync(
  wasmPack,
  ['build', '../crates/salience-web-core', '--target', 'web', '--out-dir', '../../app/src/lib/web/instant-core', '--release'],
  { cwd: appDir, env, stdio: 'inherit', shell: process.platform === 'win32' }
);

if (res.status !== 0) {
  process.exit(res.status ?? 1);
}

const wasmFile = resolve(outDir, 'salience_web_core_bg.wasm');
if (existsSync(wasmFile)) {
  const bytes = statSync(wasmFile).size;
  console.log(`[build-core] salience_web_core_bg.wasm built: ${bytes} bytes (${(bytes / (1024 * 1024)).toFixed(2)} MB)`);
}
