import { describe, expect, it } from 'vitest';

import { buildContentSecurityPolicy, productionContentSecurityPolicy } from './csp-policy';

describe('buildContentSecurityPolicy', () => {
  it('produces a strict policy without eval for production file pages', () => {
    expect(productionContentSecurityPolicy).toContain("default-src 'self'");
    expect(productionContentSecurityPolicy).toMatch(/script-src 'self'(;|$)/);
    expect(productionContentSecurityPolicy).not.toContain('unsafe-eval');
    expect(productionContentSecurityPolicy).not.toContain('http://');
    expect(productionContentSecurityPolicy).not.toContain('ws://');
  });

  it('relaxes only the development server origin when a dev URL is provided', () => {
    const policy = buildContentSecurityPolicy({ devServerUrl: 'http://localhost:5173' });

    expect(policy).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'");
    expect(policy).toContain("connect-src 'self' http://localhost:5173 ws://localhost:5173");
  });
});
