import { defineConfig } from 'vite-plus';

export default defineConfig({
  lint: {
    ignorePatterns: [
      '**/dist/**',
      '**/dist-ssr/**',
      '**/out/**',
      '**/release/**',
      '**/coverage/**',
    ],
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  fmt: {
    singleQuote: true,
  },
  run: {
    cache: true,
  },
  test: {
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          setupFiles: ['./tests/setup/node.ts'],
          include: [
            'tests/**/*.test.ts',
            'packages/**/*.test.ts',
            'apps/**/*.test.ts',
            'tools/**/*.test.ts',
            'resources/**/*.test.ts',
          ],
        },
      },
      {
        test: {
          name: 'dom',
          environment: 'jsdom',
          setupFiles: ['./tests/setup/dom.ts'],
          include: [
            'packages/ui/**/*.test.tsx',
            'apps/desktop/src/renderer/**/*.test.tsx',
            'apps/extension/**/*.test.tsx',
          ],
        },
      },
    ],
  },
});
