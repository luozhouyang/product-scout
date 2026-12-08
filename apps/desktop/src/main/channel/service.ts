import type {
  ExtensionStatus,
  RespondPairingInput,
  RespondPairingResult,
  RevokePairingResult,
} from '@product-intelligence/contracts';

import type { PairingManager } from './pairing.ts';

export interface ChannelConnectionStatus {
  connected: boolean;
  pending: boolean;
  port: number;
}

export interface ChannelServiceOptions {
  pairing: PairingManager;
  status: () => ChannelConnectionStatus;
  /**
   * Revokes pairing and terminates the live authenticated socket. Routed
   * through the container, which owns the server, so a revoked extension stops
   * exchanging envelopes immediately rather than when the socket drops.
   */
  revoke: () => Promise<boolean>;
}

export interface ChannelService {
  getStatus(): Promise<ExtensionStatus>;
  revokePairing(): Promise<RevokePairingResult>;
  respondToPairing(input: RespondPairingInput): Promise<RespondPairingResult>;
}

export function createDesktopChannelService(options: ChannelServiceOptions): ChannelService {
  return {
    async getStatus() {
      const status = options.status();
      const pairing = options.pairing.status();
      return {
        // `installed` predates the WebSocket channel and now means "paired".
        installed: pairing.auth === 'paired',
        connected: status.connected,
        port: status.port,
        auth: status.pending ? 'pending' : pairing.auth,
        ...(pairing.extensionId === undefined ? {} : { extensionId: pairing.extensionId }),
        ...(pairing.extensionVersion === undefined
          ? {}
          : { extensionVersion: pairing.extensionVersion }),
        ...(pairing.lastSeenAt === undefined ? {} : { lastSeenAt: pairing.lastSeenAt }),
      };
    },
    async revokePairing() {
      return { revoked: await options.revoke() };
    },
    async respondToPairing(input) {
      return { ok: await options.pairing.respondToPairing(input.requestId, input.approve) };
    },
  };
}
