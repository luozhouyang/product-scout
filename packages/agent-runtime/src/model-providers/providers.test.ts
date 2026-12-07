import { describe, expect, it, vi } from 'vitest';

import { AnthropicModelProvider, type AnthropicClient } from './anthropic.ts';
import { OpenAiModelProvider, type OpenAiClient } from './openai.ts';
import type { ModelStreamEvent } from './provider.ts';

function caughtError(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('expected the action to throw');
}

describe('OpenAiModelProvider', () => {
  it('requires the caller to inject an API key', () => {
    expect(caughtError(() => new OpenAiModelProvider({}))).toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('maps a completion to text and usage without touching the network', async () => {
    const create = vi.fn().mockResolvedValue({
      model: 'gpt-test',
      choices: [{ message: { content: '{"steps":[]}' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    });
    const client = { chat: { completions: { create } } } as unknown as OpenAiClient;
    const provider = new OpenAiModelProvider({ client, model: 'gpt-test' });

    const result = await provider.generate({
      system: 'Return JSON only.',
      messages: [{ role: 'user', content: 'plan it' }],
      responseFormat: 'json',
      maxOutputTokens: 64,
      tools: [
        {
          name: 'search_marketplace_products',
          description: 'Search listings',
          inputSchema: { type: 'object' },
        },
      ],
    });

    expect(result).toMatchObject({
      text: '{"steps":[]}',
      model: 'gpt-test',
      usage: { inputTokens: 10, outputTokens: 5 },
      finishReason: 'stop',
    });
    const params = create.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(params).toMatchObject({
      model: 'gpt-test',
      max_tokens: 64,
      response_format: { type: 'json_object' },
    });
    expect(params['messages']).toEqual([
      { role: 'system', content: 'Return JSON only.' },
      { role: 'user', content: 'plan it' },
    ]);
    expect(params['tools']).toEqual([
      {
        type: 'function',
        function: {
          name: 'search_marketplace_products',
          description: 'Search listings',
          parameters: { type: 'object' },
        },
      },
    ]);
  });

  it('wraps SDK failures as model errors', async () => {
    const create = vi.fn().mockRejectedValue(new Error('socket closed'));
    const client = { chat: { completions: { create } } } as unknown as OpenAiClient;
    const provider = new OpenAiModelProvider({ client });

    await expect(provider.generate({ messages: [] })).rejects.toMatchObject({
      code: 'MODEL_ERROR',
    });
  });

  it('streams text deltas and final usage', async () => {
    async function* chunks() {
      yield { choices: [{ delta: { content: 'Hel' } }], usage: null };
      yield { choices: [{ delta: { content: 'lo' } }], usage: null };
      yield { choices: [], usage: { prompt_tokens: 3, completion_tokens: 2 } };
    }
    const create = vi.fn().mockResolvedValue(chunks());
    const client = { chat: { completions: { create } } } as unknown as OpenAiClient;
    const provider = new OpenAiModelProvider({ client });

    const events: ModelStreamEvent[] = [];
    for await (const event of provider.stream({
      messages: [{ role: 'user', content: 'hi' }],
    })) {
      events.push(event);
    }

    expect(events.filter((event) => event.type === 'text.delta')).toEqual([
      { type: 'text.delta', delta: 'Hel' },
      { type: 'text.delta', delta: 'lo' },
    ]);
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      text: 'Hello',
      usage: { inputTokens: 3, outputTokens: 2 },
    });
  });
});

describe('AnthropicModelProvider', () => {
  it('requires the caller to inject an API key', () => {
    expect(caughtError(() => new AnthropicModelProvider({}))).toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('maps text blocks and usage without touching the network', async () => {
    const create = vi.fn().mockResolvedValue({
      model: 'claude-test',
      stop_reason: 'end_turn',
      content: [
        { type: 'text', text: 'hello ' },
        { type: 'text', text: 'world' },
      ],
      usage: { input_tokens: 3, output_tokens: 4 },
    });
    const client = { messages: { create } } as unknown as AnthropicClient;
    const provider = new AnthropicModelProvider({ client, model: 'claude-test' });

    const result = await provider.generate({
      system: 'Return JSON only.',
      messages: [{ role: 'user', content: 'plan it' }],
      responseFormat: 'json',
      tools: [
        {
          name: 'search_marketplace_products',
          description: 'Search listings',
          inputSchema: { type: 'object' },
        },
      ],
    });

    expect(result).toMatchObject({
      text: 'hello world',
      model: 'claude-test',
      usage: { inputTokens: 3, outputTokens: 4 },
      finishReason: 'end_turn',
    });
    const params = create.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(params).toMatchObject({
      model: 'claude-test',
      max_tokens: expect.any(Number),
      system: expect.stringContaining('JSON'),
    });
    expect(params['messages']).toEqual([{ role: 'user', content: 'plan it' }]);
    expect(params['tools']).toEqual([
      {
        name: 'search_marketplace_products',
        description: 'Search listings',
        input_schema: { type: 'object' },
      },
    ]);
  });

  it('wraps SDK failures as model errors', async () => {
    const create = vi.fn().mockRejectedValue(new Error('overloaded'));
    const client = { messages: { create } } as unknown as AnthropicClient;
    const provider = new AnthropicModelProvider({ client });

    await expect(provider.generate({ messages: [] })).rejects.toMatchObject({
      code: 'MODEL_ERROR',
    });
  });

  it('streams text deltas and usage', async () => {
    async function* events() {
      yield { type: 'message_start', message: { usage: { input_tokens: 3, output_tokens: 0 } } };
      yield { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hi' } };
      yield { type: 'message_delta', usage: { output_tokens: 4 } };
      yield { type: 'message_stop' };
    }
    const create = vi.fn().mockResolvedValue(events());
    const client = { messages: { create } } as unknown as AnthropicClient;
    const provider = new AnthropicModelProvider({ client });

    const collected: ModelStreamEvent[] = [];
    for await (const event of provider.stream({
      messages: [{ role: 'user', content: 'hi' }],
    })) {
      collected.push(event);
    }

    expect(collected.filter((event) => event.type === 'text.delta')).toEqual([
      { type: 'text.delta', delta: 'Hi' },
    ]);
    expect(collected.at(-1)).toMatchObject({
      type: 'done',
      text: 'Hi',
      usage: { inputTokens: 3, outputTokens: 4 },
    });
  });
});
