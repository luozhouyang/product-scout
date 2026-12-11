import type {
  ListingsListInput,
  ListingsListResult,
  PlatformListing,
} from '@product-scout/contracts';
import type { ListingRecord } from '@product-scout/database';

/** Default rows per request; the renderer shows the first page only. */
export const LISTINGS_PAGE_SIZE = 50;
/** Upper bound so a spoofed IPC input cannot ask for the whole corpus. */
export const LISTINGS_PAGE_SIZE_MAX = 200;

export interface CollectedListingsReadPort {
  listPage(input: {
    platformId?: string | undefined;
    query?: string | undefined;
    limit: number;
    offset: number;
  }): { items: ListingRecord[]; total: number };
}

export interface ListingsIpcHandlers {
  'listings.list'(input: ListingsListInput): Promise<ListingsListResult>;
}

/** Converts a persisted row into the renderer-facing contract shape. */
export function toPlatformListing(record: ListingRecord): PlatformListing {
  return {
    id: record.id,
    ...(record.productId === undefined ? {} : { productId: record.productId }),
    platform: record.platformId,
    externalId: record.externalId,
    url: record.url,
    title: record.title,
    ...(record.description === undefined ? {} : { description: record.description }),
    ...(record.price === undefined ? {} : { price: record.price }),
    ...(record.currency === undefined ? {} : { currency: record.currency }),
    ...(record.sellerId === undefined ? {} : { sellerId: record.sellerId }),
    ...(record.category === undefined ? {} : { category: record.category }),
    imageUrls: record.imageUrls,
    attributes: record.attributes,
    firstSeenAt: record.firstSeenAt,
    lastSeenAt: record.lastSeenAt,
  };
}

/**
 * Read-only collected listings. The page never mutates data: it only projects
 * what the collection pipeline already persisted, so an empty database always
 * renders an empty state instead of synthetic rows.
 */
export function createListingsIpcHandlers(options: {
  listings: CollectedListingsReadPort;
}): ListingsIpcHandlers {
  return {
    'listings.list': async (input) => {
      const limit = Math.min(input.limit ?? LISTINGS_PAGE_SIZE, LISTINGS_PAGE_SIZE_MAX);
      const offset = input.offset ?? 0;
      const page = options.listings.listPage({
        ...(input.platform === undefined ? {} : { platformId: input.platform }),
        ...(input.query === undefined ? {} : { query: input.query }),
        limit,
        offset,
      });

      return {
        items: page.items.map(toPlatformListing),
        total: page.total,
      };
    },
  };
}
