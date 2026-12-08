import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { I18nProvider } from '../../i18n';
import { DataSourcesSettingsPage } from './data-sources';

describe('DataSourcesSettingsPage', () => {
  it('renders the Chinese placeholder', () => {
    render(
      <I18nProvider initialLocale="zh-CN">
        <DataSourcesSettingsPage />
      </I18nProvider>,
    );

    expect(screen.getByRole('heading', { name: '数据源' })).toBeInTheDocument();
    expect(screen.getByText('尚未连接')).toBeInTheDocument();
  });

  it('renders the English placeholder', () => {
    render(
      <I18nProvider initialLocale="en">
        <DataSourcesSettingsPage />
      </I18nProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Data Sources' })).toBeInTheDocument();
    expect(screen.getByText('Not connected yet')).toBeInTheDocument();
  });
});
