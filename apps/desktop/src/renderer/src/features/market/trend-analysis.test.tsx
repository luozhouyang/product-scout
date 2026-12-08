import type { TrendObservation } from '@product-intelligence/contracts';
import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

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

describe('TrendAnalysis', () => {
  it('renders a line chart only when observations exist', () => {
    render(<TrendAnalysis observations={OBSERVATIONS} />);

    expect(screen.getByRole('img', { name: 'Keyword trend line chart' })).toBeInTheDocument();
    expect(screen.getByText('2 observations')).toBeInTheDocument();
    expect(screen.getByText(/1 keyword\./)).toBeInTheDocument();
  });

  it('shows an empty state and draws no line for an empty payload', () => {
    render(<TrendAnalysis observations={[]} />);

    expect(screen.getByText('No trend observations yet')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Keyword trend line chart' })).not.toBeInTheDocument();
  });

  it('does not fabricate points for an undefined payload', () => {
    render(<TrendAnalysis />);

    expect(screen.getByText('No trend observations yet')).toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('renders loading and error states honestly', () => {
    const { rerender } = render(<TrendAnalysis isLoading />);
    expect(screen.getByText('Loading trend observations…')).toBeInTheDocument();

    rerender(
      <TrendAnalysis
        error={{ code: 'NOT_IMPLEMENTED', message: 'Trend analysis is not available yet.' }}
      />,
    );
    expect(screen.getByText('Trend analysis is not available yet')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Keyword trend line chart' })).not.toBeInTheDocument();
  });
});
