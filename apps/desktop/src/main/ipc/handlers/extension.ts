import type {
  ExtensionStatus,
  InstallNativeHostInput,
  InstallNativeHostResult,
  RespondPairingInput,
  RespondPairingResult,
  RevokePairingResult,
  SetExtensionIdInput,
  SetExtensionIdResult,
  UninstallNativeHostInput,
  UninstallNativeHostResult,
} from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

import type { ChannelService } from '../../channel/service.ts';

/**
 * Browser extension status and native-host lifecycle.
 *
 * Status must reflect the live native-messaging server/gateway. Installation
 * must go through the existing native-host installer; IPC never executes a
 * shell command itself.
 */
export interface ExtensionService {
  getStatus(): ExtensionStatus | Promise<ExtensionStatus>;
  installNativeHost(
    input: InstallNativeHostInput,
  ): InstallNativeHostResult | Promise<InstallNativeHostResult>;
  uninstallNativeHost(
    input: UninstallNativeHostInput,
  ): UninstallNativeHostResult | Promise<UninstallNativeHostResult>;
  setExtensionId(input: SetExtensionIdInput): SetExtensionIdResult | Promise<SetExtensionIdResult>;
}

export async function getExtensionStatus(
  service: ExtensionService | undefined,
): Promise<ExtensionStatus> {
  if (service === undefined) {
    throw new AppError('NOT_IMPLEMENTED', 'Extension status is not available yet');
  }
  return service.getStatus();
}

export async function installNativeHost(
  service: ExtensionService | undefined,
  input: InstallNativeHostInput,
): Promise<InstallNativeHostResult> {
  if (service === undefined) {
    throw new AppError('NOT_IMPLEMENTED', 'Native host installation is not available yet');
  }
  return service.installNativeHost(input);
}

export async function uninstallNativeHost(
  service: ExtensionService | undefined,
  input: UninstallNativeHostInput,
): Promise<UninstallNativeHostResult> {
  if (service === undefined) {
    throw new AppError('NOT_IMPLEMENTED', 'Native host uninstall is not available yet');
  }
  return service.uninstallNativeHost(input);
}

export async function setExtensionId(
  service: ExtensionService | undefined,
  input: SetExtensionIdInput,
): Promise<SetExtensionIdResult> {
  if (service === undefined) {
    throw new AppError('NOT_IMPLEMENTED', 'Extension ID configuration is not available yet');
  }
  return service.setExtensionId(input);
}

export async function getChannelStatus(
  service: ChannelService | undefined,
): Promise<ExtensionStatus> {
  if (service === undefined) {
    throw new AppError('NOT_IMPLEMENTED', 'Browser channel is not available');
  }
  return service.getStatus();
}

export async function revokePairing(
  service: ChannelService | undefined,
): Promise<RevokePairingResult> {
  if (service === undefined) {
    throw new AppError('NOT_IMPLEMENTED', 'Browser channel is not available');
  }
  return service.revokePairing();
}

export async function respondToPairing(
  service: ChannelService | undefined,
  input: RespondPairingInput,
): Promise<RespondPairingResult> {
  if (service === undefined) {
    throw new AppError('NOT_IMPLEMENTED', 'Browser channel is not available');
  }
  return service.respondToPairing(input);
}
