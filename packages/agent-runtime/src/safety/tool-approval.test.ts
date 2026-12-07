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

  it('keeps non-mutating entries so they fall through to tool-level approval', () => {
    const policy = createToolApprovalPolicy(
      new Map([['search_marketplace_products', { mutates: false }]]),
    );

    // An own property set to `undefined` is not the same as a missing entry:
    // the AI SDK falls through to the tool's own `needsApproval` for it.
    expect(Object.hasOwn(policy, 'search_marketplace_products')).toBe(true);
    expect(policy.search_marketplace_products).toBeUndefined();

    // The narrowed return type cannot express auto-approve or auto-deny.
    const narrowed: Record<string, 'user-approval' | undefined> = policy;
    expect(narrowed).toBe(policy);
  });
});
