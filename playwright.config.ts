import { defineConfig } from '@playwright/test';

/**
 * Only `tests/e2e` contains Playwright specs; unit/integration tests use
 * Vitest and must not be picked up by Playwright's default test matcher.
 * Desktop and extension specs each launch their own browser/Electron process,
 * so a single worker keeps file locks and user-data dirs isolated.
 */
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure',
  },
});
