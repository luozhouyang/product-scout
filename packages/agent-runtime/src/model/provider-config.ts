export type AiProviderKind = 'openai' | 'anthropic' | 'openai_compatible' | 'ollama';

export interface AiModelConfig {
  /** Stable id used for logs and error context; never an API key. */
  providerId: string;
  kind: AiProviderKind;
  model: string;
  /** Decrypted in the main process and passed in. Never read from env. */
  apiKey?: string;
  /** Required for openai_compatible; optional override for hosted providers. */
  baseUrl?: string;
  headers?: Record<string, string>;
}
