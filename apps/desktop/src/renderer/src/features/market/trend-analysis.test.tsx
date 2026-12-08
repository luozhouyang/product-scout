import type { TrendObservation } from '@product-intelligence/contracts';
import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../../i18n';
import { TrendAnalysis } from './trend-analysis';

const OBSERVATIONS: readonly TrendObservation[] = [
  {
    id: 'obs-2',
    keywordId: 'kw-tripod',
    periodStart: '2026-01-01T00:00:00.000Z',
    periodEnd: '2026-01-31T23:59:59.000Z',
    value: 41,
    sourceId: 'source-1',
  },
  {
    id: 'obs-3',
    keywordId: 'kw-tripod',
    periodStart: '2026-02-01T00:00:00.000Z',
    periodEnd: '2026-02-28T23:59:59.000Z',
    value: 55,
    sourceId: 'source-1',
  },
];

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

function renderEn(ui: ReactElement) {
  return render(<I18nProvider initialLocale="en">{ui}</I18nProvider>);
}

describe('TrendAnalysis', () => {
  it('renders a line chart only when observations exist', () => {
    renderEn(<TrendAnalysis observations={OBSERVATIONS} />);

    expect(screen.getByRole('img', { name: 'Keyword trend line chart' })).toBeInTheDocument();
    expect(screen.getByText('2 observations')).toBeInTheDocument();
    expect(screen.getByText(/1 keyword\./)).toBeInTheDocument();
  });

  it('localizes the trend chart and counts in Chinese', () => {
    render(
      <I18nProvider initialLocale="zh-CN">
        <TrendAnalysis observations={OBSERVATIONS} />
      </I18nProvider>,
    );

    expect(screen.getByRole('img', { name: '关键词趋势折线图' })).toBeInTheDocument();
    expect(screen.getByText('2 条观察记录')).toBeInTheDocument();
    expect(screen.getByText('1 个关键词')).toBeInTheDocument();
  });

  it('shows an empty state and draws no line for an empty payload', () => {
    renderEn(<TrendAnalysis observations={[]} />);

    expect(screen.getByText('No trend observations yet')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Keyword trend line chart' })).not.toBeInTheDocument();
  });

  it('does not fabricate points for an undefined payload', () => {
    renderEn(<TrendAnalysis />);

    expect(screen.getByText('No trend observations yet')).toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('renders loading and error states honestly', () => {
    const { rerender } = renderEn(<TrendAnalysis isLoading />);
    expect(screen.getByText('Loading trend observations…')).toBeInTheDocument();

    rerender(
      <I18nProvider initialLocale="en">
        <TrendAnalysis
          error={{ code: 'NOT_IMPLEMENTED', message: 'Trend analysis is not available yet.' }}
        />
      </I18nProvider>,
    );
    expect(screen.getByText('Trend analysis is not available yet')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Keyword trend line chart' })).not.toBeInTheDocument();
  });
});
