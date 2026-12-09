import { describe, expect, it } from 'vitest';

import { buildTranscriptItems, partKey, type AgentMessagePart } from './transcript-items';

function reasoning(id: string, text = 'thinking'): AgentMessagePart {
  return { type: 'reasoning', id, text } as AgentMessagePart;
}

function tool(toolCallId: string): AgentMessagePart {
  return {
    type: 'tool-lookup',
    toolCallId,
    state: 'output-available',
    input: { query: 'mug' },
    output: { ok: true },
  } as AgentMessagePart;
}

function text(value: string): AgentMessagePart {
  return { type: 'text', text: value };
}

describe('buildTranscriptItems', () => {
  it('groups adjacent reasoning and tool parts', () => {
    const items = buildTranscriptItems([reasoning('r1'), tool('c1'), tool('c2')], 'm1');

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ type: 'thinking', key: 'r1' });
    if (items[0]?.type === 'thinking') {
      expect(items[0].parts).toHaveLength(3);
    }
  });

  it('keeps one group across AI SDK step boundaries', () => {
    const items = buildTranscriptItems(
      [
        reasoning('r1'),
        tool('c1'),
        { type: 'step-start' } as AgentMessagePart,
        reasoning('r2'),
        tool('c2'),
      ],
      'm1',
    );

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ type: 'thinking', key: 'r1' });
    if (items[0]?.type === 'thinking') {
      expect(items[0].parts).toHaveLength(4);
    }
  });

  it('splits around text and keeps order', () => {
    const items = buildTranscriptItems(
      [reasoning('r1'), tool('c1'), text('answer'), reasoning('r2'), tool('c2')],
      'm1',
    );

    expect(items.map((item) => item.type)).toEqual(['thinking', 'part', 'thinking']);
    expect(items[1]).toMatchObject({ type: 'part', part: { type: 'text', text: 'answer' } });
  });

  it('flushes a trailing group', () => {
    const items = buildTranscriptItems([text('answer'), tool('c1')], 'm1');

    expect(items.map((item) => item.type)).toEqual(['part', 'thinking']);
  });

  it('skips unknown and step parts without flushing the group', () => {
    const file = { type: 'file', mediaType: 'text/plain', url: 'file://x' } as AgentMessagePart;
    const unknown = { type: 'mystery-part' } as unknown as AgentMessagePart;
    const items = buildTranscriptItems(
      [reasoning('r1'), file, tool('c1'), unknown, text('answer')],
      'm1',
    );

    // The file/unknown parts produce no item and do not split the thinking run.
    expect(items.map((item) => item.type)).toEqual(['thinking', 'part']);
    if (items[0]?.type === 'thinking') {
      expect(items[0].parts).toHaveLength(2);
    }
    expect(items[1]).toMatchObject({ type: 'part', part: { type: 'text', text: 'answer' } });
  });

  it('skips a malformed reasoning part without dropping neighbors', () => {
    const malformed = { type: 'reasoning', id: 'r-bad' } as unknown as AgentMessagePart;
    const items = buildTranscriptItems([tool('c1'), malformed, tool('c2')], 'm1');

    expect(items).toHaveLength(1);
    if (items[0]?.type === 'thinking') {
      expect(items[0].parts).toHaveLength(2);
    }
  });

  it('uses stable keys', () => {
    expect(partKey(reasoning('r1'), 'm1', 0)).toBe('r1');
    expect(partKey(tool('c1'), 'm1', 1)).toBe('c1');
    expect(partKey(text('x'), 'm1', 2)).toBe('m1:text:2');
  });
});
