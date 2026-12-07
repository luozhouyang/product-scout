import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createDatabase } from '../client.ts';
import { AgentRepository } from './agent-repository.ts';

let handle: ReturnType<typeof createDatabase>;

beforeEach(() => {
  handle = createDatabase({ path: ':memory:', runMigrations: true });
});

afterEach(() => {
  handle.close();
});

describe('AgentRepository', () => {
  it('persists UI message parts and tool calls', () => {
    const repo = new AgentRepository(handle.db);

    repo.saveSession({
      id: 's1',
      goal: 'find niches',
      status: 'active',
      metadata: {},
      createdAt: '2026-12-07T00:00:00.000Z',
    });

    repo.saveMessage({
      id: 'm1',
      sessionId: 's1',
      role: 'assistant',
      content: 'hello',
      parts: [{ type: 'text', text: 'hello' }],
      createdAt: '2026-12-07T00:00:01.000Z',
    });

    repo.saveToolCall({
      id: 'c1',
      sessionId: 's1',
      tool: 'search_marketplace_products',
      input: { query: 'wall art' },
      status: 'succeeded',
      evidenceIds: ['e1'],
    });

    const messages = repo.listMessages('s1');
    expect(messages[0]?.parts).toEqual([{ type: 'text', text: 'hello' }]);
    expect(repo.listSessions()).toHaveLength(1);
    expect(repo.listToolCalls('s1')[0]).toMatchObject({
      tool: 'search_marketplace_products',
      evidenceIds: ['e1'],
    });
  });

  it('keeps messages without parts readable and updates on conflict', () => {
    const repo = new AgentRepository(handle.db);

    repo.saveSession({
      id: 's1',
      goal: 'find niches',
      status: 'active',
      metadata: { source: 'test' },
      createdAt: '2026-12-07T00:00:00.000Z',
    });
    repo.saveMessage({
      id: 'm1',
      sessionId: 's1',
      role: 'user',
      content: 'first',
      createdAt: '2026-12-07T00:00:01.000Z',
    });
    repo.saveMessage({
      id: 'm1',
      sessionId: 's1',
      role: 'user',
      content: 'updated',
      parts: [{ type: 'text', text: 'updated' }],
      createdAt: '2026-12-07T00:00:01.000Z',
    });

    const [message] = repo.listMessages('s1');
    expect(message).toMatchObject({
      id: 'm1',
      content: 'updated',
      parts: [{ type: 'text', text: 'updated' }],
    });
    expect(repo.listSessions()[0]).toMatchObject({
      id: 's1',
      goal: 'find niches',
      metadata: { source: 'test' },
    });
  });

  it('preserves stored parts when an upsert omits them', () => {
    const repo = new AgentRepository(handle.db);

    repo.saveMessage({
      id: 'm1',
      sessionId: 's1',
      role: 'assistant',
      content: 'hello',
      parts: [{ type: 'text', text: 'hello' }],
      createdAt: '2026-12-07T00:00:01.000Z',
    });
    repo.saveMessage({
      id: 'm1',
      sessionId: 's1',
      role: 'assistant',
      content: 'hello again',
      createdAt: '2026-12-07T00:00:01.000Z',
    });

    const [message] = repo.listMessages('s1');
    expect(message).toMatchObject({
      content: 'hello again',
      parts: [{ type: 'text', text: 'hello' }],
    });
  });

  it('orders messages deterministically by createdAt then id', () => {
    const repo = new AgentRepository(handle.db);

    repo.saveMessage({
      id: 'm2',
      sessionId: 's1',
      role: 'assistant',
      content: 'second',
      createdAt: '2026-12-07T00:00:01.000Z',
    });
    repo.saveMessage({
      id: 'm1',
      sessionId: 's1',
      role: 'user',
      content: 'first',
      createdAt: '2026-12-07T00:00:01.000Z',
    });

    expect(repo.listMessages('s1').map((message) => message.id)).toEqual(['m1', 'm2']);
  });

  it('ignores parts JSON that is not an array', () => {
    handle.sqlite
      .prepare(
        `INSERT INTO agent_messages (id, session_id, role, content, created_at, parts_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run('m1', 's1', 'assistant', 'hello', '2026-12-07T00:00:01.000Z', '{"not":"an array"}');

    const [message] = new AgentRepository(handle.db).listMessages('s1');
    expect(message).not.toHaveProperty('parts');
  });
});
