import { startHost } from './host.ts';

// `pkg` packages a CommonJS entry, so avoid top-level await here. The host
// itself is async and reports its own startup failures; this catch covers an
// unexpected rejection before the process exits.
void startHost().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
