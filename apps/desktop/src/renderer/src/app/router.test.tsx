import { describe, expect, it } from 'vitest';

import { DASHBOARD_NAV_ITEM, NAV_SECTIONS } from '../components/app-sidebar';
import { NotFoundPage } from '../routes/not-found';
import { readHashPath, resolveRoute } from './router';

const NAV_ITEMS = [DASHBOARD_NAV_ITEM, ...NAV_SECTIONS.flatMap((section) => section.items)];

describe('navigation/route parity', () => {
  it('resolves every sidebar target to a real route', () => {
    for (const item of NAV_ITEMS) {
      expect(resolveRoute(item.to), `${item.title} (${item.to})`).not.toBe(NotFoundPage);
    }
  });

  it('normalizes hash paths to canonical routes', () => {
    expect(readHashPath('')).toBe('/dashboard');
    expect(readHashPath('#')).toBe('/dashboard');
    expect(readHashPath('#/')).toBe('/dashboard');
    expect(readHashPath('#/dashboard/')).toBe('/dashboard');
    expect(readHashPath('dashboard')).toBe('/dashboard');
    expect(readHashPath('#/foo')).toBe('/foo');
    expect(readHashPath('#/market/trend?range=30d')).toBe('/market/trend');
  });

  it('falls back to NotFound for unmatched paths', () => {
    expect(resolveRoute(readHashPath('#/does-not-exist'))).toBe(NotFoundPage);
  });
});
