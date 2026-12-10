import { describe, expect, it } from 'vitest';

import { researchFinalized } from './stop-conditions.ts';

function stopsOn(output: unknown, toolName = 'finalize_research'): boolean {
  return researchFinalized({
    steps: [{ toolResults: [{ toolName, output }] }],
  } as never) as boolean;
}

describe('research eval: stop condition', () => {
  it('does not stop on a refused publish', () => {
    expect(stopsOn({ status: 'refused' })).toBe(false);
  });

  it('stops on a published publish', () => {
    expect(stopsOn({ status: 'published', reportId: 'rep1' })).toBe(true);
  });

  it('stops on an inconclusive publish', () => {
    expect(stopsOn({ status: 'inconclusive', nextDataToCollect: ['second observation'] })).toBe(
      true,
    );
  });

  it('stops on wrapped structuredContent and content shapes', () => {
    expect(stopsOn({ content: [], structuredContent: { status: 'published' } })).toBe(true);
    expect(stopsOn({ content: [{ type: 'text', text: '{"status":"inconclusive"}' }] })).toBe(true);
  });

  it('does not stop without a finalize_research status', () => {
    expect(stopsOn({ items: [] })).toBe(false);
    expect(stopsOn({ status: 'published' }, 'search_marketplace_products')).toBe(false);
  });
});
