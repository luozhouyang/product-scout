/**
 * Generates a UUID v4. `crypto.randomUUID` is available in Node, Electron and
 * browser extension contexts, so this works on every runtime we target.
 */
export function newId(): string {
  return globalThis.crypto.randomUUID();
}
