import type { AiProvider } from '@product-intelligence/contracts';
import { describe, expect, it, vi } from 'vitest';

import { AiProviderService, type AiModelConfig } from './ai-provider-service.ts';

function provider(overrides: Partial<AiProvider> & Pick<AiProvider, 'id'>): AiProvider {
  return {
    name: overrides.id,
    kind: 'openai',
    model: 'gpt-5.2',
    enabled: true,
    hasApiKey: true,
    ...overrides,
  };
}

describe('AiProviderService', () => {
  it('resolves the enabled provider and injects its decrypted key', async () => {
    const secretStore = { get: vi.fn(async () => 'sk-test') };
    const service = new AiProviderService({
      settings: {
        listProviders: () => [provider({ id: 'p1', name: 'OpenAI' })],
      },
      secretStore,
      createModel: (config) => {
        expect(config.apiKey).toBe('sk-test');
        return {} as never;
      },
      generateTest: async () => 'ok',
    });

    await expect(service.resolveDefault()).resolves.toMatchObject({
      providerId: 'p1',
      kind: 'openai',
      model: 'gpt-5.2',
      apiKey: 'sk-test',
    });
    expect(secretStore.get).toHaveBeenCalledWith('p1');
  });

  it('picks the first enabled provider and skips disabled ones', async () => {
    const secretStore = { get: vi.fn(async () => 'sk-second') };
    const service = new AiProviderService({
      settings: {
        listProviders: () => [
          provider({ id: 'disabled', enabled: false }),
          provider({ id: 'enabled', baseUrl: 'https://api.example.com/v1', model: 'gpt-5.2-mini' }),
        ],
      },
      secretStore,
      createModel: () => ({}) as never,
    });

    await expect(service.resolveDefault()).resolves.toEqual({
      providerId: 'enabled',
      kind: 'openai',
      model: 'gpt-5.2-mini',
      apiKey: 'sk-second',
      baseUrl: 'https://api.example.com/v1',
    });
    expect(secretStore.get).toHaveBeenCalledTimes(1);
    expect(secretStore.get).toHaveBeenCalledWith('enabled');
  });

  it('throws INVALID_INPUT when no provider is enabled', async () => {
    const service = new AiProviderService({
      settings: {
        listProviders: () => [provider({ id: 'p1', enabled: false })],
      },
      secretStore: { get: vi.fn() },
    });

    await expect(service.resolveDefault()).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      message: 'No enabled AI provider is configured',
    });
  });

  it('throws INVALID_INPUT when a required key is missing from the secret store', async () => {
    const service = new AiProviderService({
      settings: {
        listProviders: () => [provider({ id: 'p1', kind: 'anthropic' })],
      },
      secretStore: { get: vi.fn(async () => undefined) },
      createModel: () => ({}) as never,
    });

    await expect(service.resolveDefault()).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      message: expect.stringContaining('API key'),
    });
  });

  it('does not require or read a key for ollama', async () => {
    const secretStore = { get: vi.fn(async () => 'sk-ignored') };
    const service = new AiProviderService({
      settings: {
        listProviders: () => [
          provider({ id: 'local', kind: 'ollama', model: 'llama3', hasApiKey: false }),
        ],
      },
      secretStore,
      createModel: () => ({}) as never,
    });

    await expect(service.resolveDefault()).resolves.toEqual({
      providerId: 'local',
      kind: 'ollama',
      model: 'llama3',
    });
    expect(secretStore.get).not.toHaveBeenCalled();
  });

  it('resolves a disabled provider by id for testing', async () => {
    const service = new AiProviderService({
      settings: {
        listProviders: () => [provider({ id: 'p1', enabled: false })],
      },
      secretStore: { get: vi.fn(async () => 'sk-test') },
      createModel: () => ({}) as never,
    });

    await expect(service.resolveProvider('p1')).resolves.toMatchObject({ providerId: 'p1' });
  });

  it('reports latency for a successful provider test', async () => {
    let clock = 1000;
    const seen: AiModelConfig[] = [];
    const service = new AiProviderService({
      settings: {
        listProviders: () => [provider({ id: 'p1' })],
      },
      secretStore: { get: vi.fn(async () => 'sk-test') },
      createModel: (config) => {
        seen.push(config);
        return {} as never;
      },
      generateTest: async () => 'ok',
      now: () => (clock += 25),
    });

    await expect(service.testProvider('p1')).resolves.toEqual({ ok: true, latencyMs: 25 });
    expect(seen).toHaveLength(1);
  });

  it('returns a redacted error when the provider test fails', async () => {
    const service = new AiProviderService({
      settings: {
        listProviders: () => [provider({ id: 'p1' })],
      },
      secretStore: { get: vi.fn(async () => 'sk-test') },
      createModel: () => ({}) as never,
      generateTest: async () => {
        throw new Error('401 unauthorized: sk-test and sk-leaked-token are invalid');
      },
      now: () => 0,
    });

    const result = await service.testProvider('p1');

    expect(result.ok).toBe(false);
    expect(result.error).toBeDefined();
    expect(result.error).not.toContain('sk-test');
    expect(result.error).not.toContain('sk-leaked-token');
    expect(result.error).toContain('[REDACTED]');
  });

  it('returns ok:false instead of throwing for an unknown provider', async () => {
    const service = new AiProviderService({
      settings: { listProviders: () => [] },
      secretStore: { get: vi.fn() },
    });

    await expect(service.testProvider('missing')).resolves.toEqual({
      ok: false,
      error: 'AI provider "missing" is not configured',
    });
  });
});
