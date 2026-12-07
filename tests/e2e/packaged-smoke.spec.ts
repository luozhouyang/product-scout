import { _electron as electron, expect, test } from '@playwright/test';
import Database from 'better-sqlite3';
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

/**
 * Packaged-app smoke test.
 *
 * The packaged directory is produced by:
 *
 *   pnpm --filter @product-intelligence/desktop package --dir
 *
 * electron-builder writes into `apps/desktop/release`; the exact unpacked
 * folder differs per host (mac/mac-arm64, win-unpacked, linux-unpacked), so the
 * executable is discovered or supplied through `PI_PACKAGED_EXECUTABLE`.
 */
const PROJECT_ROOT = process.cwd();
const RELEASE_DIR = join(PROJECT_ROOT, 'apps', 'desktop', 'release');

function findExecutable(): string | undefined {
  const override = process.env['PI_PACKAGED_EXECUTABLE'];
  if (override !== undefined && override !== '' && existsSync(override)) {
    return override;
  }
  if (!existsSync(RELEASE_DIR)) {
    return undefined;
  }

  const candidates =
    process.platform === 'darwin'
      ? ['Product Intelligence.app/Contents/MacOS/Product Intelligence']
      : process.platform === 'win32'
        ? ['win-unpacked/Product Intelligence.exe']
        : ['linux-unpacked/product-intelligence', 'linux-unpacked/Product Intelligence'];

  for (const candidate of candidates) {
    const absolute = join(RELEASE_DIR, candidate);
    if (existsSync(absolute)) {
      return absolute;
    }
  }

  // electron-builder may place a mac app under `mac-arm64`/`mac` subfolders.
  const entries = readdirSync(RELEASE_DIR, { recursive: true, withFileTypes: true });
  const match = entries.find((entry) => {
    if (!entry.isFile()) {
      return false;
    }
    const relativePath = relative(RELEASE_DIR, join(entry.parentPath, entry.name));
    if (process.platform === 'darwin') {
      return (
        relativePath.endsWith('Product Intelligence.app/Contents/MacOS/Product Intelligence') ||
        relativePath.endsWith('Product Intelligence.app/Contents/MacOS/product-intelligence')
      );
    }
    return (
      relativePath.includes('unpacked') &&
      /product.intelligence|productintelligence/i.test(entry.name)
    );
  });
  return match === undefined ? undefined : join(match.parentPath, match.name);
}

async function waitForFile(filePath: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const info = await stat(filePath);
      if (info.isFile() && info.size > 0) {
        return;
      }
    } catch {
      // The app is still bootstrapping the database.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${filePath}`);
}

test('packaged desktop app boots, migrates the database and closes gracefully', async () => {
  const executablePath = findExecutable();
  if (executablePath === undefined) {
    test.skip(
      true,
      'No packaged app found. Run `pnpm --filter @product-intelligence/desktop package --dir` first.',
    );
    return;
  }

  const userDataDir = await mkdtemp(join(tmpdir(), 'product-intelligence-packaged-'));
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined;

  try {
    app = await electron.launch({
      executablePath,
      args: [`--user-data-dir=${userDataDir}`],
      env: { ...process.env, PI_USER_DATA_DIR: userDataDir },
    });

    const window = await app.firstWindow();
    await expect(window).toHaveTitle('Product Intelligence');
    await expect(window.locator('[data-slot="card"]').first()).toBeVisible({ timeout: 30_000 });

    const csp = await window.evaluate(
      () =>
        document
          .querySelector('meta[http-equiv="Content-Security-Policy"]')
          ?.getAttribute('content') ?? null,
    );
    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toContain('unsafe-eval');

    const databasePath = join(userDataDir, 'database', 'product-intelligence.sqlite');
    await waitForFile(databasePath);

    const info = await window.evaluate(async () => {
      const api = (
        window as unknown as {
          productIntelligence?: {
            app: { getInfo: () => Promise<{ isPackaged: boolean; userDataPath: string }> };
          };
        }
      ).productIntelligence;
      return api ? api.app.getInfo() : null;
    });
    expect(info?.isPackaged).toBe(true);
    // macOS reports `/private/var/...` while mkdtemp returns `/var/...`.
    expect(await realpath(info?.userDataPath ?? '')).toBe(await realpath(userDataDir));

    await app.close();
    app = undefined;

    const sqlite = new Database(databasePath, { readonly: true, fileMustExist: true });
    try {
      const migrations = sqlite
        .prepare('SELECT count(*) AS count FROM __drizzle_migrations')
        .get() as { count: number };
      expect(migrations.count).toBeGreaterThan(0);

      const platformTable = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'platforms'")
        .get() as { name: string } | undefined;
      expect(platformTable?.name).toBe('platforms');
    } finally {
      sqlite.close();
    }
  } finally {
    // Clean the temp profile even when an assertion above fails.
    await app?.close().catch(() => undefined);
    await rm(userDataDir, { recursive: true, force: true });
  }
});
