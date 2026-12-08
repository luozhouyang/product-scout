import type { Supplier, SupplierQuote } from '@product-intelligence/contracts';
import { describe, expect, it, vi } from 'vitest';

import { createSourcingIpcHandlers, type SourcingRecordSource } from './sourcing';

const SUPPLIERS: Supplier[] = [
  { id: 's1', name: 'Printful', platform: 'etsy', verificationStatus: 'verified', metadata: {} },
  {
    id: 's2',
    name: 'Printify',
    platform: 'printify',
    verificationStatus: 'verified',
    metadata: {},
  },
  {
    id: 's3',
    name: 'Printer Hub',
    platform: 'etsy',
    verificationStatus: 'unverified',
    metadata: {},
  },
];

const QUOTES: SupplierQuote[] = [
  {
    id: 'q1',
    supplierId: 's1',
    productId: 'p1',
    unitPrice: 4.5,
    currency: 'USD',
    minimumOrderQuantity: 1,
  },
  {
    id: 'q2',
    supplierId: 's1',
    productId: 'p2',
    unitPrice: 6,
    currency: 'USD',
    minimumOrderQuantity: 10,
  },
  {
    id: 'q3',
    supplierId: 's2',
    productId: 'p2',
    unitPrice: 5.5,
    currency: 'USD',
    minimumOrderQuantity: 5,
  },
];

function stubSource(): SourcingRecordSource {
  return {
    listSuppliers: vi.fn(() => SUPPLIERS),
    listQuotes: vi.fn((supplierId: string) => QUOTES.filter((q) => q.supplierId === supplierId)),
    listQuotesByProduct: vi.fn((productId: string) =>
      QUOTES.filter((q) => q.productId === productId),
    ),
    listAllQuotes: vi.fn(() => QUOTES),
  };
}

describe('sourcing.listSuppliers', () => {
  it('returns every persisted supplier with default pagination', async () => {
    const source = stubSource();
    const handlers = createSourcingIpcHandlers({ profits: source });

    await expect(handlers['sourcing.listSuppliers']({})).resolves.toEqual(SUPPLIERS);
    expect(source.listSuppliers).toHaveBeenCalledTimes(1);
  });

  it('filters by name (case-insensitive) and platform and pages the result', async () => {
    const source = stubSource();
    const handlers = createSourcingIpcHandlers({ profits: source });

    await expect(handlers['sourcing.listSuppliers']({ query: 'PRINTFUL' })).resolves.toEqual([
      SUPPLIERS[0],
    ]);
    await expect(handlers['sourcing.listSuppliers']({ platform: 'ETSY' })).resolves.toEqual([
      SUPPLIERS[0],
      SUPPLIERS[2],
    ]);
    await expect(
      handlers['sourcing.listSuppliers']({ query: 'print', platform: 'etsy' }),
    ).resolves.toEqual([SUPPLIERS[0], SUPPLIERS[2]]);
    await expect(handlers['sourcing.listSuppliers']({ limit: 1, offset: 1 })).resolves.toEqual([
      SUPPLIERS[1],
    ]);
  });

  it('returns an empty list for unmatched filters instead of fabricating suppliers', async () => {
    const handlers = createSourcingIpcHandlers({ profits: stubSource() });
    await expect(handlers['sourcing.listSuppliers']({ query: 'acme' })).resolves.toEqual([]);
  });
});

describe('sourcing.getQuotes', () => {
  it('loads quotes by supplier', async () => {
    const source = stubSource();
    const handlers = createSourcingIpcHandlers({ profits: source });

    await expect(handlers['sourcing.getQuotes']({ supplierId: 's1' })).resolves.toEqual([
      QUOTES[0],
      QUOTES[1],
    ]);
    expect(source.listQuotes).toHaveBeenCalledWith('s1');
    expect(source.listQuotesByProduct).not.toHaveBeenCalled();
    expect(source.listAllQuotes).not.toHaveBeenCalled();
  });

  it('loads quotes by product', async () => {
    const source = stubSource();
    const handlers = createSourcingIpcHandlers({ profits: source });

    await expect(handlers['sourcing.getQuotes']({ productId: 'p2' })).resolves.toEqual([
      QUOTES[1],
      QUOTES[2],
    ]);
    expect(source.listQuotesByProduct).toHaveBeenCalledWith('p2');
    expect(source.listQuotes).not.toHaveBeenCalled();
  });

  it('narrows supplier quotes by product when both ids are supplied', async () => {
    const source = stubSource();
    const handlers = createSourcingIpcHandlers({ profits: source });

    await expect(
      handlers['sourcing.getQuotes']({ supplierId: 's1', productId: 'p2' }),
    ).resolves.toEqual([QUOTES[1]]);
    expect(source.listQuotes).toHaveBeenCalledWith('s1');
  });

  it('returns all persisted quotes when no filter is supplied', async () => {
    const source = stubSource();
    const handlers = createSourcingIpcHandlers({ profits: source });

    await expect(handlers['sourcing.getQuotes']({})).resolves.toEqual(QUOTES);
    expect(source.listAllQuotes).toHaveBeenCalledTimes(1);
  });

  it('returns an empty list when nothing is persisted', async () => {
    const source: SourcingRecordSource = {
      listSuppliers: vi.fn(() => []),
      listQuotes: vi.fn(() => []),
      listQuotesByProduct: vi.fn(() => []),
      listAllQuotes: vi.fn(() => []),
    };
    const handlers = createSourcingIpcHandlers({ profits: source });

    await expect(handlers['sourcing.getQuotes']({ supplierId: 's1' })).resolves.toEqual([]);
  });
});
