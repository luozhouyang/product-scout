import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';
import { createOllama } from 'ollama-ai-provider-v2';

import type { AiModelConfig } from './provider-config.ts';

function requireValue(value: string | undefined, field: string): string {
  if (value === undefined || value.trim().length === 0) {
    throw new Error(`${field} is required; the caller must supply it (no environment lookup)`);
  }
  return value;
}

export function createLanguageModel(config: AiModelConfig): LanguageModel {
  switch (config.kind) {
    case 'openai':
      return createOpenAI({
        apiKey: requireValue(config.apiKey, 'API key'),
        ...(config.baseUrl === undefined ? {} : { baseURL: config.baseUrl }),
        ...(config.headers === undefined ? {} : { headers: config.headers }),
      })(config.model);

    case 'anthropic':
      return createAnthropic({
        apiKey: requireValue(config.apiKey, 'API key'),
        ...(config.baseUrl === undefined ? {} : { baseURL: config.baseUrl }),
        ...(config.headers === undefined ? {} : { headers: config.headers }),
      })(config.model);

    case 'openai_compatible':
      return createOpenAICompatible({
        name: config.providerId,
        apiKey: requireValue(config.apiKey, 'API key'),
        baseURL: requireValue(config.baseUrl, 'base URL'),
        ...(config.headers === undefined ? {} : { headers: config.headers }),
      })(config.model);

    case 'ollama':
      return createOllama({
        baseURL: config.baseUrl ?? 'http://127.0.0.1:11434/api',
        ...(config.headers === undefined ? {} : { headers: config.headers }),
      })(config.model);
  }
}
