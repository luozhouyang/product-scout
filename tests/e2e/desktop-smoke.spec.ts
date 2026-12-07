import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('desktop window opens with the expected title, preload API and CSP', async () => {
  const userDataDir = await mkdtemp(join(tmpdir(), 'product-intelligence-e2e-'));

  const app = await electron.launch({
    args: ['apps/desktop/out/main/index.js', `--user-data-dir=${userDataDir}`],
    env: { ...process.env, PI_USER_DATA_DIR: userDataDir },
  });

  try {
    const window = await app.firstWindow();
    await expect(window).toHaveTitle('Product Intelligence');

    // The shadcn card only renders once React and Tailwind are live.
    await expect(window.locator('[data-slot="card"]')).toBeVisible();
    await expect(window.getByText('No research tasks yet')).toBeVisible();

    const info = await window.evaluate(async () => {
      const api = (
        window as unknown as {
          productIntelligence?: {
            app: { getInfo: () => Promise<{ name: string; version: string; platform: string }> };
          };
        }
      ).productIntelligence;
      return api ? api.app.getInfo() : null;
    });
    expect(info).toMatchObject({ name: 'Product Intelligence', version: '0.1.0' });
    expect(info?.platform).toBeTruthy();

    const csp = await window.evaluate(
      () =>
        document
          .querySelector('meta[http-equiv="Content-Security-Policy"]')
          ?.getAttribute('content') ?? null,
    );
    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
  } finally {
    await app.close();
    await rm(userDataDir, { recursive: true, force: true });
  }
});
