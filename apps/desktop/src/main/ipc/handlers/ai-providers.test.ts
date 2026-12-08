import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AiProviderSettingsStore } from '../../services/ai-provider-settings.ts';
import { SecretStore, type SafeStorageLike } from '../../services/secret-store.ts';
import { createAiProvidersIpcHandlers } from './ai-providers.ts';

let directory: string;
let settings: AiProviderSettingsStore;
let secretStore: SecretStore;

function fakeSafeStorage(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`enc:${value}`, 'utf8'),
    decryptString: (buffer) => {
      const text = buffer.toString('utf8');
      if (!text.startsWith('enc:')) {
        throw new Error('decrypt failed');
      }
      return text.slice('enc:'.length);
    },
  };
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'pi-ai-providers-ipc-'));
  settings = new AiProviderSettingsStore({
    filePath: join(directory, 'ai-providers.json'),
    createId: () => 'generated-provider',
  });
  secretStore = new SecretStore({
    filePath: join(directory, 'secrets.json'),
    safeStorage: fakeSafeStorage(),
  });
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function handlers(
  options: { createId?: () => string; testProvider?: ReturnType<typeof vi.fn> } = {},
) {
  const providerService = {
    testProvider:
      options.testProvider ??
      vi.fn(async () => ({
        ok: true,
        latencyMs: 12,
      })),
  };
  return {
    providerService,
    ai: createAiProvidersIpcHandlers({
      settings,
      secretStore,
      providerService: providerService as never,
      ...(options.createId === undefined ? {} : { createId: options.createId }),
    }),
  };
}

describe('createAiProvidersIpcHandlers', () => {
  it('lists providers and enriches hasApiKey from the secret store', async () => {
    await settings.save({ id: 'p1', name: 'OpenAI', kind: 'openai', model: 'gpt-5.2' });
    await settings.save({ id: 'p2', name: 'Local', kind: 'ollama', model: 'llama3' });
    await secretStore.set('p1', 'sk-openai');

    const result = await handlers().ai.listProviders();

    expect(result).toEqual([
      {
        id: 'p1',
        name: 'OpenAI',
        kind: 'openai',
        model: 'gpt-5.2',
        enabled: true,
        hasApiKey: true,
      },
      {
        id: 'p2',
        name: 'Local',
        kind: 'ollama',
        model: 'llama3',
        enabled: true,
        hasApiKey: false,
      },
    ]);
    expect(JSON.stringify(result)).not.toContain('sk-openai');
  });

  it('saves a key only in the secret store and never echoes it', async () => {
    const { ai } = handlers({ createId: () => 'generated-provider' });

    const saved = await ai.saveProvider({
      name: 'OpenAI',
      kind: 'openai',
      model: 'gpt-5.2',
      apiKey: 'sk-ipc-secret',
    });

    expect(saved).toEqual({
      id: 'generated-provider',
      name: 'OpenAI',
      kind: 'openai',
      model: 'gpt-5.2',
      enabled: true,
      hasApiKey: true,
    });
    expect(JSON.stringify(saved)).not.toContain('sk-ipc-secret');
    await expect(secretStore.get('generated-provider')).resolves.toBe('sk-ipc-secret');

    const metadata = await readFile(join(directory, 'ai-providers.json'), 'utf8');
    expect(metadata).not.toContain('sk-ipc-secret');
    expect(metadata).not.toContain('apiKey');
    expect(metadata).not.toContain('hasApiKey');
    expect(JSON.parse(metadata)).toMatchObject({
      providers: [{ id: 'generated-provider' }],
    });
  });

  it('keeps an existing id and preserves the key when an update omits apiKey', async () => {
    const { ai } = handlers({ createId: () => 'should-not-be-used' });
    await ai.saveProvider({
      id: 'p1',
      name: 'OpenAI',
      kind: 'openai',
      model: 'gpt-5.2',
      apiKey: 'sk-original',
    });

    const updated = await ai.saveProvider({
      id: 'p1',
      name: 'OpenAI (renamed)',
      kind: 'openai',
      model: 'gpt-5.2-mini',
    });

    expect(updated).toMatchObject({
      id: 'p1',
      name: 'OpenAI (renamed)',
      model: 'gpt-5.2-mini',
      hasApiKey: true,
    });
    await expect(secretStore.get('p1')).resolves.toBe('sk-original');
  });

  it('does not store a blank apiKey', async () => {
    const { ai } = handlers();

    const saved = await ai.saveProvider({
      id: 'p1',
      name: 'Local',
      kind: 'ollama',
      model: 'llama3',
      apiKey: '   ',
    });

    expect(saved.hasApiKey).toBe(false);
    await expect(secretStore.has('p1')).resolves.toBe(false);
  });

  it('deletes provider metadata and its encrypted secret', async () => {
    const { ai } = handlers();
    await ai.saveProvider({
      id: 'p1',
      name: 'OpenAI',
      kind: 'openai',
      model: 'gpt-5.2',
      apiKey: 'sk-delete-me',
    });
    await expect(secretStore.has('p1')).resolves.toBe(true);

    await expect(ai.deleteProvider({ providerId: 'p1' })).resolves.toEqual({ deleted: true });

    await expect(settings.get('p1')).resolves.toBeUndefined();
    await expect(secretStore.has('p1')).resolves.toBe(false);
    const metadata = await readFile(join(directory, 'ai-providers.json'), 'utf8');
    expect(metadata).not.toContain('sk-delete-me');
  });

  it('removes an orphaned secret when the metadata is already gone', async () => {
    // Simulate a previous attempt that deleted the metadata but failed to
    // remove the ciphertext.
    await secretStore.set('orphan', 'sk-ipc-secret');
    await expect(secretStore.has('orphan')).resolves.toBe(true);

    const { ai } = handlers();

    await expect(ai.deleteProvider({ providerId: 'orphan' })).resolves.toEqual({
      deleted: false,
    });
    await expect(settings.get('orphan')).resolves.toBeUndefined();
    await expect(secretStore.has('orphan')).resolves.toBe(false);
  });

  it('returns deleted false but always attempts the secret delete for an unknown provider', async () => {
    const del = vi.fn(async () => undefined);
    const weird = createAiProvidersIpcHandlers({
      settings,
      secretStore: { has: async () => false, set: async () => undefined, delete: del },
      providerService: { testProvider: async () => ({ ok: true }) },
    });

    await expect(weird.deleteProvider({ providerId: 'missing' })).resolves.toEqual({
      deleted: false,
    });
    expect(del).toHaveBeenCalledWith('missing');
  });

  it('delegates testProvider to the provider service with the provider id', async () => {
    const testProvider = vi.fn(async () => ({ ok: false, error: 'unauthorized' }));
    const { ai } = handlers({ testProvider });

    await expect(ai.testProvider({ providerId: 'p1' })).resolves.toEqual({
      ok: false,
      error: 'unauthorized',
    });
    expect(testProvider).toHaveBeenCalledWith('p1');
  });

  it('rejects invalid metadata before writing the secret', async () => {
    const set = vi.fn(async () => undefined);
    const ai = createAiProvidersIpcHandlers({
      settings,
      secretStore: { has: async () => false, set, delete: async () => undefined },
      providerService: { testProvider: async () => ({ ok: true }) },
    });

    await expect(
      ai.saveProvider({
        name: '   ',
        kind: 'openai',
        model: 'gpt-5.2',
        apiKey: 'sk-orphan-candidate',
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      message: 'Invalid AI provider settings',
    });
    expect(set).not.toHaveBeenCalled();
    await expect(settings.list()).resolves.toEqual([]);
  });

  it('rolls back the secret when a new provider metadata write fails', async () => {
    const ai = createAiProvidersIpcHandlers({
      settings: {
        list: async () => [],
        get: async () => undefined,
        save: async () => {
          throw new Error('metadata write failed');
        },
        delete: async () => false,
      },
      secretStore,
      providerService: { testProvider: async () => ({ ok: true }) },
      createId: () => 'new-provider',
    });

    await expect(
      ai.saveProvider({
        name: 'OpenAI',
        kind: 'openai',
        model: 'gpt-5.2',
        apiKey: 'sk-ipc-secret',
      }),
    ).rejects.toThrow('metadata write failed');

    await expect(secretStore.has('new-provider')).resolves.toBe(false);
  });

  it('rejects the save when the secret store cannot encrypt', async () => {
    const unavailable = new SecretStore({
      filePath: join(directory, 'unavailable-secrets.json'),
      safeStorage: {
        isEncryptionAvailable: () => false,
        encryptString: () => Buffer.from(''),
        decryptString: () => '',
      },
    });
    const ai = createAiProvidersIpcHandlers({
      settings,
      secretStore: unavailable,
      providerService: { testProvider: async () => ({ ok: true }) },
    });

    await expect(
      ai.saveProvider({
        id: 'p1',
        name: 'OpenAI',
        kind: 'openai',
        model: 'gpt-5.2',
        apiKey: 'sk-ipc-secret',
      }),
    ).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: 'Secure storage is not available on this system',
    });
    await expect(settings.list()).resolves.toEqual([]);
  });
});
