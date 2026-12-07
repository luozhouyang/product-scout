import type {
  AiProvider,
  AiProviderUpsert,
  AiTestProviderInput,
  AiTestProviderResult,
} from '@product-intelligence/contracts';
import { newId } from '@product-intelligence/shared';

/**
 * `ai.listProviders` / `ai.saveProvider` / `ai.testProvider` IPC handlers.
 *
 * Keys never cross this boundary: `saveProvider` takes an optional plaintext
 * `apiKey` from the renderer, writes it straight to the encrypted secret store
 * and returns metadata only. `listProviders` reports `hasApiKey` as a boolean.
 *
 * Registration is intentionally not performed here (Task 7 owns the router).
 * Wire it with:
 *
 *   const ai = createAiProvidersIpcHandlers({ settings, secretStore, providerService });
 *   'ai.listProviders': fromMap(ai.listProviders)
 */

/** Callable surface Task 7 can register against the `ai.*` channels. */
export interface AiProvidersIpcHandlers {
  listProviders(): Promise<AiProvider[]>;
  saveProvider(input: AiProviderUpsert): Promise<AiProvider>;
  testProvider(input: AiTestProviderInput): Promise<AiTestProviderResult>;
}

/** The metadata store surface these handlers need. */
export interface AiProviderSettingsPort {
  list(): Promise<AiProvider[]>;
  get(id: string): Promise<AiProvider | undefined>;
  save(input: AiProviderUpsert): Promise<AiProvider>;
}

/** The encrypted secret surface these handlers need. */
export interface AiProviderSecretPort {
  has(key: string): Promise<boolean>;
  set(key: string, value: string): Promise<void>;
}

/** The provider test surface these handlers need. */
export interface AiProviderTestPort {
  testProvider(providerId: string): Promise<AiTestProviderResult>;
}

export interface AiProvidersIpcDependencies {
  settings: AiProviderSettingsPort;
  secretStore: AiProviderSecretPort;
  providerService: AiProviderTestPort;
  /** Defaults to `crypto.randomUUID`; used when a new provider has no id. */
  createId?: (() => string) | undefined;
}

function nonEmptySecret(value: string | undefined): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  return value.trim().length === 0 ? undefined : value;
}

export function createAiProvidersIpcHandlers(
  dependencies: AiProvidersIpcDependencies,
): AiProvidersIpcHandlers {
  const { settings, secretStore, providerService } = dependencies;
  const createId = dependencies.createId ?? newId;

  return {
    async listProviders(): Promise<AiProvider[]> {
      const providers = await settings.list();
      return Promise.all(
        providers.map(async (provider) => ({
          ...provider,
          hasApiKey: await secretStore.has(provider.id),
        })),
      );
    },

    async saveProvider(input: AiProviderUpsert): Promise<AiProvider> {
      const id = input.id ?? createId();
      const apiKey = nonEmptySecret(input.apiKey);

      // Write the secret first. If encryption is unavailable the save fails
      // before any metadata claims a key exists.
      if (apiKey !== undefined) {
        await secretStore.set(id, apiKey);
      }

      const saved = await settings.save({ ...input, id });
      return {
        ...saved,
        hasApiKey: await secretStore.has(id),
      };
    },

    async testProvider(input: AiTestProviderInput): Promise<AiTestProviderResult> {
      return providerService.testProvider(input.providerId);
    },
  };
}
