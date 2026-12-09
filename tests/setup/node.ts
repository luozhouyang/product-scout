/**
 * Node test environment setup.
 *
 * Keep this file side-effect-only: Vitest loads it before every test module in
 * the `node` project. Tests that need a fixed clock should use
 * `tests/fixtures/time.ts` rather than freezing the global clock here.
 */
import { vi } from 'vitest';

// Timestamps in assertions must not depend on the machine's time zone.
process.env.TZ ??= 'UTC';
process.env.NODE_ENV ??= 'test';

// `vi.waitFor` defaults to 1s. Parallel workers on a loaded developer machine
// can starve a condition past that even when the code under test is correct.
// Raise the shared default; a per-call `timeout` still wins.
const baseWaitFor = vi.waitFor;
type WaitForOptions = { timeout?: number; interval?: number };
vi.waitFor = ((callback: () => unknown, options?: WaitForOptions) =>
  baseWaitFor(callback, { timeout: 10_000, ...options })) as typeof vi.waitFor;
