import type { IpcInput, IpcOutput, Supplier, SupplierQuote } from '@product-intelligence/contracts';

/**
 * `sourcing.listSuppliers` and `sourcing.getQuotes` IPC handlers.
 *
 * Suppliers and quotes are returned exactly as persisted. Unknown filters yield
 * an empty list; no supplier, price or lead time is invented.
 *
 * Registration is intentionally not performed here; the router owns it.
 */

export const SOURCING_IPC_CHANNELS = ['sourcing.listSuppliers', 'sourcing.getQuotes'] as const;

export type SourcingIpcChannel = (typeof SOURCING_IPC_CHANNELS)[number];

export type SourcingIpcHandlers = {
  [K in SourcingIpcChannel]: (input: IpcInput<K>) => Promise<IpcOutput<K>>;
};

/** The narrow repository surface these handlers need. */
export interface SourcingRecordSource {
  listSuppliers: () => Supplier[];
  listQuotes: (supplierId: string) => SupplierQuote[];
  listQuotesByProduct: (productId: string) => SupplierQuote[];
  listAllQuotes: () => SupplierQuote[];
}

export interface SourcingIpcDependencies {
  profits: SourcingRecordSource;
}

function normalize(value: string | undefined): string | undefined {
  const trimmed = value?.trim().toLowerCase();
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}

export function createSourcingIpcHandlers(
  dependencies: SourcingIpcDependencies,
): SourcingIpcHandlers {
  return {
    'sourcing.listSuppliers': async (input) => {
      const query = normalize(input.query);
      const platform = normalize(input.platform);
      const limit = input.limit ?? 50;
      const offset = input.offset ?? 0;

      return dependencies.profits
        .listSuppliers()
        .filter((supplier) => {
          if (query !== undefined && !supplier.name.trim().toLowerCase().includes(query)) {
            return false;
          }
          if (platform !== undefined && normalize(supplier.platform) !== platform) {
            return false;
          }
          return true;
        })
        .slice(offset, offset + limit);
    },
    'sourcing.getQuotes': async (input) => {
      const supplierId = input.supplierId;
      const productId = input.productId;

      if (supplierId === undefined) {
        // No filter: the sourcing browser shows the full persisted quote list.
        return productId === undefined
          ? dependencies.profits.listAllQuotes()
          : dependencies.profits.listQuotesByProduct(productId);
      }

      const quotes = dependencies.profits.listQuotes(supplierId);
      // When both ids are supplied, the product narrows the supplier's quotes.
      return productId === undefined
        ? quotes
        : quotes.filter((quote) => quote.productId === productId);
    },
  };
}
