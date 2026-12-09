#!/usr/bin/env node
import { spawn } from 'node:child_process';

/**
 * Local directory build for smoke tests.
 *
 * electron-builder auto-discovers a Developer ID certificate in the keychain
 * and can block on a signing/keychain prompt after the `.app` bundle has
 * already been written, so the command never returns. A `--dir` build is not
 * a distributable artifact: skip code signing here. Use the `package` script
 * (or CI with CSC_LINK/keychain) when a signed build is required.
 */
const env = { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' };
const binary = process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder';
const child = spawn(binary, ['--dir', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env,
  shell: process.platform === 'win32',
});

child.on('error', (error) => {
  console.error(error);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal !== null) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
