import type { ConnectionStatus } from './channel-client';

/**
 * Statuses the periodic reconnect alarm may retry from.
 *
 * `unauthorized` and `pairing` are deliberately excluded: retrying them would
 * re-open pairing on the desktop every 30 seconds (popping its approval modal)
 * or replay a known-bad token. The explicit user "Reconnect" action bypasses
 * this gate and may reconnect from any status.
 */
const AUTO_RECONNECT_STATUSES: ReadonlySet<ConnectionStatus> = new Set([
  'disconnected',
  'connecting',
  'desktop-offline',
]);

export function shouldAutoReconnect(status: ConnectionStatus): boolean {
  return AUTO_RECONNECT_STATUSES.has(status);
}
