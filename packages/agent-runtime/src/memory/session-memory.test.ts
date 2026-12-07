import { describe, expect, it } from 'vitest';

import {
  InMemoryAgentMemoryStore,
  SessionMemory,
  type AgentMemoryStore,
} from './session-memory.ts';

describe('SessionMemory', () => {
  it('persists a session, messages and tool calls for resumption', async () => {
    const memory = new SessionMemory();
    const session = await memory.createSession('find niches', { platform: 'etsy' });

    expect(session).toMatchObject({ goal: 'find niches', status: 'active' });
    const message = await memory.appendMessage(session.id, 'user', 'find niches');
    expect(message.role).toBe('user');

    const call = await memory.recordToolCall({
      sessionId: session.id,
      tool: 'search_marketplace_products',
      input: { query: 'botanical' },
    });
    expect(call).toMatchObject({
      tool: 'search_marketplace_products',
      status: 'running',
      evidenceIds: [],
    });

    const finished = await memory.finishToolCall(call.id, {
      status: 'succeeded',
      output: { items: [] },
    });
    expect(finished.status).toBe('succeeded');
    expect(finished.output).toEqual({ items: [] });

    await memory.markSessionStatus(session.id, 'completed');
    const snapshot = await memory.resume(session.id);

    expect(snapshot.session.status).toBe('completed');
    expect(snapshot.messages).toHaveLength(1);
    expect(snapshot.toolCalls).toHaveLength(1);
    expect(snapshot.toolCalls[0]?.status).toBe('succeeded');
  });

  it('persists through a shared store so a new memory instance can resume', async () => {
    const store = new InMemoryAgentMemoryStore();
    const first = new SessionMemory({ store });
    const session = await first.createSession('resume me', {});
    await first.appendMessage(session.id, 'assistant', 'partial result');

    const second = new SessionMemory({ store });
    const snapshot = await second.resume(session.id);

    expect(snapshot.session.goal).toBe('resume me');
    expect(snapshot.messages.map((message) => message.content)).toEqual(['partial result']);
  });

  it('returns a structured error for an unknown session', async () => {
    const memory = new SessionMemory();

    await expect(memory.resume('missing')).rejects.toMatchObject({ code: 'AGENT_ERROR' });
  });

  it('records a failed tool call with its error', async () => {
    const memory = new SessionMemory();
    const session = await memory.createSession('failure', {});
    const call = await memory.recordToolCall({
      id: 'call-1',
      sessionId: session.id,
      tool: 'broken',
      input: {},
    });

    const failed = await memory.finishToolCall(call.id, {
      status: 'failed',
      error: 'tool exploded',
    });

    expect(failed.error).toBe('tool exploded');
    expect(failed.completedAt).toEqual(expect.any(String));
  });

  it('lists every session it created', async () => {
    const memory = new SessionMemory();
    const first = await memory.createSession('one', {});
    const second = await memory.createSession('two', {});

    const sessions = await memory.listSessions();

    expect(sessions.map((session) => session.id)).toEqual([first.id, second.id]);
  });

  it('records writes through an injected store port', async () => {
    const writes: string[] = [];
    const inner = new InMemoryAgentMemoryStore();
    const store: AgentMemoryStore = {
      saveSession: (session) => {
        writes.push(`session:${session.id}`);
        return inner.saveSession(session);
      },
      getSession: (id) => inner.getSession(id),
      listSessions: () => inner.listSessions(),
      saveMessage: (message) => {
        writes.push(`message:${message.role}`);
        return inner.saveMessage(message);
      },
      listMessages: (sessionId) => inner.listMessages(sessionId),
      saveToolCall: (call) => {
        writes.push(`tool:${call.tool}:${call.status}`);
        return inner.saveToolCall(call);
      },
      getToolCall: (id) => inner.getToolCall(id),
      listToolCalls: (sessionId) => inner.listToolCalls(sessionId),
    };
    const memory = new SessionMemory({ store });
    const session = await memory.createSession('goal', {});
    await memory.appendMessage(session.id, 'user', 'goal');
    const call = await memory.recordToolCall({ sessionId: session.id, tool: 'a', input: {} });
    await memory.finishToolCall(call.id, { status: 'succeeded', output: {} });

    expect(writes).toEqual([
      `session:${session.id}`,
      'message:user',
      'tool:a:running',
      'tool:a:succeeded',
    ]);
  });

  it('settles every running tool call when a run ends', async () => {
    const memory = new SessionMemory();
    const session = await memory.createSession('cancel me', {});
    const running = await memory.recordToolCall({
      sessionId: session.id,
      tool: 'slow',
      input: {},
    });
    const done = await memory.recordToolCall({
      sessionId: session.id,
      tool: 'fast',
      input: {},
    });
    await memory.finishToolCall(done.id, { status: 'succeeded', output: {} });

    const settled = await memory.finishRunningToolCalls(session.id, 'cancelled', 'run cancelled');

    expect(settled.map((call) => call.id)).toEqual([running.id]);
    const calls = await memory.listToolCalls(session.id);
    expect(calls.find((call) => call.id === running.id)?.status).toBe('cancelled');
    expect(calls.find((call) => call.id === done.id)?.status).toBe('succeeded');
    expect(calls.every((call) => call.status !== 'running')).toBe(true);
  });
});
