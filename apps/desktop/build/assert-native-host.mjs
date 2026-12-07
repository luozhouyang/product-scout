import { existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Packaging gate: electron-builder would happily ship an app whose native-host
 * extraResource folder is empty. Refuse to package unless the exact pkg output
 * for this platform and architecture exists.
 */
const platformTag =
  process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'win' : 'linux';
const expectedBinary = `native-host-${platformTag}-${process.arch}${
  process.platform === 'win32' ? '.exe' : ''
}`;

const projectRoot = resolve(import.meta.dirname, '../../..');
const distDir = join(projectRoot, 'resources', 'native-host', 'dist');
const binaryPath = join(distDir, expectedBinary);

if (!existsSync(distDir) || !statSync(distDir).isDirectory()) {
  console.error(
    `Missing native host build directory: ${distDir}\n` +
      'Run `pnpm --filter @product-intelligence/native-host build` before packaging.',
  );
  process.exit(1);
}

if (!existsSync(binaryPath)) {
  console.error(
    `Missing native host binary for ${process.platform}/${process.arch}: ${binaryPath}\n` +
      'Run `pnpm --filter @product-intelligence/native-host build` before packaging.',
  );
  process.exit(1);
}

console.log(`Native host binary ready: ${expectedBinary}`);
