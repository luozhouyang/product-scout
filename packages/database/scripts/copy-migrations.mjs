import { cp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const source = fileURLToPath(new URL('../src/migrations', import.meta.url));
const destination = fileURLToPath(new URL('../dist/migrations', import.meta.url));

// `vp pack` only bundles JS; migrations must travel with the built package so
// createDatabase({ runMigrations: true }) can find them next to dist/index.js.
await cp(source, destination, { recursive: true });
