import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import { existsSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

/**
 * electron-vite emits ESM main bundles as `index.mjs` because the package is
 * `"type": "module"`, while `package.json#main` and the smoke test both point at
 * `out/main/index.js`. Renaming keeps the documented entry point stable.
 */
function mainEntryWithJsExtension(): Plugin {
  return {
    name: 'desktop-main-entry-js',
    apply: 'build',
    writeBundle(options) {
      if (!options.dir) {
        return;
      }
      const emitted = resolve(options.dir, 'index.mjs');
      if (existsSync(emitted)) {
        renameSync(emitted, resolve(options.dir, 'index.js'));
      }
    },
  };
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin(), mainEntryWithJsExtension()],
    resolve: { alias: { '@main': resolve('src/main') } },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@preload': resolve('src/preload') } },
    build: {
      // Sandboxed preload scripts must be CommonJS, and the package is ESM.
      rolldownOptions: {
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@product-intelligence/ui/globals.css': resolve('../../packages/ui/src/styles/globals.css'),
        '@product-intelligence/ui': resolve('../../packages/ui/src'),
      },
    },
  },
});
