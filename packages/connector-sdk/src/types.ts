import type {
  ListingDetail,
  NormalizedListing,
  NormalizedReview,
  SellerDetail,
  Supplier,
  SupplierQuote,
  TrendObservation,
} from '@product-intelligence/contracts';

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
 * Connector-facing keyword trend payload. `@product-intelligence/contracts`
 * currently models persisted `Keyword`/`TrendObservation` records only, so the
 * inline trend reading is declared here until it is promoted to a domain schema.
 */
export interface KeywordTrend {
  keyword: string;
  market?: string;
  trendIndex?: number;
  searchVolume?: number;
  observedAt: string;
  sourceUrl?: string;
  evidenceId?: string;
}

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

/** Source metadata attached to every connector result (architecture §7.3). */
export interface ConnectorSource {
  connectorId: string;
  sourceType: string;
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

  searchProducts(input: ProductSearchInput): Promise<ConnectorResult<NormalizedListing[]>>;

  getProductDetail(input: ProductDetailInput): Promise<ConnectorResult<ListingDetail>>;

  getSellerDetail?(input: SellerDetailInput): Promise<ConnectorResult<SellerDetail>>;

  getReviews?(input: ReviewQuery): Promise<ConnectorResult<NormalizedReview[]>>;
}

export interface TrendConnector {
  id: string;

  source: string;

  searchKeywords(input: TrendSearchInput): Promise<ConnectorResult<KeywordTrend[]>>;

  getTrendHistory(input: TrendHistoryInput): Promise<ConnectorResult<TrendObservation[]>>;
}

export interface SourcingConnector {
  id: string;

  source: string;

  searchSuppliers(input: SupplierSearchInput): Promise<ConnectorResult<Supplier[]>>;

  getSupplierQuote(input: SupplierQuoteInput): Promise<ConnectorResult<SupplierQuote[]>>;
}

export interface ConsumerResearchConnector {
  id: string;

  source: string;

  capabilities: ConsumerResearchCapabilities;

  searchDiscussions(input: DiscussionSearchInput): Promise<ConnectorResult<Discussion[]>>;
}
