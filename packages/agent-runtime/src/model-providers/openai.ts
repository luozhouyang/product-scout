/**
 * OpenAI adapter (spec §13.2).
 *
 * The API key is a constructor argument; this module never reads environment
 * variables or a database. A prepared client may be injected for tests.
 */

import OpenAI from 'openai';
import type {
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionCreateParamsStreaming,
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from 'openai/resources/chat/completions';

import {
  EMPTY_MODEL_USAGE,
  normalizeModelError,
  requireApiKey,
  type ModelGenerateRequest,
  type ModelGenerateResult,
  type ModelProvider,
  type ModelStreamEvent,
  type ModelToolDefinition,
  type ModelUsage,
} from './provider.ts';

export type OpenAiClient = Pick<OpenAI, 'chat'>;

export const DEFAULT_OPENAI_MODEL = 'gpt-4.1-mini';
export const DEFAULT_OPENAI_MAX_OUTPUT_TOKENS = 1024;

export interface OpenAiModelProviderOptions {
  /** Caller-supplied key. Required unless `client` is injected. */
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  organization?: string;
  /** Preconfigured client, mainly for tests. */
  client?: OpenAiClient;
  maxOutputTokens?: number;
  maxRetries?: number;
}

export class OpenAiModelProvider implements ModelProvider {
  readonly id = 'openai';
  readonly model: string;
  readonly supportsTools = true;
  private readonly client: OpenAiClient;
  private readonly defaultMaxOutputTokens: number;

  constructor(options: OpenAiModelProviderOptions = {}) {
    this.model = options.model ?? DEFAULT_OPENAI_MODEL;
    this.defaultMaxOutputTokens = options.maxOutputTokens ?? DEFAULT_OPENAI_MAX_OUTPUT_TOKENS;
    this.client =
      options.client ??
      new OpenAI({
        apiKey: requireApiKey(options.apiKey, this.id),
        maxRetries: options.maxRetries ?? 0,
        ...(options.baseUrl === undefined ? {} : { baseURL: options.baseUrl }),
        ...(options.organization === undefined ? {} : { organization: options.organization }),
      });
  }

  async generate(request: ModelGenerateRequest): Promise<ModelGenerateResult> {
    const params: ChatCompletionCreateParamsNonStreaming = {
      ...this.baseParams(request),
      stream: false,
    };
    try {
      const completion = await this.client.chat.completions.create(
        params,
        request.signal === undefined ? undefined : { signal: request.signal },
      );
      const choice = completion.choices[0];
      return {
        text: choice?.message?.content ?? '',
        model: completion.model || this.model,
        usage: {
          inputTokens: completion.usage?.prompt_tokens ?? 0,
          outputTokens: completion.usage?.completion_tokens ?? 0,
        },
        ...(choice?.finish_reason === null || choice?.finish_reason === undefined
          ? {}
          : { finishReason: choice.finish_reason }),
      };
    } catch (error) {
      throw normalizeModelError(error, this.id);
    }
  }

  async *stream(request: ModelGenerateRequest): AsyncGenerator<ModelStreamEvent> {
    const params: ChatCompletionCreateParamsStreaming = {
      ...this.baseParams(request),
      stream: true,
      stream_options: { include_usage: true },
    };
    let text = '';
    let usage: ModelUsage = { ...EMPTY_MODEL_USAGE };
    try {
      const stream = await this.client.chat.completions.create(
        params,
        request.signal === undefined ? undefined : { signal: request.signal },
      );
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content;
        if (typeof delta === 'string' && delta.length > 0) {
          text += delta;
          yield { type: 'text.delta', delta };
        }
        if (chunk.usage !== undefined && chunk.usage !== null) {
          usage = {
            inputTokens: chunk.usage.prompt_tokens ?? usage.inputTokens,
            outputTokens: chunk.usage.completion_tokens ?? usage.outputTokens,
          };
        }
      }
    } catch (error) {
      throw normalizeModelError(error, this.id);
    }
    yield { type: 'done', text, usage };
  }

  private baseParams(request: ModelGenerateRequest): ChatCompletionCreateParamsNonStreaming {
    return {
      model: this.model,
      messages: toOpenAiMessages(request),
      max_tokens: request.maxOutputTokens ?? this.defaultMaxOutputTokens,
      ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
      ...(request.responseFormat === 'json'
        ? { response_format: { type: 'json_object' as const } }
        : {}),
      ...(request.tools === undefined || request.tools.length === 0
        ? {}
        : { tools: request.tools.map(toOpenAiTool) }),
    };
  }
}

function toOpenAiMessages(request: ModelGenerateRequest): ChatCompletionMessageParam[] {
  const messages: ChatCompletionMessageParam[] = [];
  if (request.system !== undefined && request.system.trim().length > 0) {
    messages.push({ role: 'system', content: request.system });
  }
  for (const message of request.messages) {
    messages.push({ role: message.role, content: message.content } as ChatCompletionMessageParam);
  }
  return messages;
}

function toOpenAiTool(tool: ModelToolDefinition): ChatCompletionTool {
  return {
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    },
  };
}
