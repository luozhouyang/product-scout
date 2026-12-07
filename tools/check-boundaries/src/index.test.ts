import { describe, expect, it } from 'vitest';

import { checkBoundaries } from './index';

describe('checkBoundaries', () => {
  it('rejects connectors -> database', () => {
    const result = checkBoundaries([
      {
        name: '@product-intelligence/connectors',
        dependencies: { '@product-intelligence/database': 'workspace:*' },
      },
    ]);

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toContain('connectors -> database');
  });

  it('accepts core -> intelligence', () => {
    const result = checkBoundaries([
      {
        name: '@product-intelligence/core',
        dependencies: { '@product-intelligence/intelligence': 'workspace:*' },
      },
    ]);

    expect(result.ok).toBe(true);
  });
});
