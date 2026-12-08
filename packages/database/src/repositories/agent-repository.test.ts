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

  it('round-trips external tool provenance and keeps it on update', () => {
    const repo = new AgentRepository(handle.db);

    repo.saveSession({
      id: 's1',
      goal: 'find niches',
      status: 'active',
      metadata: {},
      createdAt: '2026-12-07T00:00:00.000Z',
    });

    repo.saveToolCall({
      id: 'c1',
      sessionId: 's1',
      tool: 'mcp__sellersprite__get_listing',
      serverId: 'sellersprite',
      originalTool: 'get_listing',
      input: { asin: 'B000' },
      status: 'running',
      evidenceIds: [],
    });
    repo.saveToolCall({
      id: 'c1',
      sessionId: 's1',
      tool: 'mcp__sellersprite__get_listing',
      serverId: 'sellersprite',
      originalTool: 'get_listing',
      input: { asin: 'B000' },
      output: { ok: true },
      status: 'succeeded',
      evidenceIds: [],
    });

    expect(repo.listToolCalls('s1')[0]).toMatchObject({
      tool: 'mcp__sellersprite__get_listing',
      serverId: 'sellersprite',
      originalTool: 'get_listing',
      status: 'succeeded',
      output: { ok: true },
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

  it('renames a session goal and stamps updatedAt', () => {
    const repo = new AgentRepository(handle.db);
    repo.saveSession({
      id: 's1',
      goal: 'find niches',
      status: 'completed',
      metadata: {},
      createdAt: '2026-12-07T00:00:00.000Z',
    });

    const updated = repo.updateSessionGoal('s1', 'Renamed goal');

    expect(updated).toMatchObject({ id: 's1', goal: 'Renamed goal' });
    expect(updated?.updatedAt).toBeDefined();
    expect(repo.getSession('s1')).toMatchObject({ goal: 'Renamed goal' });
  });

  it('returns undefined when renaming an absent session', () => {
    const repo = new AgentRepository(handle.db);

    expect(repo.updateSessionGoal('missing', 'Renamed goal')).toBeUndefined();
  });

  it('deletes a session with its messages, tool calls and skill executions', () => {
    const repo = new AgentRepository(handle.db);
    repo.saveSession({
      id: 's1',
      goal: 'find niches',
      status: 'completed',
      metadata: {},
      createdAt: '2026-12-07T00:00:00.000Z',
    });
    repo.saveMessage({
      id: 'm1',
      sessionId: 's1',
      role: 'user',
      content: 'hi',
      createdAt: '2026-12-07T00:00:01.000Z',
    });
    repo.saveToolCall({
      id: 'c1',
      sessionId: 's1',
      tool: 'search_marketplace_products',
      input: {},
      status: 'succeeded',
      evidenceIds: [],
    });
    handle.sqlite
      .prepare(
        `INSERT INTO skill_executions (id, session_id, skill_id, status, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run('e1', 's1', 'research', 'completed', '2026-12-07T00:00:01.000Z');

    expect(repo.deleteSession('s1')).toBe(true);

    expect(repo.getSession('s1')).toBeUndefined();
    expect(repo.listSessions()).toEqual([]);
    expect(repo.listMessages('s1')).toEqual([]);
    expect(repo.listToolCalls('s1')).toEqual([]);
    expect(
      handle.sqlite
        .prepare('SELECT COUNT(*) AS count FROM skill_executions WHERE session_id = ?')
        .get('s1'),
    ).toEqual({ count: 0 });
  });

  it('keeps deleteSession idempotent for an absent session', () => {
    const repo = new AgentRepository(handle.db);

    expect(repo.deleteSession('missing')).toBe(false);
    expect(repo.deleteSession('missing')).toBe(false);
  });
});
