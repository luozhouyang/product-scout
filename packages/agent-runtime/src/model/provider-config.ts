export type AiProviderKind = 'openai' | 'anthropic' | 'opencode' | 'openai_compatible' | 'ollama';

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
  /**
   * Conversation scope for providers that route or cache per conversation.
   * Stable across every run of the same chat session.
   */
  sessionId?: string;
  /** Client identity sent to provider gateways; never an API key. */
  userAgent?: string;
}
