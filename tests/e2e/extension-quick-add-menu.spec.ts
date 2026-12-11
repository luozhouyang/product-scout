import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * Regression guard for the Quick Add context menu.
 *
 * Chrome drops extension context menus when an extension is reloaded, disabled
 * or re-enabled, and those transitions fire neither `runtime.onInstalled` nor
 * `runtime.onStartup`. Registering the menu only from those events therefore
 * leaves the user with no menu until the next browser restart, so this spec
 * drives the same enable/disable toggle a user hits on chrome://extensions and
 * asserts the background re-creates the item when it boots.
 */

const PROJECT_ROOT = process.cwd();
const EXTENSION_DIR = resolve(PROJECT_ROOT, 'apps/extension/dist/chrome-mv3');

function chromiumAvailable(): boolean {
  try {
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

function isUnavailableLaunchError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /ENOENT|Executable doesn't exist|not found|Missing X server|cannot open display|missing dependencies|browser was not found/i.test(
    message,
  );
}

interface MenuCheck {
  exists: boolean;
  error?: string;
}

async function menuExists(page: Page): Promise<MenuCheck> {
  return page.evaluate(async () => {
    const api = (
      globalThis as unknown as {
        chrome?: { contextMenus?: { update(id: string, props: object): Promise<void> } };
      }
    ).chrome;
    if (api?.contextMenus === undefined) {
      return { exists: false, error: 'chrome.contextMenus is unavailable' };
    }
    try {
      await api.contextMenus.update('quick-add', {});
      return { exists: true };
    } catch (error) {
      return { exists: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
}

async function openPopup(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.waitForLoadState('domcontentloaded');
  return page;
}

test('re-creates the quick add menu after the extension is re-enabled', async () => {
  test.skip(
    !chromiumAvailable() || !existsSync(join(EXTENSION_DIR, 'manifest.json')),
    'A built extension and a Playwright Chromium are required',
  );
  test.skip(
    process.platform !== 'darwin' && process.platform !== 'linux',
    'chrome://extensions automation is desktop-only',
  );

  const userDataDir = await mkdtemp(join(tmpdir(), 'ps-quick-add-menu-'));
  let context: BrowserContext | undefined;
  try {
    try {
      context = await chromium.launchPersistentContext(userDataDir, {
        headless: false,
        args: [
          `--disable-extensions-except=${EXTENSION_DIR}`,
          `--load-extension=${EXTENSION_DIR}`,
          '--no-first-run',
          '--no-default-browser-check',
        ],
      });
    } catch (error) {
      if (isUnavailableLaunchError(error)) {
        test.skip(
          true,
          `Chromium could not launch in this environment: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        return;
      }
      throw error;
    }

    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent('serviceworker', { timeout: 20_000 }));
    const extensionId = new URL(worker.url()).host;
    expect(extensionId.length).toBeGreaterThan(0);

    const popup = await openPopup(context, extensionId);
    expect(await menuExists(popup)).toMatchObject({ exists: true });
    await popup.close();

    const manager = await context.newPage();
    await manager.goto('chrome://extensions/');
    await manager.waitForTimeout(1_000);
    const toggle = manager.locator('#enableToggle').first();
    if ((await manager.locator('#enableToggle').count()) === 0) {
      test.skip(true, 'chrome://extensions no longer exposes #enableToggle');
      return;
    }

    // Toggle off, then back on: Chrome clears the extension's context menus
    // for this transition without firing install/startup events.
    await toggle.click();
    await manager.waitForTimeout(1_000);
    await manager.reload();
    await manager.waitForTimeout(1_000);
    await manager.locator('#enableToggle').first().click();
    await manager.waitForTimeout(1_500);

    const revived = await openPopup(context, extensionId);
    await expect
      .poll(async () => (await menuExists(revived)).exists, {
        timeout: 15_000,
        intervals: [250, 500, 1_000],
      })
      .toBe(true);
  } finally {
    await context?.close();
    await rm(userDataDir, { recursive: true, force: true });
  }
});
