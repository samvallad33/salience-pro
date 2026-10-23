'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const BINARIES = Object.freeze({
  'darwin:arm64': 'bin/darwin-arm64/vestige-mcp',
  'darwin:x64': 'bin/darwin-x64/vestige-mcp',
  'win32:x64': 'bin/win32-x64/vestige-mcp.exe',
});

function selectBinary(platform, arch) {
  const relativePath = BINARIES[`${platform}:${arch}`];
  if (!relativePath) {
    throw new Error(`Unsupported platform/architecture: ${platform}/${arch}`);
  }
  return relativePath;
}

function assertRegularBinary(packageDir, relativePath) {
  const parts = relativePath.split('/');
  let current = packageDir;
  for (const part of parts.slice(0, -1)) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error(`Unsafe binary directory: ${current}`);
    }
  }
  const binary = path.join(current, parts[parts.length - 1]);
  const stat = fs.lstatSync(binary);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error(`Unsafe binary file: ${binary}`);
  }
  return binary;
}

function main() {
  const packageDir = path.resolve(__dirname, '..');
  let binary;
  try {
    binary = assertRegularBinary(packageDir, selectBinary(process.platform, process.arch));
  } catch (error) {
    process.stderr.write(`Vestige launcher: ${error.message}\n`);
    process.exitCode = 1;
    return;
  }

  const child = spawn(binary, process.argv.slice(2), {
    cwd: packageDir,
    env: process.env,
    stdio: 'inherit',
    shell: false,
    windowsHide: true,
  });

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => child.kill(signal));
  }
  child.on('error', (error) => {
    process.stderr.write(`Vestige launcher: could not start bundled server: ${error.message}\n`);
    process.exitCode = 1;
  });
  child.on('exit', (code, signal) => {
    const signalExit = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
    process.exitCode = code === null ? (signalExit[signal] || 1) : code;
  });
}

if (require.main === module) main();
module.exports = { selectBinary, assertRegularBinary };
