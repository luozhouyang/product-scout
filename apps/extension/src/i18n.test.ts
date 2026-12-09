import { describe, expect, it } from 'vitest';

import { hasMessage, resolveLocale, translate } from './i18n';

describe('extension i18n', () => {
  it('resolves explicit and system preferences', () => {
    expect(resolveLocale('zh-CN')).toBe('zh-CN');
    expect(resolveLocale('en')).toBe('en');
    const system = resolveLocale('system');
    expect(system === 'zh-CN' || system === 'en').toBe(true);
  });

  it('translates and interpolates parameters', () => {
    expect(translate('zh-CN', 'popup.records', { count: 3 })).toBe('3 条记录');
    expect(translate('en', 'popup.records', { count: 3 })).toBe('3 records');
  });

  it('falls back to Chinese and reports known keys', () => {
    expect(translate('en', 'missing.key')).toBe('missing.key');
    expect(hasMessage('popup.title')).toBe(true);
    expect(hasMessage('missing.key')).toBe(false);
  });
});
