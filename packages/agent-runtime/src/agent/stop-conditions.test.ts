import { describe, expect, it } from 'vitest';

import { tokenBudgetStop } from './stop-conditions.ts';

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
