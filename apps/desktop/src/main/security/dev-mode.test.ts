import { describe, expect, it } from 'vitest';

import { resolveDevServerUrl } from './dev-mode';

describe('resolveDevServerUrl', () => {
  it('ignores the renderer URL in a packaged build', () => {
    expect(resolveDevServerUrl(true, 'http://localhost:5173')).toBeUndefined();
  });

  it('allows the renderer URL in an unpackaged build', () => {
    expect(resolveDevServerUrl(false, 'http://localhost:5173')).toBe('http://localhost:5173');
  });

  it('treats missing or blank renderer URLs as production', () => {
    expect(resolveDevServerUrl(false, undefined)).toBeUndefined();
    expect(resolveDevServerUrl(false, '   ')).toBeUndefined();
  });
});
