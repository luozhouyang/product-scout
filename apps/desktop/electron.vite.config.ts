import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

import { productionContentSecurityPolicy } from './src/main/security/csp-policy';

/**
 * Workspace packages export raw TypeScript from `src/`. Externalizing them
 * would ship `.ts` files inside `app/node_modules` where Electron's Node
 * runtime cannot load them, so main/preload must bundle every one of them.
 */
const WORKSPACE_RUNTIME_PACKAGES = [
  '@product-intelligence/contracts',
  '@product-intelligence/core',
  '@product-intelligence/database',
  '@product-intelligence/shared',
  '@product-intelligence/ui',
];

/**
 * Fails the main build if a workspace package is still an external runtime
 * import. This is the regression guard for the packaged boot failure where
 * `@product-intelligence/database` resolved to `src/index.ts`.
 */
function assertNoWorkspaceRuntimeImports(): Plugin {
  return {
    name: 'desktop-no-workspace-runtime-imports',
    apply: 'build',
    closeBundle() {
      const mainBundle = resolve('out/main/index.js');
      if (!existsSync(mainBundle)) {
        throw new Error('desktop-no-workspace-runtime-imports: main bundle is missing');
      }
      const source = readFileSync(mainBundle, 'utf8');
      const leaked = WORKSPACE_RUNTIME_PACKAGES.find(
        (packageName) =>
          source.includes(`from "${packageName}`) ||
          source.includes(`from '${packageName}`) ||
          source.includes(`import("${packageName}`) ||
          source.includes(`import('${packageName}`),
      );
      if (leaked !== undefined) {
        throw new Error(
          `desktop-no-workspace-runtime-imports: ${leaked} is externalized in out/main/index.js`,
        );
      }
    },
  };
}

/**
 * electron-vite emits ESM main bundles as `index.mjs` because the package is
 * `"type": "module"`, while `package.json#main` and the smoke test both point at
 * `out/main/index.js`. Renaming keeps the documented entry point stable, and
 * failing loudly prevents shipping a package whose main entry is missing.
 */
function mainEntryWithJsExtension(): Plugin {
  return {
    name: 'desktop-main-entry-js',
    apply: 'build',
    writeBundle(options) {
      if (!options.dir) {
        throw new Error('desktop-main-entry-js: main build did not expose an output directory');
      }
      const deterministic = resolve(options.dir, 'index.js');
      const esmExtension = resolve(options.dir, 'index.mjs');
      if (existsSync(esmExtension)) {
        renameSync(esmExtension, deterministic);
      }
      if (!existsSync(deterministic)) {
        throw new Error(
          `desktop-main-entry-js: expected ${deterministic} (or index.mjs) to be emitted`,
        );
      }
    },
  };
}

/**
 * `file://` responses never pass through webRequest.onHeadersReceived, so the
 * production renderer would otherwise ship with no CSP at all. Inject the
 * production policy into the built HTML and fail the build if it is missing.
 */
function productionCspMeta(): Plugin {
  return {
    name: 'desktop-production-csp-meta',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: productionContentSecurityPolicy,
          },
          injectTo: 'head-prepend',
        },
      ];
    },
    closeBundle() {
      const htmlPath = resolve('out/renderer/index.html');
      const html = readFileSync(htmlPath, 'utf8');
      if (!html.includes('http-equiv="Content-Security-Policy"')) {
        throw new Error('desktop-production-csp-meta: built renderer HTML has no CSP meta tag');
      }
      // Vite escapes quotes in attribute values; decode before inspecting policy.
      const decoded = html.replaceAll('&#39;', "'").replaceAll('&quot;', '"');
      if (!decoded.includes("default-src 'self'")) {
        throw new Error('desktop-production-csp-meta: built renderer CSP is missing default-src');
      }
      if (decoded.includes('unsafe-eval')) {
        throw new Error('desktop-production-csp-meta: production renderer CSP allows unsafe-eval');
      }
    },
  };
}

export default defineConfig({
  main: {
    plugins: [
      // Bundle workspace TS, but keep native modules external so Electron can
      // load the addon that pnpm hoists beside the app.
      externalizeDepsPlugin({
        exclude: WORKSPACE_RUNTIME_PACKAGES,
        include: ['better-sqlite3'],
      }),
      mainEntryWithJsExtension(),
      assertNoWorkspaceRuntimeImports(),
    ],
    resolve: { alias: { '@main': resolve('src/main') } },
  },
  preload: {
    plugins: [
      externalizeDepsPlugin({
        exclude: WORKSPACE_RUNTIME_PACKAGES,
        include: ['better-sqlite3'],
      }),
    ],
    resolve: { alias: { '@preload': resolve('src/preload') } },
    build: {
      // Sandboxed preload scripts must be CommonJS, and the package is ESM.
      rolldownOptions: {
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    plugins: [react(), tailwindcss(), productionCspMeta()],
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@product-intelligence/ui/globals.css': resolve('../../packages/ui/src/styles/globals.css'),
        '@product-intelligence/ui': resolve('../../packages/ui/src'),
      },
    },
  },
});
