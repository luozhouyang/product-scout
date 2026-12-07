/**
 * Anthropic adapter (spec §13.2).
 *
 * Same contract as the OpenAI adapter: the caller supplies the API key (or a
 * prepared client), and nothing here reads environment variables.
 */

import Anthropic from '@anthropic-ai/sdk';
import type {
  MessageCreateParamsNonStreaming,
  MessageCreateParamsStreaming,
  MessageParam,
  Tool,
} from '@anthropic-ai/sdk/resources/messages';

import {
  EMPTY_MODEL_USAGE,
  normalizeModelError,
  requireApiKey,
  type ModelGenerateRequest,
  type ModelGenerateResult,
  type ModelMessage,
  type ModelProvider,
  type ModelStreamEvent,
  type ModelToolDefinition,
  type ModelUsage,
} from './provider.ts';

export type AnthropicClient = Pick<Anthropic, 'messages'>;

export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-4-5';
export const DEFAULT_ANTHROPIC_MAX_OUTPUT_TOKENS = 4096;

const JSON_INSTRUCTION = 'Respond with a single JSON object and no prose or markdown fences.';

export interface AnthropicModelProviderOptions {
  /** Caller-supplied key. Required unless `client` is injected. */
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  client?: AnthropicClient;
  maxOutputTokens?: number;
  maxRetries?: number;
}

export class AnthropicModelProvider implements ModelProvider {
  readonly id = 'anthropic';
  readonly model: string;
  readonly supportsTools = true;
  private readonly client: AnthropicClient;
  private readonly defaultMaxOutputTokens: number;

  constructor(options: AnthropicModelProviderOptions = {}) {
    this.model = options.model ?? DEFAULT_ANTHROPIC_MODEL;
    this.defaultMaxOutputTokens = options.maxOutputTokens ?? DEFAULT_ANTHROPIC_MAX_OUTPUT_TOKENS;
    this.client =
      options.client ??
      new Anthropic({
        apiKey: requireApiKey(options.apiKey, this.id),
        maxRetries: options.maxRetries ?? 0,
        ...(options.baseUrl === undefined ? {} : { baseURL: options.baseUrl }),
      });
  }

  async generate(request: ModelGenerateRequest): Promise<ModelGenerateResult> {
    const params: MessageCreateParamsNonStreaming = {
      ...this.baseParams(request),
      stream: false,
    };
    try {
      const message = await this.client.messages.create(
        params,
        request.signal === undefined ? undefined : { signal: request.signal },
      );
      return {
        text: message.content.map((block) => (block.type === 'text' ? block.text : '')).join(''),
        model: message.model || this.model,
        usage: {
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens,
        },
        ...(message.stop_reason === null ? {} : { finishReason: message.stop_reason }),
      };
    } catch (error) {
      throw normalizeModelError(error, this.id);
    }
  }

  async *stream(request: ModelGenerateRequest): AsyncGenerator<ModelStreamEvent> {
    const params: MessageCreateParamsStreaming = {
      ...this.baseParams(request),
      stream: true,
    };
    let text = '';
    let usage: ModelUsage = { ...EMPTY_MODEL_USAGE };
    try {
      const stream = await this.client.messages.create(
        params,
        request.signal === undefined ? undefined : { signal: request.signal },
      );
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          text += event.delta.text;
          yield { type: 'text.delta', delta: event.delta.text };
        } else if (event.type === 'message_start') {
          usage = {
            inputTokens: event.message.usage.input_tokens,
            outputTokens: event.message.usage.output_tokens,
          };
        } else if (event.type === 'message_delta') {
          usage = { ...usage, outputTokens: event.usage.output_tokens };
        }
      }
    } catch (error) {
      throw normalizeModelError(error, this.id);
    }
    yield { type: 'done', text, usage };
  }

  private baseParams(request: ModelGenerateRequest): MessageCreateParamsNonStreaming {
    const system = toAnthropicSystemPrompt(request);
    return {
      model: this.model,
      max_tokens: request.maxOutputTokens ?? this.defaultMaxOutputTokens,
      messages: toAnthropicMessages(request.messages),
      ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
      ...(system === undefined ? {} : { system }),
      ...(request.tools === undefined || request.tools.length === 0
        ? {}
        : { tools: request.tools.map(toAnthropicTool) }),
    };
  }
}

function toAnthropicMessages(messages: readonly ModelMessage[]): MessageParam[] {
  return messages
    .filter(
      (message): message is ModelMessage & { role: 'user' | 'assistant' } =>
        message.role === 'user' || message.role === 'assistant',
    )
    .map((message) => ({ role: message.role, content: message.content }));
}

function toAnthropicSystemPrompt(request: ModelGenerateRequest): string | undefined {
  const parts = [request.system ?? ''];
  for (const message of request.messages) {
    if (message.role === 'system') {
      parts.push(message.content);
    }
  }
  if (request.responseFormat === 'json') {
    parts.push(JSON_INSTRUCTION);
  }
  const system = parts.filter((part) => part.trim().length > 0).join('\n\n');
  return system.length === 0 ? undefined : system;
}

function toAnthropicTool(tool: ModelToolDefinition): Tool {
  return {
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema as Tool['input_schema'],
  };
}
