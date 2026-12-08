import type { CompetitionAnalysis as CompetitionAnalysisData } from '@product-intelligence/contracts';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CompetitionAnalysis } from './competition-analysis';

const ANALYSIS: CompetitionAnalysisData = {
  competitorCount: 24,
  sellerConcentration: 0.35,
  averagePrice: 22.5,
  priceRange: { minimum: 12, maximum: 48 },
  confidence: 0.7,
  warnings: ['Competitor coverage is limited to collected storefronts.'],
};

describe('CompetitionAnalysis', () => {
  it('renders competitor count, price band and concentration', () => {
    render(<CompetitionAnalysis analysis={ANALYSIS} currency="USD" />);

    expect(screen.getByText('24')).toBeInTheDocument();
    expect(screen.getByText('$22.50')).toBeInTheDocument();
    expect(screen.getByText('$12.00 – $48.00')).toBeInTheDocument();
    expect(screen.getAllByText('35%')).toHaveLength(2);
    expect(
      screen.getByText('Competitor coverage is limited to collected storefronts.'),
    ).toBeInTheDocument();
  });

  it('distinguishes review/listing concentration from sales share', () => {
    render(<CompetitionAnalysis analysis={ANALYSIS} currency="USD" />);

    expect(
      screen.getByRole('heading', { name: 'Review/listing concentration' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/not a sales-market share/)).toBeInTheDocument();
    expect(screen.getByText('How to read concentration')).toBeInTheDocument();
    expect(screen.getByText(/does not prove they dominate sales/)).toBeInTheDocument();
    expect(screen.queryByText('Sales share')).not.toBeInTheDocument();
  });

  it('labels missing price data as unavailable rather than zero', () => {
    const { averagePrice: _averagePrice, priceRange: _priceRange, ...withoutPrices } = ANALYSIS;
    render(<CompetitionAnalysis analysis={withoutPrices} />);

    expect(screen.getByText('Average price unavailable')).toBeInTheDocument();
    expect(screen.getByText('Price range unavailable')).toBeInTheDocument();
    expect(screen.getByText('Price range unavailable.')).toBeInTheDocument();
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('renders loading, empty and error states honestly', () => {
    const { rerender } = render(<CompetitionAnalysis isLoading />);
    expect(screen.getByText('Loading competition analysis…')).toBeInTheDocument();

    rerender(<CompetitionAnalysis />);
    expect(screen.getByText('No competition analysis yet')).toBeInTheDocument();

    rerender(
      <CompetitionAnalysis
        error={{
          code: 'NOT_IMPLEMENTED',
          message: 'Competition analysis is not available yet.',
        }}
      />,
    );
    expect(screen.getByText('Competition analysis is not available yet')).toBeInTheDocument();
  });
});
