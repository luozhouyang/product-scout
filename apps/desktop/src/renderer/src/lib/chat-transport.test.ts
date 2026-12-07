import type {
  AgentChatReconnectOutput,
  AgentChatStartInput,
  AgentStreamEvent,
} from '@product-intelligence/contracts';
import type { UIMessageChunk } from 'ai';
import { describe, expect, it } from 'vitest';

import type { AgentUIMessage } from '../features/agent/types';
import {
  IpcChatTransport,
  type AgentChatInvoke,
  type AgentStreamSubscribe,
} from './chat-transport';

type AgentChatChannel = 'agent.chat.start' | 'agent.chat.cancel' | 'agent.chat.reconnect';

const USER_MESSAGE: AgentUIMessage = {
  id: 'u1',
  role: 'user',
  parts: [{ type: 'text', text: 'hi' }],
};

interface InvokeCall {
  channel: AgentChatChannel;
  input: unknown;
}

interface FakeInvokeOptions {
  runId?: string;
  reconnect?: AgentChatReconnectOutput;
  startError?: Error;
  calls?: InvokeCall[];
}

function createFakeInvoke(options: FakeInvokeOptions = {}): AgentChatInvoke {
  function invoke(
    channel: 'agent.chat.start',
    input: AgentChatStartInput,
  ): Promise<{ runId: string }>;
  function invoke(
    channel: 'agent.chat.cancel',
    input: { sessionId: string; runId: string },
  ): Promise<{ cancelled: boolean }>;
  function invoke(
    channel: 'agent.chat.reconnect',
    input: { sessionId: string },
  ): Promise<AgentChatReconnectOutput>;
  function invoke(channel: AgentChatChannel, input: unknown): Promise<unknown> {
    options.calls?.push({ channel, input });
    switch (channel) {
      case 'agent.chat.start':
        return options.startError === undefined
          ? Promise.resolve({ runId: options.runId ?? 'run-1' })
          : Promise.reject(options.startError);
      case 'agent.chat.cancel':
        return Promise.resolve({ cancelled: true });
      case 'agent.chat.reconnect':
        return Promise.resolve(options.reconnect ?? { chunks: [] });
    }
  }
  return invoke;
}

interface FakeSubscribe {
  subscribe: AgentStreamSubscribe;
  emit: (payload: AgentStreamEvent) => void;
  unsubscribeCount: () => number;
}

function createFakeSubscribe(): FakeSubscribe {
  const listeners = new Set<(payload: AgentStreamEvent) => void>();
  let unsubscribeCount = 0;

  return {
    subscribe: (_event, listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        unsubscribeCount += 1;
      };
    },
    emit: (payload) => {
      for (const listener of [...listeners]) {
        listener(payload);
      }
    },
    unsubscribeCount: () => unsubscribeCount,
  };
}

function createHarness(options: FakeInvokeOptions = {}) {
  const calls: InvokeCall[] = [];
  const subscribe = createFakeSubscribe();
  const transport = new IpcChatTransport({
    invoke: createFakeInvoke({ ...options, calls }),
    subscribe: subscribe.subscribe,
    sessionId: 's1',
  });
  return { transport, calls, subscribe };
}

function sendInput(abortSignal?: AbortSignal) {
  return {
    trigger: 'submit-message' as const,
    chatId: 's1',
    messageId: undefined,
    messages: [USER_MESSAGE],
    abortSignal,
  };
}

async function readChunkTypes(stream: ReadableStream<UIMessageChunk>): Promise<string[]> {
  const reader = stream.getReader();
  const types: string[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    types.push(value.type);
  }
  return types;
}

describe('IpcChatTransport', () => {
  it('streams agent.stream chunks in order', async () => {
    const { transport, subscribe } = createHarness();

    const stream = await transport.sendMessages(sendInput());

    subscribe.emit({ runId: 'run-1', seq: 0, chunk: { type: 'start', messageId: 'a1' } });
    subscribe.emit({ runId: 'run-1', seq: 1, chunk: { type: 'text-start', id: 't1' } });
    subscribe.emit({
      runId: 'run-1',
      seq: 2,
      chunk: { type: 'text-delta', id: 't1', delta: 'hello' },
    });
    subscribe.emit({ runId: 'run-1', seq: 3, chunk: { type: 'text-end', id: 't1' } });
    subscribe.emit({ runId: 'run-1', seq: 4, chunk: { type: 'finish' } });

    expect(await readChunkTypes(stream)).toEqual([
      'start',
      'text-start',
      'text-delta',
      'text-end',
      'finish',
    ]);
  });

  it('ignores chunks that belong to another run', async () => {
    const { transport, subscribe } = createHarness();

    const stream = await transport.sendMessages(sendInput());

    subscribe.emit({ runId: 'run-1', seq: 0, chunk: { type: 'start' } });
    subscribe.emit({ runId: 'run-2', seq: 1, chunk: { type: 'text-start', id: 'other' } });
    subscribe.emit({ runId: 'run-2', seq: 2, chunk: { type: 'finish' } });
    subscribe.emit({ runId: 'run-1', seq: 3, chunk: { type: 'text-start', id: 't1' } });
    subscribe.emit({
      runId: 'run-1',
      seq: 4,
      chunk: { type: 'text-delta', id: 't1', delta: 'hi' },
    });
    subscribe.emit({ runId: 'run-1', seq: 5, chunk: { type: 'finish' } });

    expect(await readChunkTypes(stream)).toEqual(['start', 'text-start', 'text-delta', 'finish']);
  });

  it('cancels the run and unsubscribes when the stream reader cancels', async () => {
    const { transport, calls, subscribe } = createHarness();

    const stream = await transport.sendMessages(sendInput());
    await stream.cancel();

    const start = calls.find((call) => call.channel === 'agent.chat.start');
    expect(start).toBeDefined();
    expect(calls).toContainEqual({
      channel: 'agent.chat.cancel',
      input: { sessionId: 's1', runId: (start?.input as { runId: string }).runId },
    });
    expect(subscribe.unsubscribeCount()).toBe(1);
  });

  it('cancels the run and unsubscribes when the abort signal fires', async () => {
    const { transport, calls, subscribe } = createHarness();
    const abortController = new AbortController();

    const stream = await transport.sendMessages(sendInput(abortController.signal));
    abortController.abort();

    const start = calls.find((call) => call.channel === 'agent.chat.start');
    expect(calls).toContainEqual({
      channel: 'agent.chat.cancel',
      input: { sessionId: 's1', runId: (start?.input as { runId: string }).runId },
    });
    expect(subscribe.unsubscribeCount()).toBe(1);
    expect(await readChunkTypes(stream)).toEqual([]);
  });

  it('unsubscribes and rethrows when agent.chat.start rejects', async () => {
    const { transport, subscribe } = createHarness({ startError: new Error('start failed') });

    await expect(transport.sendMessages(sendInput())).rejects.toThrow('start failed');
    expect(subscribe.unsubscribeCount()).toBe(1);
  });

  it('returns null from reconnectToStream when no run is active', async () => {
    const { transport, calls } = createHarness();

    expect(await transport.reconnectToStream({ chatId: 's1' })).toBeNull();
    expect(calls).toContainEqual({
      channel: 'agent.chat.reconnect',
      input: { sessionId: 's1' },
    });
  });

  it('replays every reconnected chunk', async () => {
    const { transport } = createHarness({
      reconnect: {
        runId: 'run-1',
        chunks: [
          { type: 'start' },
          { type: 'text-start', id: 't1' },
          { type: 'text-delta', id: 't1', delta: 'hello' },
          { type: 'finish' },
        ],
      },
    });

    const stream = await transport.reconnectToStream({ chatId: 's1' });

    expect(stream).not.toBeNull();
    expect(await readChunkTypes(stream as ReadableStream<UIMessageChunk>)).toEqual([
      'start',
      'text-start',
      'text-delta',
      'finish',
    ]);
  });
});
