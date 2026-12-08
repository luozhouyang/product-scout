import { defineConfig } from '@playwright/test';

/**
 * Only `tests/e2e` contains Playwright specs; unit/integration tests use
 * Vitest and must not be picked up by Playwright's default test matcher.
 *
 * Every spec creates its own temporary user-data directory, so desktop apps
 * cannot collide on the single-instance lock. They can still collide on the
 * loopback channel port, so non-channel specs ask the OS for a free port
 * (`PI_CHANNEL_PORT=0`); `channel-connection.spec.ts` starts its own server on
 * the shared default port because the built extension's CSP allows only 47831.
 */
process.env.PI_CHANNEL_PORT ??= '0';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  workers: Number(process.env.PW_WORKERS ?? 2),
  timeout: 120_000,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure',
  },
});
