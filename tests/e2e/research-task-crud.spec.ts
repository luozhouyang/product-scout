import { _electron as electron, expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { seedDesktopUserData } from './seed-desktop.ts';

/**
 * Research task CRUD over the built desktop app.
 *
 * The seeded user-data directory owns one completed task and one generated
 * report file. This spec renames the task through the running/detail controls,
 * reloads to prove the rename persisted, then deletes it with the two-step
 * confirmation. A deleted task must become unavailable and its report file must
 * disappear from disk.
 *
 * The spec skips (never fails) when the desktop build output or the Electron
 * binary is unavailable, matching the other Electron E2E specs.
 */

const PROJECT_ROOT = process.cwd();
const MAIN_ENTRY = join(PROJECT_ROOT, 'apps', 'desktop', 'out', 'main', 'index.js');
const RENDERER_ENTRY = join(PROJECT_ROOT, 'apps', 'desktop', 'out', 'renderer', 'index.html');

const SEEDED_TASK_NAME = 'Botanical wall art validation';
const RENAMED_TASK_NAME = 'Botanical wall art validation renamed';

function desktopRequire(): NodeJS.Require {
  return createRequire(join(PROJECT_ROOT, 'apps', 'desktop', 'package.json'));
}

/** Resolves the Electron executable without triggering a package install. */
function findElectronExecutable(): string | undefined {
  const resolvers: NodeJS.Require[] = [];
  try {
    resolvers.push(desktopRequire());
  } catch {
    // Fall through to the root resolver below.
  }
  try {
    resolvers.push(createRequire(import.meta.url));
  } catch {
    // Nothing else to try.
  }

  for (const resolver of resolvers) {
    let entry: string;
    try {
      entry = resolver.resolve('electron');
    } catch {
      continue;
    }

    const electronDir = dirname(entry);
    try {
      const relative = readFileSync(join(electronDir, 'path.txt'), 'utf8').trim();
      if (relative.length > 0) {
        const executable = join(electronDir, 'dist', relative);
        if (existsSync(executable)) {
          return executable;
        }
      }
    } catch {
      // No `path.txt`: the postinstall never downloaded the binary.
    }

    const fallbacks =
      process.platform === 'darwin'
        ? ['dist/Electron.app/Contents/MacOS/Electron']
        : process.platform === 'win32'
          ? ['dist/electron.exe']
          : ['dist/electron'];
    for (const fallback of fallbacks) {
      const executable = join(electronDir, fallback);
      if (existsSync(executable)) {
        return executable;
      }
    }
  }

  return undefined;
}

function isUnavailableLaunchError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /ENOENT|Electron failed to install|not found|Missing X server|cannot open display/i.test(
    message,
  );
}

/**
 * Navigate by hash and reload, because route components read their inputs once
 * on mount. Retries the first reload: Electron's initial window can still be
 * settling when the first navigation is issued.
 */
async function goTo(page: Page, hash: string): Promise<void> {
  await page.waitForLoadState('load');
  await page.evaluate((nextHash) => {
    window.location.hash = nextHash;
  }, hash);
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
  } catch {
    await page.waitForTimeout(250);
    await page.reload({ waitUntil: 'domcontentloaded' });
  }
}

/** The app defaults to Chinese; switch once so selector text is stable. */
async function switchToEnglish(page: Page): Promise<void> {
  const english = page.getByRole('button', { name: 'English', exact: true });
  await expect(english).toBeVisible({ timeout: 30_000 });
  if ((await english.getAttribute('aria-pressed')) !== 'true') {
    await english.click();
  }
  await expect(english).toHaveAttribute('aria-pressed', 'true');
}

test('renames and deletes a seeded research task with confirmation', async () => {
  test.setTimeout(120_000);

  if (!existsSync(MAIN_ENTRY) || !existsSync(RENDERER_ENTRY)) {
    test.skip(
      true,
      'Desktop build output is missing. Run `pnpm --filter @product-intelligence/desktop build` first.',
    );
    return;
  }

  const executablePath = findElectronExecutable();
  if (executablePath === undefined) {
    test.skip(
      true,
      'Electron binary is unavailable (postinstall did not download it); skipping the live Electron E2E.',
    );
    return;
  }

  const userDataDir = await mkdtemp(join(tmpdir(), 'product-intelligence-research-crud-e2e-'));
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined;
  const pageErrors: string[] = [];

  try {
    const seed = await seedDesktopUserData(userDataDir);
    expect(existsSync(seed.reportPath)).toBe(true);

    try {
      app = await electron.launch({
        executablePath,
        args: [MAIN_ENTRY, `--user-data-dir=${userDataDir}`],
        env: { ...process.env, PI_USER_DATA_DIR: userDataDir },
      });
    } catch (error) {
      if (isUnavailableLaunchError(error)) {
        test.skip(
          true,
          `Electron could not launch in this environment: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        return;
      }
      throw error;
    }

    const page = await app.firstWindow();
    page.on('pageerror', (error) => {
      pageErrors.push(error.stack ?? error.message);
    });

    await expect(page).toHaveTitle('Product Intelligence', { timeout: 30_000 });
    await switchToEnglish(page);

    // The seeded task is completed, so the detail route renders its persisted
    // diagnostics plus the rename/delete controls.
    const taskHash = `#/research/running?taskId=${seed.ids.task}`;
    await goTo(page, taskHash);
    await expect(page.getByRole('heading', { name: SEEDED_TASK_NAME, exact: true })).toBeVisible({
      timeout: 30_000,
    });

    // Rename through the running controls, then reload to prove persistence.
    await page.getByRole('button', { name: `Rename ${SEEDED_TASK_NAME}`, exact: true }).click();
    const nameInput = page.getByLabel('Task name', { exact: true });
    await expect(nameInput).toHaveValue(SEEDED_TASK_NAME);
    await nameInput.fill(RENAMED_TASK_NAME);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Research task renamed.', { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole('heading', { name: RENAMED_TASK_NAME, exact: true })).toBeVisible();

    await goTo(page, taskHash);
    await expect(page.getByRole('heading', { name: RENAMED_TASK_NAME, exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole('heading', { name: SEEDED_TASK_NAME, exact: true })).toHaveCount(0);

    // Delete with the two-step confirmation. The detail query must then fail,
    // and the task's generated report file must be gone from disk.
    await page.getByRole('button', { name: `Delete ${RENAMED_TASK_NAME}`, exact: true }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Delete research task?', exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Confirm delete', exact: true }).click();

    await expect(page.getByText('Task details unavailable', { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    expect(existsSync(seed.reportPath)).toBe(false);

    // A fresh load of the same deep link stays unavailable instead of showing
    // cached rows, and an empty list no longer offers a fallback task.
    await goTo(page, taskHash);
    await expect(page.getByText('Task details unavailable', { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole('heading', { name: RENAMED_TASK_NAME, exact: true })).toHaveCount(
      0,
    );

    await goTo(page, '#/research/running');
    await expect(page.getByText('No research task selected', { exact: true })).toBeVisible({
      timeout: 30_000,
    });

    expect(pageErrors, `Uncaught renderer errors:\n${pageErrors.join('\n')}`).toEqual([]);
  } finally {
    if (app !== undefined) {
      await app.close().catch(() => undefined);
    }
    await rm(userDataDir, { recursive: true, force: true });
  }
});
