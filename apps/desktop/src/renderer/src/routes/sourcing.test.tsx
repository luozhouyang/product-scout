import type { Supplier, SupplierQuote } from '@product-intelligence/contracts';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SourcingPage } from './sourcing';

const { useIpcQueryMock } = vi.hoisted(() => ({
  useIpcQueryMock: vi.fn(),
}));

vi.mock('../hooks/use-ipc-query', () => ({
  useIpcQuery: (...args: unknown[]) => useIpcQueryMock(...args),
}));

const SUPPLIER: Supplier = {
  id: 'supplier-1',
  name: 'Shenzhen Example Co.',
  platform: 'Alibaba',
  url: 'https://example.com/supplier-1',
  country: 'CN',
  minimumOrderQuantity: 100,
  leadTimeDays: 21,
  verificationStatus: 'verified',
  verifiedAt: '2026-12-01T00:00:00.000Z',
  metadata: {},
};

const QUOTE: SupplierQuote = {
  id: 'quote-1',
  supplierId: 'supplier-1',
  unitPrice: 4.25,
  currency: 'USD',
  minimumOrderQuantity: 100,
  leadTimeDays: 14,
  sourceUrl: 'https://example.com/quote-1',
  verifiedAt: new Date().toISOString(),
};

interface QueryState {
  data?: Supplier[] | SupplierQuote[] | undefined;
  isLoading?: boolean;
  error?: Error | null;
}

function mockQueries(options: {
  suppliers?: QueryState;
  quotes?: QueryState;
}): void {
  useIpcQueryMock.mockImplementation((channel: unknown) => {
    const state = channel === 'sourcing.listSuppliers' ? options.suppliers : options.quotes;
    return {
      data: state?.data,
      isLoading: state?.isLoading ?? false,
      error: state?.error ?? null,
      refetch: vi.fn(),
    };
  });
}

describe('SourcingPage', () => {
  beforeEach(() => {
    useIpcQueryMock.mockReset();
  });

  it('loads suppliers and quotes through their IPC channels', () => {
    mockQueries({
      suppliers: { data: [SUPPLIER] },
      quotes: { data: [QUOTE] },
    });

    render(<SourcingPage />);

    expect(useIpcQueryMock).toHaveBeenCalledWith('sourcing.listSuppliers', { limit: 100 });
    expect(useIpcQueryMock).toHaveBeenCalledWith('sourcing.getQuotes', {});
    expect(screen.getByText('Shenzhen Example Co.')).toBeInTheDocument();
    expect(screen.getByText('USD 4.25')).toBeInTheDocument();
    expect(screen.getByText('Current')).toBeInTheDocument();
  });

  it('keeps empty responses visibly empty', () => {
    mockQueries({ suppliers: { data: [] }, quotes: { data: [] } });

    render(<SourcingPage />);

    expect(screen.getByText('No supplier data')).toBeInTheDocument();
    expect(screen.getByText('No supplier quotes')).toBeInTheDocument();
  });

  it('shows loading states for both sections', () => {
    mockQueries({
      suppliers: { data: undefined, isLoading: true },
      quotes: { data: undefined, isLoading: true },
    });

    render(<SourcingPage />);

    expect(screen.getByText('Loading suppliers…')).toBeInTheDocument();
    expect(screen.getByText('Loading quotes…')).toBeInTheDocument();
  });

  it('reports a NOT_IMPLEMENTED sourcing backend without fabricating data', () => {
    const error = Object.assign(new Error('Sourcing data is not available yet.'), {
      code: 'NOT_IMPLEMENTED',
    });
    mockQueries({
      suppliers: { error },
      quotes: { error },
    });

    render(<SourcingPage />);

    expect(screen.getByText('Sourcing is not available yet')).toBeInTheDocument();
    expect(screen.getByText('Sourcing data is not available yet.')).toBeInTheDocument();
    expect(screen.queryByText('No supplier data')).not.toBeInTheDocument();
  });

  it('redacts failed sourcing requests', () => {
    const error = Object.assign(
      new Error('Bearer super-secret-token was rejected'),
      { code: 'RATE_LIMITED' },
    );
    mockQueries({
      suppliers: { error },
      quotes: { data: [] },
    });

    render(<SourcingPage />);

    expect(screen.getByText('Could not load sourcing data')).toBeInTheDocument();
    expect(screen.getByText('Bearer [REDACTED] was rejected')).toBeInTheDocument();
    expect(screen.queryByText(/super-secret-token/)).not.toBeInTheDocument();
  });
});
