import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Packaging gate: electron-builder would happily ship an app whose native-host
 * extraResource folder is empty. Refuse to package unless the pkg output for
 * this platform exists, so the installed extension cannot fail at runtime.
 */
const platformTag =
  process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'win' : 'linux';

const projectRoot = resolve(import.meta.dirname, '../../..');
const distDir = join(projectRoot, 'resources', 'native-host', 'dist');

if (!existsSync(distDir) || !statSync(distDir).isDirectory()) {
  console.error(
    `Missing native host build directory: ${distDir}\n` +
      'Run `pnpm --filter @product-intelligence/native-host build` before packaging.',
  );
  process.exit(1);
}

const prefix = `native-host-${platformTag}-`;
const binaries = readdirSync(distDir).filter((name) => name.startsWith(prefix));
if (binaries.length === 0) {
  console.error(
    `No ${prefix}* binary found in ${distDir}\n` +
      'Run `pnpm --filter @product-intelligence/native-host build` before packaging.',
  );
  process.exit(1);
}

console.log(`Native host binaries ready: ${binaries.join(', ')}`);
