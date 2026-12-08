import type { SupplierQuote } from '@product-intelligence/contracts';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  QUOTE_STALE_AFTER_DAYS,
  SupplierQuoteTable,
  formatQuotePrice,
  formatQuoteVerifiedAt,
  isQuoteStale,
} from './supplier-quote-table';

const NOW = new Date('2026-12-08T00:00:00.000Z');

const CURRENT_QUOTE: SupplierQuote = {
  id: 'quote-1',
  supplierId: 'supplier-1',
  productId: 'product-1',
  unitPrice: 4.25,
  currency: 'USD',
  minimumOrderQuantity: 100,
  leadTimeDays: 14,
  sourceUrl: 'https://example.com/quote-1',
  verifiedAt: '2026-12-01T00:00:00.000Z',
};

const STALE_QUOTE: SupplierQuote = {
  id: 'quote-2',
  supplierId: 'supplier-2',
  unitPrice: 3.5,
  currency: 'EUR',
  minimumOrderQuantity: 250,
  sourceUrl: 'https://example.com/quote-2',
  verifiedAt: '2025-01-01T00:00:00.000Z',
};

const UNVERIFIED_QUOTE: SupplierQuote = {
  id: 'quote-3',
  supplierId: 'supplier-3',
  unitPrice: 2,
  currency: 'USD',
  minimumOrderQuantity: 50,
};

describe('SupplierQuoteTable', () => {
  it('renders quote price, currency, MOQ, lead time, source and verification date', () => {
    render(<SupplierQuoteTable quotes={[CURRENT_QUOTE]} now={NOW} />);

    const table = screen.getByRole('table', { name: 'Supplier quotes' });
    expect(within(table).getByText('USD 4.25')).toBeInTheDocument();
    expect(within(table).getByText('100')).toBeInTheDocument();
    expect(within(table).getByText('14 days')).toBeInTheDocument();
    expect(within(table).getByText('2026-12-01')).toBeInTheDocument();
    expect(
      within(table).getByRole('link', { name: 'https://example.com/quote-1' }),
    ).toHaveAttribute('href', 'https://example.com/quote-1');
    expect(within(table).getByText('Current')).toBeInTheDocument();
    expect(within(table).queryByText('Stale')).not.toBeInTheDocument();
  });

  it('flags stale and unverified quotes', () => {
    render(<SupplierQuoteTable quotes={[STALE_QUOTE, UNVERIFIED_QUOTE]} now={NOW} />);

    const table = screen.getByRole('table', { name: 'Supplier quotes' });
    expect(within(table).getAllByText('Stale')).toHaveLength(2);
    expect(within(table).getAllByText('Not verified')).toHaveLength(1);
    expect(within(table).getByText('EUR 3.50')).toBeInTheDocument();
  });

  it('shows loading, empty and error states honestly', () => {
    const { rerender } = render(<SupplierQuoteTable quotes={[]} isLoading />);
    expect(screen.getByText('Loading quotes…')).toBeInTheDocument();

    rerender(<SupplierQuoteTable quotes={[]} />);
    expect(screen.getByText('No supplier quotes')).toBeInTheDocument();

    rerender(<SupplierQuoteTable quotes={[]} error="Quote service is offline." />);
    expect(screen.getByText('Quotes unavailable')).toBeInTheDocument();
    expect(screen.getByText('Quote service is offline.')).toBeInTheDocument();
  });

  it('exposes deterministic staleness and formatting helpers', () => {
    expect(QUOTE_STALE_AFTER_DAYS).toBe(30);
    expect(isQuoteStale(CURRENT_QUOTE, NOW)).toBe(false);
    expect(isQuoteStale(STALE_QUOTE, NOW)).toBe(true);
    expect(isQuoteStale(UNVERIFIED_QUOTE, NOW)).toBe(true);
    expect(formatQuotePrice(CURRENT_QUOTE)).toBe('USD 4.25');
    expect(formatQuoteVerifiedAt(undefined)).toBe('Not verified');
    expect(formatQuoteVerifiedAt('2026-12-01T00:00:00.000Z')).toBe('2026-12-01');
    expect(formatQuoteVerifiedAt('not-a-date')).toBe('not-a-date');
  });
});
