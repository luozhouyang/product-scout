import type { Platform } from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

/** Platform catalogue backed by the `platforms` table. */
export interface PlatformsService {
  list(): Platform[] | Promise<Platform[]>;
  setEnabled(id: string, enabled: boolean): Platform | Promise<Platform>;
}

export async function listPlatforms(service: PlatformsService | undefined): Promise<Platform[]> {
  if (service === undefined) {
    throw new AppError('NOT_IMPLEMENTED', 'Platform catalogue is not available yet');
  }
  return service.list();
}

export async function setPlatformEnabled(
  service: PlatformsService | undefined,
  input: { id: string; enabled: boolean },
): Promise<Platform> {
  if (service === undefined) {
    throw new AppError('NOT_IMPLEMENTED', 'Platform catalogue is not available yet');
  }
  return service.setEnabled(input.id, input.enabled);
}
