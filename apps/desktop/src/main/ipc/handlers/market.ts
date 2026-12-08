import type {
  CompetitionAnalysis,
  CustomerAnalysis,
  IpcInput,
  IpcOutput,
  Market,
  MarketOverview,
  TrendObservation,
} from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

/**
 * `market.*` IPC handlers.
 *
 * Every number comes from listings persisted in the local SQLite database.
 * Keyword observations and reviews are not wired, so keyword counts are 0 and
 * trend/customer analyses are explicitly empty instead of fabricated.
 *
 * Registration is intentionally not performed here; the router owns it.
 */

export const MARKET_IPC_CHANNELS = [
  'market.getOverview',
  'market.getTrends',
  'market.getCompetition',
  'market.getCustomer',
] as const;

export type MarketIpcChannel = (typeof MARKET_IPC_CHANNELS)[number];

export type MarketIpcHandlers = {
  [K in MarketIpcChannel]: (input: IpcInput<K>) => Promise<IpcOutput<K>>;
};

/**
 * Documented static country map. `marketId` may be an ISO-3166 alpha-2 code;
 * `UK` is accepted as an alias for `GB`. Currency is the market's reporting
 * currency and also the listing filter: prices in another currency are not
 * converted.
 */
export interface MarketDefinition {
  countryCode: string;
  name: string;
  currency: string;
  language?: string;
}

export const MARKET_DEFINITIONS: Readonly<Record<string, MarketDefinition>> = Object.freeze({
  US: { countryCode: 'US', name: 'United States', currency: 'USD', language: 'en' },
  GB: { countryCode: 'GB', name: 'United Kingdom', currency: 'GBP', language: 'en' },
  UK: { countryCode: 'GB', name: 'United Kingdom', currency: 'GBP', language: 'en' },
  DE: { countryCode: 'DE', name: 'Germany', currency: 'EUR', language: 'de' },
  FR: { countryCode: 'FR', name: 'France', currency: 'EUR', language: 'fr' },
  CA: { countryCode: 'CA', name: 'Canada', currency: 'CAD', language: 'en' },
  AU: { countryCode: 'AU', name: 'Australia', currency: 'AUD', language: 'en' },
});

/** The listing fields these handlers consume; `ListingRecord` satisfies it. */
export interface MarketListing {
  id: string;
  price?: number | undefined;
  currency?: string | undefined;
  sellerId?: string | undefined;
}

export interface MarketListingSource {
  list: () => MarketListing[];
}

export interface MarketIpcDependencies {
  listings: MarketListingSource;
}

const LOCAL_CORPUS_WARNING =
  'Listing and seller counts come from listings persisted in the local database, not platform-wide totals.';

function resolveMarket(marketId: string): Market {
  const key = marketId.trim().toUpperCase();
  const definition = MARKET_DEFINITIONS[key];
  if (definition === undefined) {
    throw new AppError('INVALID_INPUT', `unsupported market: ${marketId}`, {
      context: { reason: 'unsupported_market', marketId },
    });
  }
  return {
    id: key,
    countryCode: definition.countryCode,
    name: definition.name,
    currency: definition.currency,
    ...(definition.language === undefined ? {} : { language: definition.language }),
  };
}

function usablePrice(listing: MarketListing): number | undefined {
  const price = listing.price;
  return price !== undefined && Number.isFinite(price) && price >= 0 ? price : undefined;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

interface MarketCorpus {
  listings: MarketListing[];
  prices: number[];
  sellerIds: Set<string>;
  listingsWithoutSeller: number;
  listingsWithoutPrice: number;
}

function collectCorpus(all: MarketListing[], market: Market): MarketCorpus {
  const listings = all.filter(
    (listing) =>
      listing.currency !== undefined &&
      listing.currency.trim().toUpperCase() === market.currency.toUpperCase(),
  );
  const prices: number[] = [];
  const sellerIds = new Set<string>();
  let listingsWithoutSeller = 0;
  for (const listing of listings) {
    const sellerId = listing.sellerId?.trim();
    if (sellerId === undefined || sellerId.length === 0) {
      listingsWithoutSeller += 1;
    } else {
      sellerIds.add(sellerId);
    }
    const price = usablePrice(listing);
    if (price !== undefined) {
      prices.push(price);
    }
  }
  const listingsWithoutPrice = listings.length - prices.length;
  return { listings, prices, sellerIds, listingsWithoutSeller, listingsWithoutPrice };
}

function averagePrice(prices: number[]): number | undefined {
  if (prices.length === 0) {
    return undefined;
  }
  return roundMoney(prices.reduce((sum, price) => sum + price, 0) / prices.length);
}

function priceRange(prices: number[]): { minimum: number; maximum: number } | undefined {
  if (prices.length === 0) {
    return undefined;
  }
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  for (const price of prices) {
    minimum = Math.min(minimum, price);
    maximum = Math.max(maximum, price);
  }
  return { minimum, maximum };
}

/**
 * Listing-share Herfindahl-Hirschman index on the 0–10,000 scale, normalized
 * to the contract's 0–1 confidence range and capped at 1.
 */
function listingShareConcentration(counts: number[]): number {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0) {
    return 0;
  }
  const hhi = counts.reduce((sum, count) => {
    const share = count / total;
    return sum + share * share;
  }, 0);
  return Math.min(1, (hhi * 10_000) / 10_000);
}

export function createMarketIpcHandlers(dependencies: MarketIpcDependencies): MarketIpcHandlers {
  return {
    'market.getOverview': async (input) => {
      const market = resolveMarket(input.marketId);
      const corpus = collectCorpus(dependencies.listings.list(), market);
      const available = corpus.listings.length > 0;
      const warnings: string[] = [];

      if (!available) {
        warnings.push(
          `No persisted ${market.currency} listings for ${market.name}; the overview is unavailable.`,
        );
      }
      warnings.push(LOCAL_CORPUS_WARNING);
      if (corpus.listingsWithoutPrice > 0) {
        warnings.push(
          `${corpus.listingsWithoutPrice} listing(s) have no usable price and are excluded from averagePrice.`,
        );
      }
      if (corpus.listingsWithoutSeller > 0) {
        warnings.push(
          `${corpus.listingsWithoutSeller} listing(s) have no seller id and are excluded from sellerCount.`,
        );
      }
      warnings.push('Keyword search-volume observations are not available; keywordCount is 0.');
      warnings.push(
        'confidence is the share of persisted listings with a usable price, not a market-level certainty estimate.',
      );

      const mean = averagePrice(corpus.prices);
      const overview: MarketOverview = {
        market,
        available,
        listingCount: corpus.listings.length,
        sellerCount: corpus.sellerIds.size,
        keywordCount: 0,
        ...(mean === undefined ? {} : { averagePrice: mean }),
        confidence:
          corpus.listings.length === 0 ? 0 : corpus.prices.length / corpus.listings.length,
        warnings,
      };
      return overview;
    },
    'market.getTrends': async () => {
      // No keyword or trend-observation repository is wired. An empty panel is
      // the honest response; defaulting values would invent market signal.
      const trends: TrendObservation[] = [];
      return trends;
    },
    'market.getCompetition': async (input) => {
      const market = resolveMarket(input.marketId);
      const corpus = collectCorpus(dependencies.listings.list(), market);
      const warnings: string[] = [];

      const sellerCounts = new Map<string, number>();
      let listingsWithSeller = 0;
      for (const listing of corpus.listings) {
        const sellerId = listing.sellerId?.trim();
        if (sellerId === undefined || sellerId.length === 0) {
          continue;
        }
        listingsWithSeller += 1;
        sellerCounts.set(sellerId, (sellerCounts.get(sellerId) ?? 0) + 1);
      }

      if (corpus.listings.length === 0) {
        warnings.push(
          `No persisted ${market.currency} listings for ${market.name}; competition is unavailable.`,
        );
      }
      if (corpus.listingsWithoutSeller > 0) {
        warnings.push(
          `${corpus.listingsWithoutSeller} listing(s) have no seller id and are excluded from competitorCount and sellerConcentration.`,
        );
      }
      if (input.nicheId !== undefined) {
        warnings.push(
          'nicheId is not stored on listings; the analysis covers all persisted listings for the market.',
        );
      }
      warnings.push(
        'sellerConcentration is the listing-share HHI (0–1), not sales share or revenue share.',
      );
      warnings.push(LOCAL_CORPUS_WARNING);

      const mean = averagePrice(corpus.prices);
      const range = priceRange(corpus.prices);
      const competition: CompetitionAnalysis = {
        competitorCount: sellerCounts.size,
        sellerConcentration: listingShareConcentration([...sellerCounts.values()]),
        ...(mean === undefined ? {} : { averagePrice: mean }),
        ...(range === undefined ? {} : { priceRange: range }),
        confidence: corpus.listings.length === 0 ? 0 : listingsWithSeller / corpus.listings.length,
        warnings,
      };
      return competition;
    },
    'market.getCustomer': async () => {
      // No review repository is wired into the desktop shell. Every field stays
      // empty; no segment, pain point or motivation is fabricated.
      const analysis: CustomerAnalysis = {
        segments: [],
        painPoints: [],
        motivations: [],
        confidence: 0,
        warnings: [
          'Review-backed customer analysis is not available: no review repository is wired.',
        ],
      };
      return analysis;
    },
  };
}
