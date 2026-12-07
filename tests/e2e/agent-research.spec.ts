import { _electron as electron, expect, test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  MOCK_ANSWER,
  startMockOpenAIServer,
  type MockOpenAIServer,
} from '../fixtures/agent/mock-openai-server.ts';

/**
 * End-to-end research chat: the renderer's `IpcChatTransport` drives the real
 * `AgentService`, an OpenAI-compatible stub streams the answer, and the session
 * is read back from history after the run.
 *
 * Tool cards and the plan timeline are deliberately NOT asserted: the wired
 * research agent still has an empty tool registry (see
 * `EMPTY_TOOL_PROVIDER` in `apps/desktop/src/main/index.ts`), so no tool call
 * can occur. Enable those assertions when the MCP/tool registry lands.
 */

const PROJECT_ROOT = process.cwd();
const MAIN_ENTRY = join(PROJECT_ROOT, 'apps', 'desktop', 'out', 'main', 'index.js');
const RENDERER_ENTRY = join(PROJECT_ROOT, 'apps', 'desktop', 'out', 'renderer', 'index.html');
const GOAL = 'Find botanical wall art niches';

function desktopRequire(): NodeJS.Require {
  return createRequire(join(PROJECT_ROOT, 'apps', 'desktop', 'package.json'));
}

/**
 * Resolves the Electron executable without requiring the package (requiring it
 * can trigger an install). Returns `undefined` when the binary is absent, which
 * is the signal to skip instead of failing on a machine that never downloaded
 * Electron.
 */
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test('streams a research answer and keeps the session in history', async () => {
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

  const userDataDir = await mkdtemp(join(tmpdir(), 'product-intelligence-agent-e2e-'));
  let server: MockOpenAIServer | undefined;
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined;

  try {
    server = await startMockOpenAIServer();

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
    await expect(page).toHaveTitle('Product Intelligence', { timeout: 30_000 });

    // Configure the provider through the running app's preload API. The key is
    // written to the OS-backed secret store; if that is unavailable (headless
    // CI, locked keychain) the E2E cannot exercise the chat and skips.
    const saved = await page.evaluate(
      async ({ baseUrl }) => {
        try {
          const api = (
            window as unknown as {
              productIntelligence?: {
                invoke: (channel: string, input: unknown) => Promise<unknown>;
              };
            }
          ).productIntelligence;
          if (api === undefined) {
            return { ok: false as const, error: 'preload API is unavailable' };
          }
          await api.invoke('ai.saveProvider', {
            name: 'Mock',
            kind: 'openai_compatible',
            baseUrl,
            model: 'mock',
            apiKey: 'test-key',
            enabled: true,
          });
          return { ok: true as const };
        } catch (error) {
          return {
            ok: false as const,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      },
      { baseUrl: `${server.url}/v1` },
    );

    if (!saved.ok) {
      if (/secure storage|stored credentials|credential/i.test(saved.error)) {
        test.skip(true, `Secure storage is unavailable in this environment: ${saved.error}`);
        return;
      }
      throw new Error(`ai.saveProvider failed: ${saved.error}`);
    }

    await page.evaluate(() => {
      window.location.hash = '#/research/new';
    });
    await expect(page.getByRole('heading', { name: 'New Research' })).toBeVisible();

    await page.getByLabel('Research goal').fill(GOAL);
    await page.getByRole('button', { name: 'Start research' }).click();

    // The text answer is the only success signal available without tools.
    await expect(page.getByText(MOCK_ANSWER, { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(GOAL, { exact: false }).first()).toBeVisible();

    // Reload-independent history: navigate away and reopen the persisted run.
    await page.evaluate(() => {
      window.location.hash = '#/research/history';
    });
    await expect(page.getByRole('heading', { name: 'Research History' })).toBeVisible();

    await page
      .getByRole('button', { name: new RegExp(escapeRegExp(GOAL)) })
      .first()
      .click();
    await expect(page.getByText(GOAL, { exact: false }).first()).toBeVisible();
    await expect(page.getByText(MOCK_ANSWER, { exact: true })).toBeVisible({ timeout: 30_000 });

    // Intentionally unimplemented while the tool registry is empty:
    // - expect a tool card for a `search` call
    // - expect the plan timeline data part
    // - expect an evidence citation block
  } finally {
    if (app !== undefined) {
      await app.close().catch(() => undefined);
    }
    await server?.close();
    await rm(userDataDir, { recursive: true, force: true });
  }
});
