import { describe, expect, it } from 'vitest';

import { isAllowedNavigation } from './navigation';

describe('isAllowedNavigation', () => {
  it('allows the dev server origin', () => {
    expect(isAllowedNavigation('http://localhost:5173/dashboard', 'http://localhost:5173')).toBe(
      true,
    );
  });

  it('allows file URLs in production', () => {
    expect(isAllowedNavigation('file:///app/out/renderer/index.html', undefined)).toBe(true);
  });

  it('rejects remote origins', () => {
    expect(isAllowedNavigation('https://evil.example/dashboard', 'http://localhost:5173')).toBe(
      false,
    );
  });
});
