import type { AppSettings, AppSettingsUpdate, ToolsetSetting } from '@product-scout/contracts';
import { AppError } from '@product-scout/shared';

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

/**
 * The research agent's tool-surface budget. Kept separate from `AppSettings`
 * because the latter has no toolset field and is still unwired in the M1
 * container.
 */
export interface ToolsetSettingsService {
  get(): ToolsetSetting | Promise<ToolsetSetting>;
  update(input: ToolsetSetting): ToolsetSetting | Promise<ToolsetSetting>;
}

export async function getToolset(
  service: ToolsetSettingsService | undefined,
): Promise<ToolsetSetting> {
  if (service === undefined) {
    throw new AppError('NOT_IMPLEMENTED', 'Toolset settings storage is not available yet');
  }
  return service.get();
}

export async function updateToolset(
  service: ToolsetSettingsService | undefined,
  input: ToolsetSetting,
): Promise<ToolsetSetting> {
  if (service === undefined) {
    throw new AppError('NOT_IMPLEMENTED', 'Toolset settings storage is not available yet');
  }
  return service.update(input);
}
