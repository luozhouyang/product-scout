import type { AppSettings, AppSettingsUpdate } from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

/**
 * Persistent application settings. The M1 container wires a JSON-backed
 * implementation; until then the router reports `NOT_IMPLEMENTED` instead of
 * inventing defaults the user never chose.
 */
export interface SettingsService {
  get(): AppSettings | Promise<AppSettings>;
  update(input: AppSettingsUpdate): AppSettings | Promise<AppSettings>;
}

export async function getSettings(service: SettingsService | undefined): Promise<AppSettings> {
  if (service === undefined) {
    throw new AppError('NOT_IMPLEMENTED', 'Settings storage is not available yet');
  }
  return service.get();
}

export async function updateSettings(
  service: SettingsService | undefined,
  input: AppSettingsUpdate,
): Promise<AppSettings> {
  if (service === undefined) {
    throw new AppError('NOT_IMPLEMENTED', 'Settings storage is not available yet');
  }
  return service.update(input);
}
