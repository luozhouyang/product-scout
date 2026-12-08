import { defineConfig } from 'vite-plus';

/**
 * The native host is shipped as a single CommonJS file by `pkg`. Workspace
 * packages use an `exports` map with no `main`, so they must be bundled rather
 * than left as runtime `require()` calls.
 */
export default defineConfig({
  pack: {
    format: 'cjs',
    deps: {
      alwaysBundle: [/^@product-intelligence\//, 'zod'],
    },
  },
});
