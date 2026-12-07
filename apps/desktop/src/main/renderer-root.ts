import { join } from 'node:path';

/**
 * Directory containing the built renderer (`out/renderer`).
 *
 * Shared by the window loader, the navigation guard and the IPC sender policy
 * so all three compare `file:` URLs against the same root.
 */
export function getRendererRoot(): string {
  return join(__dirname, '../renderer');
}
