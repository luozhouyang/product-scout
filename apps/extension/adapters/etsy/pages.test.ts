/**
 * The extension's Vitest project is rooted at `apps/extension`, so it does not
 * discover files under the repository `tests/` directory. This entrypoint runs
 * the shared Etsy fixture suite inside the extension test project as required
 * by the task verification command.
 */
import '../../../../tests/fixtures/marketplace/etsy/pages.test.ts';
