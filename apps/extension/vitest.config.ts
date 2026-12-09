import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  plugins: [react()],
  test: {
    maxWorkers: '75%',
    testTimeout: 15_000,
    hookTimeout: 15_000,
    environment: 'jsdom',
    setupFiles: ['../../tests/setup/extension.ts'],
    include: ['**/*.test.{ts,tsx}'],
  },
});
