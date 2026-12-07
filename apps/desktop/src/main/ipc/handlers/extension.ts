import type {
  ExtensionStatus,
  InstallNativeHostInput,
  InstallNativeHostResult,
} from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

/**
 * Browser extension status and native-host installation.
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
