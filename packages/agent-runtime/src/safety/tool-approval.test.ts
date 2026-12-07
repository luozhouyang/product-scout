import { describe, expect, it } from 'vitest';

import { createToolApprovalPolicy } from './tool-approval.ts';

describe('createToolApprovalPolicy', () => {
  it('requires user approval for mutating tools only', () => {
    const policy = createToolApprovalPolicy(
      new Map([
        ['search_marketplace_products', { mutates: false }],
        ['generate_research_report', { mutates: true }],
      ]),
    );

    expect(policy.search_marketplace_products).toBeUndefined();
    expect(policy.generate_research_report).toBe('user-approval');
  });
});
