import type { AgentEvent } from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';
import { describe, expect, it, vi } from 'vitest';

import { AgentExecutor } from './task-executor.ts';

function createProvider() {
  return {
    stream: vi.fn(),
    generate: vi.fn().mockResolvedValue({
      text: '',
      model: 'test-model',
      usage: { inputTokens: 0, outputTokens: 0 },
    }),
    supportsTools: true,
  };
}

async function collect(events: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const collected: AgentEvent[] = [];
  for await (const event of events) {
    collected.push(event);
  }
  return collected;
}

describe('AgentExecutor', () => {
  it('stops after the maximum number of tool calls', async () => {
    const provider = { stream: vi.fn(), generate: vi.fn(), supportsTools: true };
    const executor = new AgentExecutor({ provider, maxToolCalls: 1 });
    const events: AgentEvent[] = [];
    for await (const event of executor.run(
      {
        steps: [
          { tool: 'a', input: {} },
          { tool: 'b', input: {} },
        ],
      },
      { call: vi.fn().mockResolvedValue({ ok: true }) },
    )) {
      events.push(event);
    }
    expect(events.at(-1)?.type).toBe('failed');
  });

  it('executes steps in dependency order', async () => {
    const calls: string[] = [];
    const tools = {
      call: vi.fn().mockImplementation((tool: string) => {
        calls.push(tool);
        return Promise.resolve({ tool });
      }),
    };
    const executor = new AgentExecutor({ provider: createProvider(), retries: 0 });

    const events = await collect(
      executor.run(
        {
          steps: [
            { id: 'c', tool: 'third', dependsOn: ['b'] },
            { id: 'a', tool: 'first' },
            { id: 'b', tool: 'second', dependsOn: ['a'] },
          ],
        },
        tools,
        { sessionId: 'session-1' },
      ),
    );

    expect(calls).toEqual(['first', 'second', 'third']);
    expect(events[0]?.type).toBe('plan.created');
    expect(events.at(-1)?.type).toBe('completed');
    expect(events.filter((event) => event.type === 'tool.result')).toHaveLength(3);
  });

  it('reports an unknown tool as a structured failure without calling it', async () => {
    const tools = { names: ['known'], call: vi.fn() };
    const executor = new AgentExecutor({ provider: createProvider(), retries: 0 });

    const events = await collect(
      executor.run({ steps: [{ tool: 'drop_database', input: {} }] }, tools, {
        sessionId: 'session-1',
      }),
    );

    expect(tools.call).not.toHaveBeenCalled();
    expect(events.map((event) => event.type)).toEqual(['plan.created', 'failed']);
    expect(events.at(-1)).toMatchObject({ type: 'failed' });
    const failure = events.at(-1);
    expect(failure?.type === 'failed' ? failure.error : '').toContain('unknown tool');
  });

  it('retries a transient tool failure once before succeeding', async () => {
    const call = vi
      .fn()
      .mockRejectedValueOnce(
        new AppError('RATE_LIMITED', 'temporary network failure', { retryable: true }),
      )
      .mockResolvedValue({ ok: true });
    const sleep = vi.fn().mockResolvedValue(undefined);
    const executor = new AgentExecutor({
      provider: createProvider(),
      retries: 1,
      backoffMs: 5,
      sleep,
    });

    const events = await collect(
      executor.run({ steps: [{ tool: 'a', input: {} }] }, { call }, { sessionId: 'session-1' }),
    );

    expect(call).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(events.at(-1)?.type).toBe('completed');
  });

  it('does not retry a non-retryable tool failure', async () => {
    const call = vi
      .fn()
      .mockRejectedValue(new AppError('INVALID_DATA', 'bad input', { retryable: false }));
    const executor = new AgentExecutor({ provider: createProvider(), retries: 1 });

    const events = await collect(
      executor.run({ steps: [{ tool: 'a', input: {} }] }, { call }, { sessionId: 'session-1' }),
    );

    expect(call).toHaveBeenCalledTimes(1);
    expect(events.at(-1)?.type).toBe('failed');
    expect(events.some((event) => event.type === 'completed')).toBe(false);
  });

  it('times out a tool call, aborts the in-flight tool and reports it', async () => {
    let observedAbort = false;
    const call = vi.fn().mockImplementation(
      (_tool: string, _input: unknown, context: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          context.signal?.addEventListener('abort', () => {
            observedAbort = true;
            reject(new Error('aborted'));
          });
        }),
    );
    const executor = new AgentExecutor({
      provider: createProvider(),
      retries: 0,
      toolTimeoutMs: 10,
    });

    const events = await collect(
      executor.run({ steps: [{ tool: 'a', input: {} }] }, { call }, { sessionId: 'session-1' }),
    );

    const failure = events.at(-1);
    expect(failure?.type).toBe('failed');
    expect(failure?.type === 'failed' ? failure.error : '').toContain('timed out');
    expect(observedAbort).toBe(true);
  });

  it('cancels an in-flight tool call and settles it with a result', async () => {
    const controller = new AbortController();
    let observedAbort = false;
    const call = vi.fn().mockImplementation(
      (_tool: string, _input: unknown, context: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          context.signal?.addEventListener('abort', () => {
            observedAbort = true;
            reject(new Error('aborted'));
          });
        }),
    );
    const executor = new AgentExecutor({ provider: createProvider(), retries: 0 });
    const events: AgentEvent[] = [];

    for await (const event of executor.run(
      { steps: [{ tool: 'slow', input: {} }] },
      { call },
      { sessionId: 'session-1', signal: controller.signal },
    )) {
      events.push(event);
      if (event.type === 'tool.called') {
        setTimeout(() => controller.abort(), 5);
      }
    }

    expect(observedAbort).toBe(true);
    expect(events.at(-1)?.type).toBe('cancelled');
    expect(
      events.some(
        (event) => event.type === 'tool.result' && event.error?.includes('TASK_CANCELLED'),
      ),
    ).toBe(true);
  });

  it('cancels during retry backoff and settles the tool call', async () => {
    const controller = new AbortController();
    const call = vi
      .fn()
      .mockRejectedValue(new AppError('RATE_LIMITED', 'temporary', { retryable: true }));
    const sleep = vi.fn().mockImplementation(
      (_ms: number, signal?: AbortSignal) =>
        new Promise<void>((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const executor = new AgentExecutor({
      provider: createProvider(),
      retries: 1,
      backoffMs: 0,
      sleep,
    });
    const events: AgentEvent[] = [];

    for await (const event of executor.run(
      { steps: [{ tool: 'slow', input: {} }] },
      { call },
      { sessionId: 'session-1', signal: controller.signal },
    )) {
      events.push(event);
      if (event.type === 'tool.called') {
        setTimeout(() => controller.abort(), 5);
      }
    }

    expect(call).toHaveBeenCalledTimes(1);
    expect(events.at(-1)?.type).toBe('cancelled');
    expect(
      events.some(
        (event) => event.type === 'tool.result' && event.error?.includes('TASK_CANCELLED'),
      ),
    ).toBe(true);
  });

  it('does not retry a plain Error', async () => {
    const call = vi.fn().mockRejectedValue(new Error('deterministic failure'));
    const executor = new AgentExecutor({ provider: createProvider(), retries: 1 });

    const events = await collect(
      executor.run({ steps: [{ tool: 'a', input: {} }] }, { call }, { sessionId: 'session-1' }),
    );

    expect(call).toHaveBeenCalledTimes(1);
    expect(events.at(-1)?.type).toBe('failed');
  });

  it('ignores non-finite step and tool-call budgets instead of disabling caps', async () => {
    const executor = new AgentExecutor({
      provider: createProvider(),
      maxSteps: Number.NaN,
      maxToolCalls: Number.NaN,
    });
    const tools = { call: vi.fn().mockResolvedValue({ ok: true }) };

    const capped = await collect(
      executor.run({ steps: Array.from({ length: 13 }, () => ({ tool: 'a', input: {} })) }, tools, {
        sessionId: 'session-1',
      }),
    );
    expect(capped.at(-1)?.type).toBe('failed');

    const budgeted = await collect(
      executor.run(
        {
          steps: [
            { tool: 'a', input: {} },
            { tool: 'b', input: {} },
          ],
        },
        tools,
        { sessionId: 'session-2' },
      ),
    );
    expect(budgeted.at(-1)?.type).toBe('completed');
    expect(tools.call).toHaveBeenCalledTimes(2);
  });

  it('falls back to the default retry count for a non-finite value', async () => {
    const call = vi
      .fn()
      .mockRejectedValue(new AppError('RATE_LIMITED', 'temporary', { retryable: true }));
    const sleep = vi.fn().mockResolvedValue(undefined);
    const executor = new AgentExecutor({
      provider: createProvider(),
      retries: Number.POSITIVE_INFINITY,
      backoffMs: 0,
      sleep,
    });

    const events = await collect(
      executor.run({ steps: [{ tool: 'a', input: {} }] }, { call }, { sessionId: 'session-1' }),
    );

    expect(call).toHaveBeenCalledTimes(2);
    expect(events.at(-1)?.type).toBe('failed');
  });

  it('cancels before the first tool call when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const tools = { call: vi.fn() };
    const executor = new AgentExecutor({ provider: createProvider() });

    const events = await collect(
      executor.run({ steps: [{ tool: 'a', input: {} }] }, tools, {
        sessionId: 'session-1',
        signal: controller.signal,
      }),
    );

    expect(tools.call).not.toHaveBeenCalled();
    expect(events).toEqual([{ type: 'cancelled', sessionId: 'session-1' }]);
  });

  it('fails before executing a plan with more than twelve steps', async () => {
    const tools = { call: vi.fn() };
    const executor = new AgentExecutor({ provider: createProvider() });

    const events = await collect(
      executor.run(
        {
          steps: Array.from({ length: 13 }, () => ({ tool: 'a', input: {} })),
        },
        tools,
        { sessionId: 'session-1' },
      ),
    );

    expect(tools.call).not.toHaveBeenCalled();
    expect(events.at(-1)?.type).toBe('failed');
  });

  it('fails when the token budget is exhausted', async () => {
    async function* narration() {
      yield { type: 'text.delta' as const, delta: 'Summary text' };
      yield {
        type: 'done' as const,
        text: 'Summary text',
        usage: { inputTokens: 80, outputTokens: 80 },
      };
    }

    const provider = { ...createProvider(), stream: vi.fn().mockReturnValue(narration()) };
    const executor = new AgentExecutor({
      provider,
      maxTokens: 50,
      narrate: true,
      retries: 0,
    });

    const events = await collect(
      executor.run(
        { steps: [{ tool: 'a', input: {} }] },
        { call: vi.fn().mockResolvedValue({ ok: true }) },
        { sessionId: 'session-1' },
      ),
    );

    expect(events.some((event) => event.type === 'message.delta')).toBe(true);
    expect(events.at(-1)?.type).toBe('failed');
  });

  it('streams a narration message when asked', async () => {
    async function* narration() {
      yield { type: 'text.delta' as const, delta: 'All ' };
      yield { type: 'text.delta' as const, delta: 'good.' };
      yield {
        type: 'done' as const,
        text: 'All good.',
        usage: { inputTokens: 5, outputTokens: 5 },
      };
    }

    const provider = { ...createProvider(), stream: vi.fn().mockReturnValue(narration()) };
    const executor = new AgentExecutor({ provider, narrate: true, retries: 0 });

    const events = await collect(
      executor.run(
        { steps: [{ tool: 'a', input: {} }] },
        { call: vi.fn().mockResolvedValue({ ok: true }) },
        { sessionId: 'session-1' },
      ),
    );

    expect(events.map((event) => event.type)).toEqual([
      'plan.created',
      'tool.called',
      'tool.result',
      'message.delta',
      'message.delta',
      'completed',
    ]);
  });

  it('fails a malformed plan instead of silently completing', async () => {
    const executor = new AgentExecutor({ provider: createProvider() });

    const events = await collect(
      executor.run({ steps: [] }, { call: vi.fn() }, { sessionId: 'session-1' }),
    );

    expect(events.at(-1)?.type).toBe('failed');
  });
});
