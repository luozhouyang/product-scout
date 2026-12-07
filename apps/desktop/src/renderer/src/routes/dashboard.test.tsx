import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DashboardPage } from './dashboard';

const { useIpcQueryMock } = vi.hoisted(() => ({ useIpcQueryMock: vi.fn() }));

vi.mock('../hooks/use-ipc-query', () => ({
  useIpcQuery: (...args: unknown[]) => useIpcQueryMock(...args),
}));

function mockSummary(summary: unknown, options: { isLoading?: boolean; error?: unknown } = {}) {
  useIpcQueryMock.mockReturnValue({
    data: summary,
    isLoading: options.isLoading ?? false,
    error: options.error ?? null,
    refetch: vi.fn(),
  });
}

const emptySummary = {
  available: true,
  counts: {
    platforms: 0,
    listings: 0,
    sellers: 0,
    reviews: 0,
    opportunities: 0,
    researchTasks: 0,
  },
  recentTasks: [],
  newOpportunities: [],
  growingNiches: [],
  competitionChanges: [],
  profitableOpportunities: [],
  topOpportunities: [],
  collectionStatus: { connected: false, pendingTasks: 0 },
  warnings: [],
};

describe('DashboardPage', () => {
  beforeEach(() => {
    useIpcQueryMock.mockReset();
  });

  it('queries the dashboard summary through the IPC contract', () => {
    mockSummary(emptySummary);
    render(<DashboardPage />);
    expect(useIpcQueryMock).toHaveBeenCalledWith('dashboard.getSummary');
  });

  it('shows empty states instead of fake metrics', () => {
    mockSummary(emptySummary);
    render(<DashboardPage />);

    expect(screen.getByText('No recent research')).toBeInTheDocument();
    expect(screen.getByText('No opportunities yet')).toBeInTheDocument();
    expect(screen.getByText('No growing niches yet')).toBeInTheDocument();
    expect(screen.getByText('No competition changes yet')).toBeInTheDocument();
    expect(screen.getByText('No profitable opportunities yet')).toBeInTheDocument();
    expect(screen.getByText('Collector disconnected')).toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Recent research tasks' }),
    ).toBeInTheDocument();
  });

  it('never renders non-zero IPC counts as inferred metrics', () => {
    mockSummary({
      ...emptySummary,
      counts: { ...emptySummary.counts, listings: 987654, opportunities: 987655 },
    });
    render(<DashboardPage />);

    expect(screen.queryByText('987654')).not.toBeInTheDocument();
    expect(screen.queryByText('987655')).not.toBeInTheDocument();
  });

  it('labels ranked top opportunities honestly when discovery data is absent', () => {
    const { newOpportunities: _newOpportunities, ...withoutNewOpportunities } = emptySummary;
    mockSummary(withoutNewOpportunities);
    render(<DashboardPage />);

    expect(screen.getByText('Top opportunities')).toBeInTheDocument();
    expect(screen.queryByText('Newly discovered opportunities')).not.toBeInTheDocument();
  });

  it('shows a loading state without rendering counts', () => {
    mockSummary(undefined, { isLoading: true });
    render(<DashboardPage />);

    expect(screen.getByText('Loading dashboard…')).toBeInTheDocument();
    expect(screen.queryByText('No recent research')).not.toBeInTheDocument();
  });

  it('renders an honest unavailable state when aggregation is not implemented', () => {
    mockSummary(undefined, {
      error: { code: 'NOT_IMPLEMENTED', message: 'Dashboard aggregation is not available yet.' },
    });
    render(<DashboardPage />);

    expect(screen.getByText('Dashboard unavailable')).toBeInTheDocument();
    expect(
      screen.getByText('Dashboard aggregation is not available yet.', { exact: false }),
    ).toBeInTheDocument();
    expect(screen.getByText('No recent research')).toBeInTheDocument();
    expect(screen.getByText('Collector status unavailable')).toBeInTheDocument();
  });

  it('renders the generic error branch for non-NOT_IMPLEMENTED failures', () => {
    mockSummary(undefined, {
      error: { code: 'INTERNAL_ERROR', message: 'Capture pipeline exploded.' },
    });
    render(<DashboardPage />);

    expect(screen.getByText('Could not load dashboard')).toBeInTheDocument();
    expect(screen.getByText('Capture pipeline exploded.')).toBeInTheDocument();
  });

  it('keeps warnings visible but never invents data', () => {
    mockSummary({
      ...emptySummary,
      available: false,
      warnings: ['Dashboard aggregation is not available yet.'],
    });
    render(<DashboardPage />);

    expect(screen.getByText('Dashboard data is not available yet')).toBeInTheDocument();
    expect(screen.getByText('No recent research')).toBeInTheDocument();
  });
});
