import { describe, expect, it } from 'vitest';

import { mapStreamToAgentEvents } from './events.ts';

async function* stream() {
  yield { type: 'text-delta', id: 't1', text: 'hello' };
  yield { type: 'tool-call', toolCallId: 'c1', toolName: 'search', input: { q: 'x' } };
  yield { type: 'tool-result', toolCallId: 'c1', toolName: 'search', output: { items: [] } };
  yield { type: 'finish' };
}

describe('mapStreamToAgentEvents', () => {
  it('maps text, tool and terminal events', async () => {
    const events = [];
    for await (const event of mapStreamToAgentEvents(stream() as never, {
      sessionId: 's1',
      messageId: 'm1',
    })) {
      events.push(event);
    }

    expect(events.map((event) => event.type)).toEqual([
      'message.delta',
      'tool.called',
      'tool.result',
      'completed',
    ]);
    expect(events[1]).toMatchObject({ tool: 'search', toolCallId: 'c1' });
  });

  it('emits exactly one failed event when the stream errors', async () => {
    async function* failing() {
      yield { type: 'error', error: new Error('boom') };
      yield { type: 'finish' };
    }

    const events = [];
    for await (const event of mapStreamToAgentEvents(failing() as never, {
      sessionId: 's1',
      messageId: 'm1',
    })) {
      events.push(event);
    }

    expect(events.map((event) => event.type)).toEqual(['failed']);
    expect(events[0]).toMatchObject({ error: 'boom' });
  });

  it('emits exactly one failed event after a tool error finish', async () => {
    async function* toolFailure() {
      yield { type: 'tool-error', toolCallId: 'c1', toolName: 'search', error: 'nope' };
      yield { type: 'finish' };
    }

    const events = [];
    for await (const event of mapStreamToAgentEvents(toolFailure() as never, {
      sessionId: 's1',
      messageId: 'm1',
    })) {
      events.push(event);
    }

    expect(events.map((event) => event.type)).toEqual(['tool.result', 'failed']);
  });

  it('emits one completed event when a stream ends without finish', async () => {
    async function* silent() {
      yield { type: 'text-delta', id: 't1', text: 'hi' };
    }

    const events = [];
    for await (const event of mapStreamToAgentEvents(silent() as never, {
      sessionId: 's1',
      messageId: 'm1',
    })) {
      events.push(event);
    }

    expect(events.map((event) => event.type)).toEqual(['message.delta', 'completed']);
  });
});
