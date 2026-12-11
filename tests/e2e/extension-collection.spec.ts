import { chromium, expect, test, type BrowserContext, type Route } from '@playwright/test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { startFixtureServer, type FixturePlatform, type FixtureServer } from './fixtures-server.ts';

/**
 * Extension collection E2E.
 *
 * This spec loads the built MV3 extension into a real Chromium, serves the
 * captured Etsy/Temu pages from the local fixture server and drives the
 * extension's existing `pi.collect` content-script message through the popup.
 * It proves page detection, DOM extraction and the content overlay work in the
 * browser. Desktop transport, IndexedDB persistence and SQLite writes are
 * covered by the integration tests, so this spec deliberately does not invent a
 * test-only collection RPC.
 *
 * It skips (rather than fails) when the extension build or a Playwright
 * Chromium binary is absent, so a machine that never downloaded a browser can
 * still run the rest of the suite.
 */

const PROJECT_ROOT = process.cwd();
const EXTENSION_DIR = resolve(PROJECT_ROOT, 'apps/extension/dist/chrome-mv3');
const ETSY_SEARCH_URL = 'https://www.etsy.com/search?q=wall+art+print';

interface FixtureRoute {
  platform: FixturePlatform;
  name: string;
}

interface ChromeTab {
  id?: number;
}

interface ChromeCollectOutcome {
  ok?: boolean;
  action?: string;
  errorCode?: string;
  page?: { platform?: string; pageType?: string };
  result?: { data?: unknown[] };
}

interface ChromeApi {
  tabs: {
    query(queryInfo: { url: string }): Promise<ChromeTab[]>;
    sendMessage(tabId: number, message: unknown): Promise<ChromeCollectOutcome>;
  };
}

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

/**
 * Map a marketplace URL to a captured fixture. Unknown marketplace URLs are
 * aborted by the router, which keeps the spec network-free.
 */
function resolveFixtureRoute(url: URL): FixtureRoute | undefined {
  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase();

  if (host === 'www.etsy.com' || host === 'etsy.com') {
    if (path.includes('/reviews')) {
      return { platform: 'etsy', name: 'reviews' };
    }
    if (path.includes('/listing/')) {
      return { platform: 'etsy', name: 'listing' };
    }
    if (path.includes('/shop/') || path.includes('/people/')) {
      return { platform: 'etsy', name: 'seller' };
    }
    if (path === '/search' || path.startsWith('/search/')) {
      return { platform: 'etsy', name: 'search' };
    }
    // Etsy also renders listing grids on curated pages; the fixture mirrors a
    // grid whose container is not the search-results wrapper.
    if (path.includes('/r/curated/')) {
      return { platform: 'etsy', name: 'search' };
    }
  }

  if (host === 'www.temu.com' || host === 'temu.com') {
    if (path.includes('/reviews')) {
      return { platform: 'temu', name: 'reviews' };
    }
    if (
      path.includes('/goods/') ||
      path.includes('/product/') ||
      url.searchParams.has('goods_id') ||
      url.searchParams.has('goodsId')
    ) {
      return { platform: 'temu', name: 'listing' };
    }
    if (path.startsWith('/store/') || path.startsWith('/shop/') || path.startsWith('/mall/')) {
      return { platform: 'temu', name: 'seller' };
    }
    if (
      path.includes('search_result') ||
      path === '/search' ||
      path.startsWith('/search/') ||
      url.searchParams.has('search_key')
    ) {
      return { platform: 'temu', name: 'search' };
    }
  }

  return undefined;
}

async function routeMarketplaceRequest(
  route: Route,
  context: BrowserContext,
  fixtures: FixtureServer,
): Promise<void> {
  const requestUrl = new URL(route.request().url());

  // APIRequestContext requests should not be routed, but continuing them
  // explicitly keeps the local fixture server reachable if Playwright does
  // route them in a future version.
  if (requestUrl.origin === fixtures.origin) {
    await route.continue();
    return;
  }

  const fixture = resolveFixtureRoute(requestUrl);
  if (fixture === undefined) {
    await route.abort('blockedbyclient');
    return;
  }

  const response = await context.request.get(fixtures.pageUrl(fixture.platform, fixture.name));
  if (requestUrl.pathname.includes('/r/curated/')) {
    // Keep the cards but drop the search-results marker so the page is a true
    // "unknown page type with listing links" case.
    const html = (await response.text()).replace(/data-search-results=""/gu, '');
    await route.fulfill({ status: response.status(), contentType: 'text/html', body: html });
    return;
  }
  await route.fulfill({ response });
}

test('extension extracts a fixture Etsy search page and updates its overlay', async () => {
  test.setTimeout(90_000);

  if (!existsSync(join(EXTENSION_DIR, 'manifest.json'))) {
    test.skip(
      true,
      'Extension build is missing. Run `pnpm --filter @product-scout/extension build` first.',
    );
    return;
  }
  if (!chromiumAvailable()) {
    test.skip(
      true,
      'Playwright Chromium is not installed; skipping the extension E2E instead of downloading a browser.',
    );
    return;
  }

  const userDataDir = await mkdtemp(join(tmpdir(), 'product-intelligence-extension-e2e-'));
  let context: BrowserContext | undefined;
  let fixtures: FixtureServer | undefined;

  try {
    fixtures = await startFixtureServer();
    const fixtureServer = fixtures;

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

    const browserContext = context;
    await browserContext.route(/^https?:\/\//, (route) =>
      routeMarketplaceRequest(route, browserContext, fixtureServer),
    );

    const page = await browserContext.newPage();
    await page.goto(ETSY_SEARCH_URL, { waitUntil: 'domcontentloaded' });

    const fixtureVersion = await page.evaluate(() =>
      document.documentElement.getAttribute('data-fixture-version'),
    );
    expect(fixtureVersion).toBe(fixtureServer.version);

    const overlayHost = page.locator('product-intelligence-overlay');
    await expect(overlayHost).toBeAttached({ timeout: 20_000 });

    const panel = overlayHost.locator('[role="region"]');
    await expect(panel).toBeVisible({ timeout: 20_000 });
    await expect(panel).toContainText('etsy');
    await expect(panel).toContainText('search');

    const worker =
      browserContext.serviceWorkers()[0] ??
      (await browserContext.waitForEvent('serviceworker', { timeout: 20_000 }));
    const extensionId = new URL(worker.url()).host;
    expect(extensionId.length).toBeGreaterThan(0);

    const popup = await browserContext.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.waitForLoadState('domcontentloaded');

    // `pi.collect` is the extension's real content-script message. Driving it
    // from the popup exercises the same extraction path the background uses
    // without introducing a production test hook.
    const outcome = await popup.evaluate(
      async ({ searchUrl }) => {
        const chromeApi = (globalThis as unknown as { chrome?: ChromeApi }).chrome;
        if (chromeApi === undefined) {
          return { error: 'chrome API is unavailable' };
        }

        const tabs = await chromeApi.tabs.query({ url: 'https://www.etsy.com/*' });
        const tab = tabs.find((candidate) => typeof candidate.id === 'number');
        if (tab?.id === undefined) {
          return { error: 'no fixture tab was found' };
        }

        const result = await chromeApi.tabs.sendMessage(tab.id, {
          type: 'pi.collect',
          taskId: 'e2e-etsy-search',
          action: 'search',
          url: searchUrl,
        });

        return {
          ok: result.ok,
          action: result.action,
          errorCode: result.errorCode,
          platform: result.page?.platform,
          pageType: result.page?.pageType,
          dataLength: Array.isArray(result.result?.data) ? result.result.data.length : 0,
        };
      },
      { searchUrl: ETSY_SEARCH_URL },
    );

    expect(outcome).toEqual({
      ok: true,
      action: 'search',
      errorCode: undefined,
      platform: 'etsy',
      pageType: 'search',
      dataLength: 6,
    });

    // The captured search fixture's first card is listing 8123456001.
    await page
      .locator('[data-listing-id="8123456001"] a.listing-link')
      .first()
      .dispatchEvent('contextmenu');

    const quickTarget = await popup.evaluate(async () => {
      const chromeApi = (globalThis as unknown as { chrome?: ChromeApi }).chrome;
      if (chromeApi === undefined) return { error: 'chrome API is unavailable' };
      const tabs = await chromeApi.tabs.query({ url: 'https://www.etsy.com/*' });
      const tab = tabs.find((candidate) => typeof candidate.id === 'number');
      if (tab?.id === undefined) return { error: 'no fixture tab was found' };
      return chromeApi.tabs.sendMessage(tab.id, { type: 'ps.quick-target' });
    });

    expect(quickTarget).toMatchObject({
      target: { url: 'https://www.etsy.com/listing/8123456001' },
    });

    const quickOutcome = await popup.evaluate(async () => {
      const chromeApi = (globalThis as unknown as { chrome?: ChromeApi }).chrome;
      if (chromeApi === undefined) return { error: 'chrome API is unavailable' };
      const tabs = await chromeApi.tabs.query({ url: 'https://www.etsy.com/*' });
      const tab = tabs.find((candidate) => typeof candidate.id === 'number');
      if (tab?.id === undefined) return { error: 'no fixture tab was found' };
      return chromeApi.tabs.sendMessage(tab.id, {
        type: 'ps.quick-extract',
        targetUrl: 'https://www.etsy.com/listing/8123456001',
        targetKind: 'card',
      });
    });

    expect(quickOutcome).toMatchObject({
      ok: true,
      action: 'search',
      result: { data: [expect.objectContaining({ externalId: '8123456001' })] },
    });

    // The content script commits the completed overlay state before it returns
    // the extraction outcome, so this assertion is deterministic.
    await expect(panel).toContainText('已完成');
    await expect(panel).toContainText('已采集');
    await expect(panel).toContainText('6');
  } finally {
    await context?.close().catch(() => undefined);
    await fixtures?.close().catch(() => undefined);
    await rm(userDataDir, { recursive: true, force: true });
  }
});

test('quick add reconstructs a card from its listing URL on an unknown page type', async () => {
  test.setTimeout(90_000);

  if (!existsSync(join(EXTENSION_DIR, 'manifest.json'))) {
    test.skip(
      true,
      'Extension build is missing. Run `pnpm --filter @product-scout/extension build` first.',
    );
    return;
  }
  if (!chromiumAvailable()) {
    test.skip(
      true,
      'Playwright Chromium is not installed; skipping the extension E2E instead of downloading a browser.',
    );
    return;
  }

  const userDataDir = await mkdtemp(join(tmpdir(), 'product-intelligence-curated-e2e-'));
  let context: BrowserContext | undefined;
  let fixtures: FixtureServer | undefined;

  try {
    fixtures = await startFixtureServer();
    const fixtureServer = fixtures;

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

    const browserContext = context;
    await browserContext.route(/^https?:\/\//, (route) =>
      routeMarketplaceRequest(route, browserContext, fixtureServer),
    );

    const page = await browserContext.newPage();
    await page.goto('https://www.etsy.com/sg-en/r/curated/fresh-garden-finds', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('[data-listing-id="8123456001"] a.listing-link', {
      timeout: 20_000,
    });
    // The fixture deliberately has no search-results wrapper, so the adapter
    // cannot classify the page even though it renders listing cards.
    expect(await page.locator('[data-search-results]').count()).toBe(0);

    const worker =
      browserContext.serviceWorkers()[0] ??
      (await browserContext.waitForEvent('serviceworker', { timeout: 20_000 }));
    const extensionId = new URL(worker.url()).host;

    const popup = await browserContext.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.waitForLoadState('domcontentloaded');

    await page
      .locator('[data-listing-id="8123456001"] a.listing-link')
      .first()
      .dispatchEvent('contextmenu');

    const quickTarget = await popup.evaluate(async () => {
      const chromeApi = (globalThis as unknown as { chrome?: ChromeApi }).chrome;
      if (chromeApi === undefined) return { error: 'chrome API is unavailable' };
      const tabs = await chromeApi.tabs.query({ url: 'https://www.etsy.com/*' });
      const tab = tabs.find((candidate) => typeof candidate.id === 'number');
      if (tab?.id === undefined) return { error: 'no fixture tab was found' };
      return chromeApi.tabs.sendMessage(tab.id, { type: 'ps.quick-target' });
    });

    expect(quickTarget).toMatchObject({
      target: { url: 'https://www.etsy.com/listing/8123456001' },
    });

    const quickOutcome = await popup.evaluate(async () => {
      const chromeApi = (globalThis as unknown as { chrome?: ChromeApi }).chrome;
      if (chromeApi === undefined) return { error: 'chrome API is unavailable' };
      const tabs = await chromeApi.tabs.query({ url: 'https://www.etsy.com/*' });
      const tab = tabs.find((candidate) => typeof candidate.id === 'number');
      if (tab?.id === undefined) return { error: 'no fixture tab was found' };
      return chromeApi.tabs.sendMessage(tab.id, {
        type: 'ps.quick-extract',
        targetUrl: 'https://www.etsy.com/listing/8123456001',
        targetKind: 'card',
      });
    });

    expect(quickOutcome).toMatchObject({
      ok: true,
      action: 'search',
      result: {
        data: [
          expect.objectContaining({
            externalId: '8123456001',
            title: 'Botanical Wall Art Print',
          }),
        ],
      },
    });
    expect(quickOutcome).toMatchObject({
      result: { warnings: ['页面结构未完全识别，已使用 URL 与基础信息保存'] },
    });
  } finally {
    await context?.close().catch(() => undefined);
    await fixtures?.close().catch(() => undefined);
    await rm(userDataDir, { recursive: true, force: true });
  }
});
