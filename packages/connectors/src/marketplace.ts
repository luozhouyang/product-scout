import {
  failed,
  partial,
  success,
  unavailable,
  unsupported,
  type ConnectorMetadata,
  type ConnectorRateLimit,
  type ConnectorResult,
  type MarketplaceCapabilities,
  type MarketplaceConnector,
  type ProductDetailInput,
  type ProductSearchInput,
  type ReviewQuery,
  type SellerDetailInput,
} from '@product-intelligence/connector-sdk';
import {
  ListingDetailSchema,
  NormalizedListingSchema,
  NormalizedReviewSchema,
  SellerDetailSchema,
  type CollectPlatform,
  type CollectResultPayload,
  type ListingDetail,
  type NormalizedListing,
  type NormalizedReview,
  type SellerDetail,
} from '@product-intelligence/contracts';

import {
  mapCollectionGatewayFailure,
  type CollectionGateway,
  type CollectionGatewayRequest,
} from './collection-gateway.ts';

export interface MarketplaceConnectorRuntimeOptions {
  /** Extension-backed collection port. Without it, calls report `unavailable`. */
  gateway?: CollectionGateway;
  /** Injectable clock so failure timestamps stay deterministic in tests. */
  now?: () => Date;
  /** Optional scheduling hint published by the connector. */
  rateLimit?: ConnectorRateLimit;
}

type ParsedRecords<T> =
  | { success: true; data: T[] }
  | { success: false; error: { message: string } };

type RecordsParser<T> = (records: unknown[]) => ParsedRecords<T>;

interface CollectOptions<T> {
  request: CollectionGatewayRequest;
  parse: RecordsParser<T>;
  label: string;
  /** Detail/seller requests must yield at least one record to count as success. */
  requireRecords: boolean;
  extraWarnings?: string[];
}

const EMPTY_SEARCH_QUERY = 'A non-empty search query is required.';

/**
 * Narrows a list result to its first record. Detail and seller calls require a
 * non-empty list, so the success/partial branch always has a record. Failure
 * results are rebuilt without data instead of casting the array type away.
 */
function firstRecord<T>(result: ConnectorResult<T[]>): ConnectorResult<T> {
  const common = {
    status: result.status,
    source: result.source,
    ...(result.metadata === undefined ? {} : { metadata: result.metadata }),
    ...(result.error === undefined ? {} : { error: result.error }),
  };

  if (result.status === 'success' || result.status === 'partial') {
    return { ...common, data: result.data?.[0] };
  }
  return common;
}

function hasMismatchedRecordPlatform(records: readonly unknown[], platform: string): boolean {
  return records.some((record) => {
    if (typeof record !== 'object' || record === null || Array.isArray(record)) {
      return false;
    }
    const value = (record as Record<string, unknown>)['platform'];
    return typeof value === 'string' && value !== platform;
  });
}

/**
 * Shared implementation for marketplace connectors whose extraction happens in
 * the browser extension.
 *
 * The connector owns the platform vocabulary (search/detail/seller/review URLs
 * and capabilities); the extension owns DOM extraction. Every response is
 * re-validated against the contracts schema before it is returned, so an
 * adapter regression surfaces as `failed` rather than silently dropping rows.
 */
export abstract class DelegatingMarketplaceConnector implements MarketplaceConnector {
  abstract readonly id: string;

  abstract readonly platform: CollectPlatform;

  abstract readonly capabilities: MarketplaceCapabilities;

  readonly rateLimit?: ConnectorRateLimit;

  protected readonly gateway: CollectionGateway | undefined;

  protected readonly now: () => Date;

  protected constructor(options: MarketplaceConnectorRuntimeOptions = {}) {
    this.gateway = options.gateway;
    this.now = options.now ?? (() => new Date());
    if (options.rateLimit !== undefined) {
      this.rateLimit = options.rateLimit;
    }
  }

  async searchProducts(input: ProductSearchInput): Promise<ConnectorResult<NormalizedListing[]>> {
    if (!this.capabilities.searchProducts) {
      return this.unsupportedCapability('searchProducts');
    }

    const query = input.query.trim();
    if (query.length === 0) {
      return failed(this.id, EMPTY_SEARCH_QUERY, {
        sourceType: 'marketplace',
        retrievedAt: this.retrievedAt(),
        code: 'INVALID_INPUT',
        retryable: false,
      });
    }

    const extraWarnings: string[] = [];
    if (input.market !== undefined) {
      extraWarnings.push(
        'market filtering is not supported; the query was not filtered by market.',
      );
    }
    if (input.category !== undefined) {
      extraWarnings.push(
        'category filtering is not supported; the query was not filtered by category.',
      );
    }
    if (input.filters !== undefined && Object.keys(input.filters).length > 0) {
      extraWarnings.push('search filters are not supported; the filters were ignored.');
    }

    const request: CollectionGatewayRequest = {
      platform: this.platform,
      action: 'search',
      url: this.buildSearchUrl(query),
      query,
    };
    if (input.limit !== undefined) {
      request.maxItems = input.limit;
    }
    if (input.cursor !== undefined) {
      request.checkpoint = input.cursor;
    }

    return this.collect({
      request,
      parse: (records) => NormalizedListingSchema.array().safeParse(records),
      label: 'search results',
      requireRecords: false,
      extraWarnings,
    });
  }

  async getProductDetail(input: ProductDetailInput): Promise<ConnectorResult<ListingDetail>> {
    if (!this.capabilities.getProductDetail) {
      return this.unsupportedCapability('getProductDetail');
    }

    const result = await this.collect({
      request: {
        platform: this.platform,
        action: 'listing_detail',
        url: input.url ?? this.buildProductUrl(input.externalId),
      },
      parse: (records) => ListingDetailSchema.array().safeParse(records),
      label: 'listing detail',
      requireRecords: true,
    });

    return firstRecord(result);
  }

  async getSellerDetail(input: SellerDetailInput): Promise<ConnectorResult<SellerDetail>> {
    if (!this.capabilities.getSellerDetail) {
      return this.unsupportedCapability('getSellerDetail');
    }

    const result = await this.collect({
      request: {
        platform: this.platform,
        action: 'seller_detail',
        url: input.url ?? this.buildSellerUrl(input.externalId),
      },
      parse: (records) => SellerDetailSchema.array().safeParse(records),
      label: 'seller detail',
      requireRecords: true,
    });

    return firstRecord(result);
  }

  async getReviews(input: ReviewQuery): Promise<ConnectorResult<NormalizedReview[]>> {
    if (!this.capabilities.getReviews) {
      return this.unsupportedCapability('getReviews');
    }

    const request: CollectionGatewayRequest = {
      platform: this.platform,
      action: 'reviews',
      url: this.buildReviewsUrl(input.listingExternalId),
    };
    if (input.limit !== undefined) {
      request.maxItems = input.limit;
    }
    if (input.cursor !== undefined) {
      request.checkpoint = input.cursor;
    }

    return this.collect({
      request,
      parse: (records) => NormalizedReviewSchema.array().safeParse(records),
      label: 'reviews',
      requireRecords: false,
    });
  }

  private async collect<T>(options: CollectOptions<T>): Promise<ConnectorResult<T[]>> {
    const gateway = this.gateway;
    if (gateway === undefined) {
      return unavailable(
        this.id,
        'The extension collection gateway is not configured; connect the browser extension to enable marketplace collection.',
        {
          sourceType: 'marketplace',
          retrievedAt: this.retrievedAt(),
          retryable: false,
        },
      );
    }

    let payload: CollectResultPayload;
    try {
      payload = await gateway.collect(options.request);
    } catch (error) {
      return mapCollectionGatewayFailure(this.id, error, {
        sourceUrl: options.request.url,
        retrievedAt: this.retrievedAt(),
      });
    }

    const parsed = options.parse(payload.records);
    const context = {
      sourceType: 'marketplace' as const,
      sourceUrl: payload.pageUrl,
      retrievedAt: payload.extractedAt,
    };

    if (payload.platform !== this.platform) {
      return failed(
        this.id,
        `The collection gateway returned ${options.label} for platform "${payload.platform}" while "${this.platform}" was requested.`,
        {
          ...context,
          code: 'INVALID_RESPONSE',
          retryable: false,
        },
      );
    }

    if (!parsed.success) {
      return failed(
        this.id,
        `The collection gateway returned invalid ${options.label}: ${parsed.error.message}`,
        {
          ...context,
          code: 'INVALID_RESPONSE',
          retryable: false,
        },
      );
    }

    if (hasMismatchedRecordPlatform(parsed.data, this.platform)) {
      return failed(
        this.id,
        `The collection gateway returned ${options.label} containing a record for another platform.`,
        {
          ...context,
          code: 'INVALID_RESPONSE',
          retryable: false,
        },
      );
    }

    if (options.requireRecords && parsed.data.length === 0) {
      return failed(this.id, `The collection gateway returned no ${options.label}.`, {
        ...context,
        code: 'EMPTY_RESULT',
        retryable: false,
      });
    }

    const warnings = [...payload.warnings, ...(options.extraWarnings ?? [])];
    if (payload.nextCheckpoint !== undefined) {
      warnings.push('More results are available; pass the checkpoint as the cursor to continue.');
    }

    const metadata: ConnectorMetadata = {
      completeness: parsed.data.length > 0 ? 1 : 0,
    };
    if (warnings.length > 0) {
      metadata.warnings = warnings;
    }
    if (payload.nextCheckpoint !== undefined) {
      metadata.nextCursor = payload.nextCheckpoint;
    }

    const resultContext = { ...context, metadata };
    return warnings.length > 0
      ? partial(this.id, parsed.data, resultContext)
      : success(this.id, parsed.data, resultContext);
  }

  private unsupportedCapability<T>(capability: string): ConnectorResult<T> {
    return unsupported(this.id, capability, {
      sourceType: 'marketplace',
      retrievedAt: this.retrievedAt(),
    });
  }

  private retrievedAt(): string {
    return this.now().toISOString();
  }

  protected abstract buildSearchUrl(query: string): string;

  protected abstract buildProductUrl(externalId: string): string;

  protected abstract buildSellerUrl(externalId: string): string;

  protected abstract buildReviewsUrl(listingExternalId: string): string;
}
