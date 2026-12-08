import type { CustomerAnalysis as CustomerAnalysisData } from '@product-intelligence/contracts';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CustomerAnalysis } from './customer-analysis';

const ANALYSIS: CustomerAnalysisData = {
  segments: [
    { name: 'Home studio', description: 'Creators buying compact gear.', share: 0.4 },
    { name: 'Casual listeners', share: undefined },
  ],
  painPoints: ['Cables fray quickly', 'Setup instructions are unclear'],
  motivations: ['Portable form factor', 'Clear sound at low volume'],
  confidence: 0.63,
  warnings: ['Based on 48 reviews.'],
};

describe('CustomerAnalysis', () => {
  it('renders segments, pain points, motivations and confidence', () => {
    render(<CustomerAnalysis analysis={ANALYSIS} />);

    expect(screen.getByText('Home studio')).toBeInTheDocument();
    expect(screen.getByText('Creators buying compact gear.')).toBeInTheDocument();
    expect(screen.getByText('40% share')).toBeInTheDocument();
    expect(screen.getByText('Cables fray quickly')).toBeInTheDocument();
    expect(screen.getByText('Portable form factor')).toBeInTheDocument();
    expect(screen.getByText('63%')).toBeInTheDocument();
    expect(screen.getByText('Based on 48 reviews.')).toBeInTheDocument();
  });

  it('marks a missing segment share as unavailable rather than zero', () => {
    render(<CustomerAnalysis analysis={ANALYSIS} />);

    expect(screen.getByText('Share unavailable')).toBeInTheDocument();
    expect(screen.queryByText('0% of reviews')).not.toBeInTheDocument();
  });

  it('shows an honest empty state when no review-backed data exists', () => {
    render(
      <CustomerAnalysis
        analysis={{ segments: [], painPoints: [], motivations: [], confidence: 0.2, warnings: [] }}
      />,
    );

    expect(screen.getByText('No review-backed customer data')).toBeInTheDocument();
    expect(screen.queryByText('Customer segments')).not.toBeInTheDocument();
    expect(screen.queryByText('No pain points reported.')).not.toBeInTheDocument();
  });

  it('keeps warnings visible in the empty state', () => {
    render(
      <CustomerAnalysis
        analysis={{
          segments: [],
          painPoints: [],
          motivations: [],
          confidence: 0,
          warnings: ['No reviews have been collected for this market.'],
        }}
      />,
    );

    expect(screen.getByText('No review-backed customer data')).toBeInTheDocument();
    expect(screen.getByText('No reviews have been collected for this market.')).toBeInTheDocument();
  });

  it('renders loading, empty and error states honestly', () => {
    const { rerender } = render(<CustomerAnalysis isLoading />);
    expect(screen.getByText('Loading customer analysis…')).toBeInTheDocument();

    rerender(<CustomerAnalysis />);
    expect(screen.getByText('No customer analysis yet')).toBeInTheDocument();

    rerender(
      <CustomerAnalysis
        error={{ code: 'NOT_IMPLEMENTED', message: 'Customer analysis is not available yet.' }}
      />,
    );
    expect(screen.getByText('Customer analysis is not available yet')).toBeInTheDocument();
  });
});
