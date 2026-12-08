import type { MarketOverview as MarketOverviewData } from '@product-intelligence/contracts';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MarketOverview } from './market-overview';

const OVERVIEW: MarketOverviewData = {
  market: {
    id: 'market-us',
    countryCode: 'US',
    name: 'United States',
    currency: 'USD',
  },
  available: true,
  listingCount: 1234,
  sellerCount: 56,
  keywordCount: 78,
  averagePrice: 19.99,
  confidence: 0.72,
  warnings: [],
};

describe('MarketOverview', () => {
  it('renders the supplied market metrics', () => {
    render(<MarketOverview overview={OVERVIEW} />);

    expect(screen.getByRole('heading', { name: 'Listings' })).toBeInTheDocument();
    expect(screen.getByText('1,234')).toBeInTheDocument();
    expect(screen.getByText('56')).toBeInTheDocument();
    expect(screen.getByText('78')).toBeInTheDocument();
    expect(screen.getByText('$19.99')).toBeInTheDocument();
    expect(screen.getByText('72%')).toBeInTheDocument();
    expect(screen.getByText('United States (US)')).toBeInTheDocument();
  });

  it('never renders a zero for missing sales metrics', () => {
    render(<MarketOverview overview={OVERVIEW} />);

    expect(screen.getByText('Estimated sales unavailable')).toBeInTheDocument();
    expect(
      screen.getByText(/does not expose sales estimates; no zero is inferred/),
    ).toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('labels a missing average price as unavailable instead of zero', () => {
    const { averagePrice: _averagePrice, ...withoutPrice } = OVERVIEW;
    render(<MarketOverview overview={withoutPrice} />);

    expect(screen.getByText('Price unavailable')).toBeInTheDocument();
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('shows warnings and source caveats verbatim', () => {
    render(
      <MarketOverview overview={{ ...OVERVIEW, warnings: ['Only 12 listings were collected.'] }} />,
    );

    expect(screen.getByText('Only 12 listings were collected.')).toBeInTheDocument();
    expect(screen.getByText(/Counts reflect collected listings/)).toBeInTheDocument();
  });

  it('does not present unconfirmed counts as zero when data is unavailable', () => {
    render(
      <MarketOverview
        overview={{
          ...OVERVIEW,
          available: false,
          listingCount: 0,
          sellerCount: 0,
          keywordCount: 0,
          averagePrice: undefined,
          warnings: [],
        }}
      />,
    );

    expect(screen.getByText('Market data unavailable')).toBeInTheDocument();
    expect(screen.getAllByText('Unavailable')).toHaveLength(4);
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('renders loading, empty and error states honestly', () => {
    const { rerender } = render(<MarketOverview isLoading />);
    expect(screen.getByText('Loading market overview…')).toBeInTheDocument();

    rerender(<MarketOverview />);
    expect(screen.getByText('No market overview yet')).toBeInTheDocument();

    rerender(
      <MarketOverview
        error={{ code: 'NOT_IMPLEMENTED', message: 'Market overview is not available yet.' }}
      />,
    );
    expect(screen.getByText('Market overview is not available yet')).toBeInTheDocument();
    expect(screen.getByText('Market overview is not available yet.')).toBeInTheDocument();
  });
});
