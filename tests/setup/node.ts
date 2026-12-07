/**
 * Node test environment setup.
 *
 * Keep this file side-effect-only: Vitest loads it before every test module in
 * the `node` project. Tests that need a fixed clock should use
 * `tests/fixtures/time.ts` rather than freezing the global clock here.
 */

// Timestamps in assertions must not depend on the machine's time zone.
process.env.TZ ??= 'UTC';
process.env.NODE_ENV ??= 'test';

export {};
