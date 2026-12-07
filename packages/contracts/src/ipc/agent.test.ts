import { describe, expect, it } from 'vitest';

import { AgentChatStartInputSchema, AgentStreamEventSchema, IpcMap } from './api.ts';

describe('agent chat contracts', () => {
  it('accepts UI messages and a trigger', () => {
    const parsed = AgentChatStartInputSchema.parse({
      sessionId: 's1',
      messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }],
      trigger: 'submit-message',
    });
    expect(parsed.messages).toHaveLength(1);
  });

  it('rejects an unknown trigger', () => {
    expect(() =>
      AgentChatStartInputSchema.parse({
        sessionId: 's1',
        messages: [],
        trigger: 'nope',
      }),
    ).toThrow();
  });

  it('validates a stream envelope', () => {
    expect(
      AgentStreamEventSchema.parse({
        runId: 'r1',
        seq: 0,
        chunk: { type: 'text-delta', id: 't1', delta: 'hi' },
      }),
    ).toMatchObject({ runId: 'r1', seq: 0 });
  });

  it('no longer exposes the legacy agent.* channels', () => {
    expect('agent.start' in IpcMap).toBe(false);
    expect('agent.cancel' in IpcMap).toBe(false);
    expect('agent.events' in IpcMap).toBe(false);
  });
});
