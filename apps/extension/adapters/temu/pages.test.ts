// The package-local Vitest config only discovers tests below `apps/extension`.
// The canonical Temu fixture suite lives next to its HTML fixtures (see
// `tests/fixtures/marketplace/temu/pages.test.ts`); this bridge makes the
// package-scoped test command execute that suite.
import '../../../../tests/fixtures/marketplace/temu/pages.test';
