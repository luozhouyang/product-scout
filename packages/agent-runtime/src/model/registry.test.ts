import { describe, expect, it } from 'vitest';

import { createLanguageModel } from './registry.ts';

describe('createLanguageModel', () => {
  it('rejects a hosted provider without an API key', () => {
    expect(() =>
      createLanguageModel({ providerId: 'p1', kind: 'openai', model: 'gpt-5.2' }),
    ).toThrowError(/API key/);
  });

  it('rejects openai_compatible without a base URL', () => {
    expect(() =>
      createLanguageModel({
        providerId: 'compat',
        kind: 'openai_compatible',
        model: 'local-model',
        apiKey: 'test',
      }),
    ).toThrowError(/base URL/);
  });

  it('builds an ollama model without an API key', () => {
    const model = createLanguageModel({
      providerId: 'local',
      kind: 'ollama',
      model: 'qwen3',
      baseUrl: 'http://127.0.0.1:11434/api',
    });
    expect(model).toBeDefined();
  });
});
