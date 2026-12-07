import type {
  ListingDetail,
  NormalizedListing,
  NormalizedReview,
  SellerDetail,
} from '@product-intelligence/contracts';

export type PageType = 'search' | 'listing' | 'seller' | 'reviews' | 'unknown';

export interface PageContext {
  platform: string;
  url: string;
  pageType: PageType;
  detectedAt: string;
}

export interface ExtractionResult<T> {
  data: T[];
  sourceUrl: string;
  extractedAt: string;
  completeness: number;
  warnings: string[];
}

export interface PlatformAdapter {
  platform: string;
  detectPage(url: string, document: Document): PageContext;
  extractSearchResults(document: Document): Promise<ExtractionResult<NormalizedListing>>;
  extractListingDetail(document: Document): Promise<ExtractionResult<ListingDetail>>;
  extractReviews?(document: Document): Promise<ExtractionResult<NormalizedReview>>;
  extractSellerDetail?(document: Document): Promise<ExtractionResult<SellerDetail>>;
}
