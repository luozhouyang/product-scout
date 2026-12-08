import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { I18nProvider } from '../../i18n';
import { SkillsSettingsPage } from './skills';

describe('SkillsSettingsPage', () => {
  it('renders the Chinese placeholder', () => {
    render(
      <I18nProvider initialLocale="zh-CN">
        <SkillsSettingsPage />
      </I18nProvider>,
    );

    expect(screen.getByRole('heading', { name: '技能' })).toBeInTheDocument();
    expect(screen.getByText('尚未连接')).toBeInTheDocument();
  });

  it('renders the English placeholder', () => {
    render(
      <I18nProvider initialLocale="en">
        <SkillsSettingsPage />
      </I18nProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Skills' })).toBeInTheDocument();
    expect(screen.getByText('Not connected yet')).toBeInTheDocument();
  });
});
