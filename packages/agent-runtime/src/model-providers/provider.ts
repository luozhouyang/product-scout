/**
 * Common model-provider contract (spec §13.2).
 *
 * The runtime never instantiates a vendor SDK itself: callers inject a provider
 * (or an adapter configured with a caller-supplied API key). That keeps tests
 * network-free and keeps secret lookup out of this package.
 */

import { AppError, isAppError } from '@product-intelligence/shared';

export type ModelMessageRole = 'system' | 'user' | 'assistant';

export interface ModelMessage {
  role: ModelMessageRole;
  content: string;
}

export interface ModelToolDefinition {
  name: string;
  description: string;
  /** JSON schema for the tool arguments. */
  inputSchema: Record<string, unknown>;
}

export type ModelResponseFormat = 'text' | 'json';

export interface ModelGenerateRequest {
  system?: string;
  messages: readonly ModelMessage[];
  tools?: readonly ModelToolDefinition[];
  temperature?: number;
  maxOutputTokens?: number;
  responseFormat?: ModelResponseFormat;
  signal?: AbortSignal;
}

export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
}

export const EMPTY_MODEL_USAGE: ModelUsage = { inputTokens: 0, outputTokens: 0 };

export function addModelUsage(left: ModelUsage, right: ModelUsage): ModelUsage {
  return {
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
  };
}

export function totalModelTokens(usage: ModelUsage): number {
  return usage.inputTokens + usage.outputTokens;
}

export interface ModelGenerateResult {
  text: string;
  model: string;
  usage: ModelUsage;
  finishReason?: string;
}

export type ModelStreamEvent =
  | { type: 'text.delta'; delta: string }
  | { type: 'usage'; usage: ModelUsage }
  | { type: 'done'; text: string; usage: ModelUsage; finishReason?: string };

/**
 * A model provider is a thin, stateless wrapper over one vendor API.
 * `supportsTools` tells the planner whether a JSON plan can be requested in a
 * single turn.
 */
export interface ModelProvider {
  readonly id: string;
  readonly model: string;
  readonly supportsTools: boolean;
  generate(request: ModelGenerateRequest): Promise<ModelGenerateResult>;
  stream(request: ModelGenerateRequest): AsyncIterable<ModelStreamEvent>;
}

/** The subset the planner needs. */
export type GenerateCapableProvider = Pick<ModelProvider, 'generate'>;

/**
 * The loose provider shape the executor accepts. Narration is optional, so a
 * provider that only implements `generate` can still be driven by a plan.
 */
export interface AgentModelProvider {
  readonly id?: string;
  readonly model?: string;
  readonly supportsTools?: boolean;
  generate?: (request: ModelGenerateRequest) => Promise<ModelGenerateResult>;
  stream?: (request: ModelGenerateRequest) => AsyncIterable<ModelStreamEvent>;
}

export function modelError(
  message: string,
  options: { provider?: string; retryable?: boolean; cause?: unknown } = {},
): AppError {
  return new AppError('MODEL_ERROR', message, {
    retryable: options.retryable ?? false,
    ...(options.provider === undefined ? {} : { context: { provider: options.provider } }),
    ...(options.cause === undefined ? {} : { cause: options.cause }),
  });
}

/** Normalizes an SDK/runtime failure into an `AppError` with code MODEL_ERROR. */
export function normalizeModelError(error: unknown, provider: string): AppError {
  if (isAppError(error)) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return modelError(`${provider} request failed: ${message}`, {
    provider,
    retryable: true,
    cause: error,
  });
}

/** API keys are always supplied by the caller, never read from the environment. */
export function requireApiKey(apiKey: string | undefined, provider: string): string {
  if (typeof apiKey !== 'string' || apiKey.trim().length === 0) {
    throw new AppError(
      'INVALID_INPUT',
      `${provider} requires an API key supplied by the caller; environment lookup is not supported`,
      { context: { provider } },
    );
  }
  return apiKey;
}

/** Reads token usage from a provider result, tolerating partial payloads. */
export function readUsage(value: unknown): ModelUsage | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const usage = (value as { usage?: unknown }).usage;
  if (typeof usage !== 'object' || usage === null) {
    return undefined;
  }
  const inputTokens = (usage as { inputTokens?: unknown }).inputTokens;
  const outputTokens = (usage as { outputTokens?: unknown }).outputTokens;
  if (typeof inputTokens !== 'number' || typeof outputTokens !== 'number') {
    return undefined;
  }
  return { inputTokens, outputTokens };
}
