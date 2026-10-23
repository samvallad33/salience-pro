'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { selectBinary, assertRegularBinary } = require('../server/launcher.js');

const launcherSource = path.resolve(__dirname, '../server/launcher.js');

function fixture(t, binarySource) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vestige-launcher-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'server'));
  fs.copyFileSync(launcherSource, path.join(dir, 'server', 'launcher.js'));
  const relative = selectBinary(process.platform, process.arch);
  const binary = path.join(dir, ...relative.split('/'));
  if (binarySource !== undefined) {
    fs.mkdirSync(path.dirname(binary), { recursive: true });
    fs.writeFileSync(binary, `#!${process.execPath}\n${binarySource}`, { mode: 0o755 });
  }
  return { dir, binary, launcher: path.join(dir, 'server', 'launcher.js') };
}

test('fixed platform and architecture mapping rejects other targets', () => {
  assert.equal(selectBinary('darwin', 'arm64'), 'bin/darwin-arm64/vestige-mcp');
  assert.equal(selectBinary('darwin', 'x64'), 'bin/darwin-x64/vestige-mcp');
  assert.equal(selectBinary('win32', 'x64'), 'bin/win32-x64/vestige-mcp.exe');
  assert.throws(() => selectBinary('linux', 'x64'), /Unsupported/);
  assert.throws(() => selectBinary('win32', 'arm64'), /Unsupported/);
});

test('missing binary fails on stderr without protocol stdout', (t) => {
  const { launcher } = fixture(t);
  const result = spawnSync(process.execPath, [launcher], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Vestige launcher:/);
});

test('symlink binary and symlink directory are rejected', (t) => {
  const { dir, binary } = fixture(t, '');
  fs.rmSync(binary);
  fs.symlinkSync(launcherSource, binary);
  assert.throws(() => assertRegularBinary(dir, selectBinary(process.platform, process.arch)), /Unsafe binary file/);
  fs.rmSync(binary);
  fs.rmSync(path.dirname(binary), { recursive: true });
  fs.symlinkSync(path.join(dir, 'server'), path.dirname(binary));
  assert.throws(() => assertRegularBinary(dir, selectBinary(process.platform, process.arch)), /Unsafe binary directory/);
});

test('child owns stdout and inherits env, arguments and package cwd', (t) => {
  const { dir, launcher } = fixture(t, `process.stdout.write(JSON.stringify({optout:process.env.VESTIGE_BACKFILL_AUTOFIRE,cwd:process.cwd(),args:process.argv.slice(2)})+'\\n');`);
  const result = spawnSync(process.execPath, [launcher, '--data-dir', '/tmp/scratch'], {
    encoding: 'utf8',
    env: { ...process.env, VESTIGE_BACKFILL_AUTOFIRE: '0' },
  });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), { optout: '0', cwd: fs.realpathSync(dir), args: ['--data-dir', '/tmp/scratch'] });
});

test('child exit status is forwarded', (t) => {
  const { launcher } = fixture(t, 'process.exit(23);');
  const result = spawnSync(process.execPath, [launcher], { encoding: 'utf8' });
  assert.equal(result.status, 23);
});

test('termination signal is forwarded to the child', async (t) => {
  const { launcher } = fixture(t, `process.on('SIGTERM',()=>{process.stderr.write('received-SIGTERM\\n');process.exit(17)});process.stderr.write('ready\\n');setInterval(()=>{},1000);`);
  const child = spawn(process.execPath, [launcher], { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill('SIGKILL'));
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => {
    stderr += chunk;
    if (stderr.includes('ready\n')) child.kill('SIGTERM');
  });
  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  assert.equal(exitCode, 17);
  assert.match(stderr, /received-SIGTERM/);
});
