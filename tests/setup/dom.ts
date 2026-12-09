import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';

import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// `vi.waitFor` defaults to 1s. Parallel workers on a loaded developer machine
// can starve a condition past that even when the code under test is correct.
// Raise the shared default; a per-call `timeout` still wins.
const baseWaitFor = vi.waitFor;
type WaitForOptions = { timeout?: number; interval?: number };
vi.waitFor = ((callback: () => unknown, options?: WaitForOptions) =>
  baseWaitFor(callback, { timeout: 10_000, ...options })) as typeof vi.waitFor;

// Testing Library only auto-registers cleanup when Vitest globals are enabled,
// and this repo imports test APIs explicitly.
afterEach(() => {
  cleanup();
});
