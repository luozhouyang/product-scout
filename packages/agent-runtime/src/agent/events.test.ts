import { describe, expect, it } from 'vitest';

import { mapStreamToAgentEvents } from './events.ts';

async function collect(stream: AsyncIterable<unknown>) {
  const events = [];
  for await (const event of mapStreamToAgentEvents(stream as never, {
    sessionId: 's1',
    messageId: 'm1',
  })) {
    events.push(event);
  }
  return events;
}

async function* stream() {
  yield { type: 'text-delta', id: 't1', text: 'hello' };
  yield { type: 'tool-call', toolCallId: 'c1', toolName: 'search', input: { q: 'x' } };
  yield { type: 'tool-result', toolCallId: 'c1', toolName: 'search', output: { items: [] } };
  yield { type: 'finish' };
}

describe('mapStreamToAgentEvents', () => {
  it('maps text, tool and terminal events', async () => {
    const events = await collect(stream());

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

    const events = await collect(failing());

    expect(events.map((event) => event.type)).toEqual(['failed']);
    expect(events[0]).toMatchObject({ error: 'boom' });
  });

  it('maps an abort part to a single cancelled event', async () => {
    async function* aborted() {
      yield { type: 'text-delta', id: 't1', text: 'partial' };
      yield { type: 'abort' };
    }

    const events = await collect(aborted());

    expect(events.map((event) => event.type)).toEqual(['message.delta', 'cancelled']);
  });

  it('does not emit completed after an abort followed by finish', async () => {
    async function* abortedThenFinish() {
      yield { type: 'abort' };
      yield { type: 'finish' };
    }

    const events = await collect(abortedThenFinish());

    expect(events.map((event) => event.type)).toEqual(['cancelled']);
  });

  it('emits exactly one failed event after a tool error finish', async () => {
    async function* toolFailure() {
      yield { type: 'tool-error', toolCallId: 'c1', toolName: 'search', error: 'nope' };
      yield { type: 'finish' };
    }

    const events = await collect(toolFailure());

    expect(events.map((event) => event.type)).toEqual(['tool.result', 'failed']);
  });

  it('uses the Error message for a tool error instead of stringifying it', async () => {
    async function* toolFailure() {
      yield { type: 'tool-error', toolCallId: 'c1', toolName: 'search', error: new Error('boom') };
      yield { type: 'finish' };
    }

    const events = await collect(toolFailure());

    expect(events[0]).toMatchObject({ type: 'tool.result', error: 'boom' });
    expect(events[1]).toMatchObject({ type: 'failed', error: 'boom' });
  });

  it('fails when the stream ends without finish', async () => {
    async function* silent() {
      yield { type: 'text-delta', id: 't1', text: 'hi' };
    }

    const events = await collect(silent());

    expect(events.map((event) => event.type)).toEqual(['message.delta', 'failed']);
    expect(events[1]).toMatchObject({ error: 'model stream ended without finish' });
  });

  it('emits one failed event when the stream throws', async () => {
    async function* throwing() {
      yield { type: 'text-delta', id: 't1', text: 'hi' };
      throw new Error('connection reset');
    }

    const events = await collect(throwing());

    expect(events.map((event) => event.type)).toEqual(['message.delta', 'failed']);
    expect(events[1]).toMatchObject({ error: 'connection reset' });
  });

  it('dedupes repeated preliminary tool results by tool call id', async () => {
    async function* preliminary() {
      yield {
        type: 'tool-result',
        toolCallId: 'c1',
        toolName: 'search',
        output: { n: 1 },
        preliminary: true,
      };
      yield {
        type: 'tool-result',
        toolCallId: 'c1',
        toolName: 'search',
        output: { n: 2 },
        preliminary: true,
      };
      yield { type: 'tool-result', toolCallId: 'c1', toolName: 'search', output: { n: 3 } };
      yield { type: 'finish' };
    }

    const events = await collect(preliminary());

    expect(events.map((event) => event.type)).toEqual(['tool.result', 'tool.result', 'completed']);
    expect(events[0]).toMatchObject({ output: { n: 1 } });
    expect(events[1]).toMatchObject({ output: { n: 3 } });
  });
});
