import type {
  KeywordObservation,
  ListingDetail,
  NormalizedListing,
  NormalizedReview,
  SellerDetail,
  Supplier,
  SupplierQuote,
  TrendObservation,
} from '@product-intelligence/contracts';

import type { ConnectorRateLimit } from './rate-limit.ts';

/**
 * Connector contracts (architecture §7.2).
 *
 * Domain entities are imported from `@product-intelligence/contracts`; only
 * connector-specific input/output DTOs live here.
 */

export interface MarketplaceCapabilities {
  searchProducts: boolean;
  getProductDetail: boolean;
  getSellerDetail: boolean;
  getReviews: boolean;
  getSearchMetrics: boolean;
  getSalesMetrics: boolean;
}

/** Capabilities declared by a consumer research connector. */
export interface ConsumerResearchCapabilities {
  searchDiscussions: boolean;
}

export interface ProductSearchInput {
  query: string;
  market?: string;
  category?: string;
  limit?: number;
  cursor?: string;
  filters?: Record<string, unknown>;
}

export interface ProductDetailInput {
  externalId: string;
  url?: string;
}

export interface SellerDetailInput {
  externalId: string;
  url?: string;
}

export interface ReviewQuery {
  listingExternalId: string;
  limit?: number;
  cursor?: string;
}

export interface TrendSearchInput {
  keyword: string;
  market?: string;
  timeframe?: string;
}

export interface TrendHistoryInput {
  keyword: string;
  market?: string;
  from?: string;
  to?: string;
}

export interface SupplierSearchInput {
  query: string;
  market?: string;
  limit?: number;
  cursor?: string;
}

export interface SupplierQuoteInput {
  supplierExternalId: string;
  productExternalId?: string;
  quantity?: number;
  currency?: string;
}

export interface DiscussionSearchInput {
  query: string;
  communities?: string[];
  limit?: number;
  cursor?: string;
}

/**
 * Connector-facing keyword trend reading. Reuses the persisted
 * `KeywordObservation` fields from `@product-intelligence/contracts` and adds
 * the keyword/market context that the observation's `keywordId` points at.
 */
export type KeywordTrend = Pick<
  KeywordObservation,
  'observedAt' | 'searchVolume' | 'trendIndex' | 'evidenceId'
> & {
  keyword: string;
  market?: string;
  sourceUrl?: string;
};

/**
 * Connector-facing discussion payload (e.g. Reddit). Persisted research
 * models live in `@product-intelligence/contracts`; this is the raw connector
 * shape before normalization.
 */
export interface Discussion {
  id: string;
  source: string;
  title: string;
  url: string;
  content?: string;
  author?: string;
  community?: string;
  score?: number;
  commentCount?: number;
  createdAt?: string;
  collectedAt: string;
  evidenceId?: string;
}

export type ConnectorStatus =
  | 'success'
  | 'partial'
  | 'unsupported'
  | 'unavailable'
  | 'rate_limited'
  | 'failed';

/** Documented connector categories (architecture §7.1). */
export type ConnectorSourceType = 'marketplace' | 'trend' | 'sourcing' | 'consumer_research';

/** Source metadata attached to every connector result (architecture §7.3). */
export interface ConnectorSource {
  connectorId: string;
  sourceType: ConnectorSourceType;
  sourceUrl?: string;
  retrievedAt: string;
}

export interface ConnectorMetadata {
  completeness?: number;
  confidence?: number;
  warnings?: string[];
  nextCursor?: string;
}

export interface ConnectorError {
  code: string;
  message: string;
  retryable: boolean;
}

/** Uniform result wrapper returned by every connector (architecture §7.3). */
export interface ConnectorResult<T> {
  status: ConnectorStatus;

  data?: T | undefined;

  source: ConnectorSource;

  metadata?: ConnectorMetadata | undefined;

  error?: ConnectorError | undefined;
}

export interface MarketplaceConnector {
  id: string;

  platform: string;

  capabilities: MarketplaceCapabilities;

  rateLimit?: ConnectorRateLimit;

  searchProducts(input: ProductSearchInput): Promise<ConnectorResult<NormalizedListing[]>>;

  getProductDetail(input: ProductDetailInput): Promise<ConnectorResult<ListingDetail>>;

  getSellerDetail?(input: SellerDetailInput): Promise<ConnectorResult<SellerDetail>>;

  getReviews?(input: ReviewQuery): Promise<ConnectorResult<NormalizedReview[]>>;
}

export interface TrendConnector {
  id: string;

  source: string;

  rateLimit?: ConnectorRateLimit;

  searchKeywords(input: TrendSearchInput): Promise<ConnectorResult<KeywordTrend[]>>;

  getTrendHistory(input: TrendHistoryInput): Promise<ConnectorResult<TrendObservation[]>>;
}

export interface SourcingConnector {
  id: string;

  source: string;

  rateLimit?: ConnectorRateLimit;

  searchSuppliers(input: SupplierSearchInput): Promise<ConnectorResult<Supplier[]>>;

  getSupplierQuote(input: SupplierQuoteInput): Promise<ConnectorResult<SupplierQuote[]>>;
}

export interface ConsumerResearchConnector {
  id: string;

  source: string;

  capabilities: ConsumerResearchCapabilities;

  rateLimit?: ConnectorRateLimit;

  searchDiscussions(input: DiscussionSearchInput): Promise<ConnectorResult<Discussion[]>>;
}
