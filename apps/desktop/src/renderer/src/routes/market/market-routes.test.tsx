import type {
  CompetitionAnalysis,
  CustomerAnalysis,
  MarketOverview,
  TrendObservation,
} from '@product-intelligence/contracts';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../../i18n';
import { CompetitionAnalysisPage } from './competition';
import { CustomerAnalysisPage } from './customer';
import { MarketOverviewPage } from './overview';
import { TrendAnalysisPage } from './trend';

const { useIpcQueryMock } = vi.hoisted(() => ({ useIpcQueryMock: vi.fn() }));

vi.mock('../../hooks/use-ipc-query', () => ({
  useIpcQuery: (...args: unknown[]) => useIpcQueryMock(...args),
}));

const OVERVIEW: MarketOverview = {
  market: { id: 'market-us', countryCode: 'US', name: 'United States', currency: 'USD' },
  available: true,
  listingCount: 120,
  sellerCount: 14,
  keywordCount: 9,
  averagePrice: 24.5,
  confidence: 0.8,
  warnings: [],
};

const CUSTOMER: CustomerAnalysis = {
  segments: [{ name: 'Commuters', share: 0.5 }],
  painPoints: ['Bulky carry case'],
  motivations: ['Easy setup'],
  confidence: 0.6,
  warnings: [],
};

const COMPETITION: CompetitionAnalysis = {
  competitorCount: 18,
  sellerConcentration: 0.42,
  averagePrice: 30,
  priceRange: { minimum: 10, maximum: 60 },
  confidence: 0.75,
  warnings: [],
};

const TRENDS: readonly TrendObservation[] = [
  {
    id: 'obs-1',
    keywordId: 'kw-1',
    periodStart: '2026-01-01T00:00:00.000Z',
    periodEnd: '2026-01-31T23:59:59.000Z',
    value: 30,
    sourceId: 'source-1',
  },
];

function queryResult<T>(data: T) {
  return { data, isLoading: false, error: null, refetch: vi.fn() };
}

function renderEn(ui: ReactElement) {
  return render(<I18nProvider initialLocale="en">{ui}</I18nProvider>);
}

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

beforeEach(() => {
  useIpcQueryMock.mockReset();
  useIpcQueryMock.mockImplementation((channel: string) => {
    switch (channel) {
      case 'market.getOverview':
        return queryResult(OVERVIEW);
      case 'market.getCustomer':
        return queryResult(CUSTOMER);
      case 'market.getCompetition':
        return queryResult(COMPETITION);
      case 'market.getTrends':
        return queryResult(TRENDS);
      default:
        return queryResult(undefined);
    }
  });
});

describe('market routes', () => {
  it('loads the overview through market.getOverview with the selected marketId', async () => {
    const user = userEvent.setup();
    renderEn(<MarketOverviewPage />);

    expect(useIpcQueryMock).toHaveBeenCalledWith('market.getOverview', { marketId: 'US' });
    expect(screen.getByRole('heading', { name: 'Market Overview' })).toBeInTheDocument();
    expect(screen.getByText('120')).toBeInTheDocument();
    expect(screen.getByText('Estimated sales unavailable')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /United Kingdom/ }));
    await waitFor(() =>
      expect(useIpcQueryMock).toHaveBeenLastCalledWith('market.getOverview', {
        marketId: 'UK',
      }),
    );
  });

  it('defaults the overview to Chinese', () => {
    render(
      <I18nProvider initialLocale="zh-CN">
        <MarketOverviewPage />
      </I18nProvider>,
    );

    expect(screen.getByRole('heading', { name: '市场概览' })).toBeInTheDocument();
    expect(screen.getByText('预估销量不可用')).toBeInTheDocument();
  });

  it('loads customer analysis through market.getCustomer', () => {
    renderEn(<CustomerAnalysisPage />);

    expect(useIpcQueryMock).toHaveBeenCalledWith('market.getCustomer', { marketId: 'US' });
    expect(screen.getByText('Commuters')).toBeInTheDocument();
    expect(screen.getByText('50% share')).toBeInTheDocument();
  });

  it('loads competition analysis with the market currency', () => {
    renderEn(<CompetitionAnalysisPage />);

    expect(useIpcQueryMock).toHaveBeenCalledWith('market.getCompetition', { marketId: 'US' });
    expect(screen.getByText('$30.00')).toBeInTheDocument();
    expect(screen.getByText(/not a sales-market share/)).toBeInTheDocument();
  });

  it('loads trends through market.getTrends with an explicit observation limit', () => {
    renderEn(<TrendAnalysisPage />);

    expect(useIpcQueryMock).toHaveBeenCalledWith('market.getTrends', {
      marketId: 'US',
      limit: 200,
    });
    expect(screen.getByRole('img', { name: 'Keyword trend line chart' })).toBeInTheDocument();
  });

  it('renders NOT_IMPLEMENTED as an honest unavailable state', () => {
    useIpcQueryMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: { code: 'NOT_IMPLEMENTED', message: 'Market handlers are not wired yet.' },
      refetch: vi.fn(),
    });

    renderEn(<MarketOverviewPage />);

    expect(screen.getByText('Market overview is not available yet')).toBeInTheDocument();
    expect(screen.getByText('Market handlers are not wired yet.')).toBeInTheDocument();
    expect(screen.queryByText('Estimated sales unavailable')).not.toBeInTheDocument();
  });

  it('renders an honest empty trend state when the handler returns []', () => {
    useIpcQueryMock.mockImplementation((channel: string) =>
      channel === 'market.getTrends' ? queryResult([]) : queryResult(undefined),
    );

    renderEn(<TrendAnalysisPage />);

    expect(screen.getByText('No trend observations yet')).toBeInTheDocument();
  });
});
