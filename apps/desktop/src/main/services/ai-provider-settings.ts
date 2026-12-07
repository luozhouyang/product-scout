import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import {
  AiProviderSchema,
  AiProviderUpsertSchema,
  type AiProvider,
  type AiProviderUpsert,
} from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

/**
 * Persisted AI provider metadata (architecture §17.4).
 *
 * Only non-secret fields live here. API keys are encrypted by `SecretStore`
 * and are never accepted from this store's input or written to its file. The
 * returned `AiProvider.hasApiKey` is always `false`; the IPC handler enriches
 * it from the secret store.
 *
 * The file is `<userData>/ai-providers.json` and is written atomically with
 * mode `0600`. A missing file reads as an empty list; a malformed file raises
 * a sanitized error so a parse bug cannot silently erase user settings.
 */

/** The subset of `node:fs/promises` this store uses (injectable for tests). */
export interface AiProviderSettingsFileSystem {
  readFile(path: string, encoding: 'utf8'): Promise<string>;
  writeFile(path: string, data: string, options: { mode: number }): Promise<void>;
  rename(source: string, destination: string): Promise<void>;
  chmod(path: string, mode: number): Promise<void>;
  mkdir(path: string, options: { recursive: true }): Promise<string | undefined>;
  unlink(path: string): Promise<void>;
}

export interface AiProviderSettingsStoreOptions {
  /** Usually `<userData>/ai-providers.json`. */
  filePath: string;
  /**
   * Accepted for symmetry with other settings stores. Provider records have no
   * timestamp in the IPC contract, so this value is never persisted.
   */
  now?: (() => Date) | undefined;
  /** Defaults to `crypto.randomUUID`. */
  createId?: (() => string) | undefined;
  fs?: AiProviderSettingsFileSystem | undefined;
}

/** On-disk document shape; entries are the same shape the IPC returns. */
interface ProviderDocument {
  version: 1;
  providers: AiProvider[];
}

const FILE_VERSION = 1;

const FILE_MODE = 0o600;

const nodeFileSystem: AiProviderSettingsFileSystem = {
  readFile: (path, encoding) => readFile(path, encoding),
  writeFile: (path, data, options) => writeFile(path, data, options),
  rename: (source, destination) => rename(source, destination),
  chmod: (path, mode) => chmod(path, mode),
  mkdir: async (path, options) => mkdir(path, options),
  unlink: (path) => unlink(path),
};

function isEnoent(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOENT'
  );
}

function unreadable(): AppError {
  return new AppError('INTERNAL_ERROR', 'Unable to read AI provider settings');
}

function unwritable(): AppError {
  return new AppError('INTERNAL_ERROR', 'Unable to store AI provider settings');
}

function invalidInput(): AppError {
  // Never embed the Zod issue list: the raw input may contain an API key.
  return new AppError('INVALID_INPUT', 'Invalid AI provider settings');
}

function emptyDocument(): ProviderDocument {
  return { version: FILE_VERSION, providers: [] };
}

function cloneProvider(provider: AiProvider): AiProvider {
  return {
    id: provider.id,
    name: provider.name,
    kind: provider.kind,
    ...(provider.baseUrl === undefined ? {} : { baseUrl: provider.baseUrl }),
    model: provider.model,
    enabled: provider.enabled,
    hasApiKey: provider.hasApiKey,
  };
}

function isProviderDocument(value: unknown): value is ProviderDocument {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as { version?: unknown; providers?: unknown };
  return candidate.version === FILE_VERSION && Array.isArray(candidate.providers);
}

export class AiProviderSettingsStore {
  readonly #filePath: string;
  readonly #createId: () => string;
  readonly #fs: AiProviderSettingsFileSystem;

  constructor(options: AiProviderSettingsStoreOptions) {
    this.#filePath = options.filePath;
    this.#createId = options.createId ?? (() => randomUUID());
    this.#fs = options.fs ?? nodeFileSystem;
  }

  /** Returns every configured provider, in file order. */
  async list(): Promise<AiProvider[]> {
    const document = await this.#load();
    return document.providers.map(cloneProvider);
  }

  /** Returns one provider or `undefined`; never exposes a stored secret. */
  async get(id: string): Promise<AiProvider | undefined> {
    const document = await this.#load();
    const provider = document.providers.find((entry) => entry.id === id);
    return provider === undefined ? undefined : cloneProvider(provider);
  }

  /**
   * Inserts or updates provider metadata. A missing `id` is generated; the
   * `apiKey` field is ignored entirely. `hasApiKey` is not persisted and is
   * returned as `false` for the IPC layer to enrich.
   */
  async save(input: AiProviderUpsert): Promise<AiProvider> {
    const baseUrl = input.baseUrl?.trim();
    const candidate: unknown = {
      ...(input.id === undefined ? {} : { id: input.id }),
      name: input.name.trim(),
      kind: input.kind,
      ...(baseUrl === undefined || baseUrl.length === 0 ? {} : { baseUrl }),
      model: input.model.trim(),
      ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
    };
    const parsed = AiProviderUpsertSchema.safeParse(candidate);
    if (!parsed.success) {
      throw invalidInput();
    }

    const document = await this.#load();
    const id = parsed.data.id ?? this.#createId();
    if (id.trim().length === 0) {
      throw invalidInput();
    }

    const existingIndex = document.providers.findIndex((entry) => entry.id === id);
    const existing = existingIndex === -1 ? undefined : document.providers[existingIndex];
    const provider: AiProvider = {
      id,
      name: parsed.data.name,
      kind: parsed.data.kind,
      ...(parsed.data.baseUrl === undefined ? {} : { baseUrl: parsed.data.baseUrl }),
      model: parsed.data.model,
      // Preserve an existing toggle when an update omits it; new rows default on.
      enabled: parsed.data.enabled ?? existing?.enabled ?? true,
      // Derived from SecretStore by the handler; never persisted here.
      hasApiKey: false,
    };

    const providers = [...document.providers];
    if (existingIndex === -1) {
      providers.push(provider);
    } else {
      providers[existingIndex] = provider;
    }

    await this.#persist({ version: FILE_VERSION, providers });
    return cloneProvider(provider);
  }

  async #load(): Promise<ProviderDocument> {
    let raw: string;
    try {
      raw = await this.#fs.readFile(this.#filePath, 'utf8');
    } catch (error) {
      if (isEnoent(error)) {
        return emptyDocument();
      }
      throw unreadable();
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw unreadable();
    }
    if (!isProviderDocument(parsed)) {
      throw unreadable();
    }

    const providers: AiProvider[] = [];
    for (const entry of parsed.providers) {
      const result = AiProviderSchema.safeParse(entry);
      if (!result.success) {
        throw unreadable();
      }
      providers.push(result.data);
    }
    return { version: FILE_VERSION, providers };
  }

  async #persist(document: ProviderDocument): Promise<void> {
    const directory = dirname(this.#filePath);
    try {
      await this.#fs.mkdir(directory, { recursive: true });
    } catch {
      throw unwritable();
    }

    const temporaryPath = `${this.#filePath}.${randomUUID()}.tmp`;
    try {
      await this.#fs.writeFile(temporaryPath, JSON.stringify(document), {
        mode: FILE_MODE,
      });
      await this.#fs.chmod(temporaryPath, FILE_MODE);
      await this.#fs.rename(temporaryPath, this.#filePath);
      await this.#fs.chmod(this.#filePath, FILE_MODE);
    } catch {
      await this.#fs.unlink(temporaryPath).catch(() => undefined);
      throw unwritable();
    }
  }
}
