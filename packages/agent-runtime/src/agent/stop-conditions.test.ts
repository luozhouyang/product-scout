import { describe, expect, it } from 'vitest';

import { readPublishStatus, tokenBudgetStop } from './stop-conditions.ts';

describe('readPublishStatus', () => {
  it('reads the status from a raw publish result', () => {
    expect(readPublishStatus({ status: 'published', reportId: 'rep1' })).toBe('published');
    expect(readPublishStatus({ status: 'inconclusive' })).toBe('inconclusive');
  });

  it('reads the status from an MCP-style structuredContent envelope', () => {
    expect(readPublishStatus({ content: [], structuredContent: { status: 'published' } })).toBe(
      'published',
    );
  });

  it('reads the status from an MCP-style JSON text content part', () => {
    expect(
      readPublishStatus({
        content: [{ type: 'text', text: '{"status":"inconclusive","reportId":"rep2"}' }],
      }),
    ).toBe('inconclusive');
  });

  it('returns a non-terminal status as-is and ignores results without one', () => {
    expect(readPublishStatus({ status: 'refused' })).toBe('refused');
    expect(readPublishStatus({ content: [{ type: 'text', text: 'not json' }] })).toBeUndefined();
    expect(readPublishStatus({ items: [] })).toBeUndefined();
    expect(readPublishStatus(undefined)).toBeUndefined();
  });
});

describe('tokenBudgetStop', () => {
  it('never stops when no budget is configured', () => {
    const stop = tokenBudgetStop(undefined);
    expect(stop({ steps: [] } as never)).toBe(false);
  });

  it('stops once accumulated tokens reach the budget', () => {
    const stop = tokenBudgetStop(100);
    const steps = [{ usage: { totalTokens: 60 } }, { usage: { totalTokens: 50 } }];
    expect(stop({ steps } as never)).toBe(true);
  });
});
