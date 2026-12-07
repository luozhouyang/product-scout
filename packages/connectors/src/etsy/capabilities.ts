import type { MarketplaceCapabilities } from '@product-intelligence/connector-sdk';

/**
 * The Etsy adapter implements search, listing detail, shop detail and review
 * extraction. Neither search nor sales metrics are extracted, so both stay
 * false instead of being inferred from search result counts.
 */
export const ETSY_CAPABILITIES: MarketplaceCapabilities = {
  searchProducts: true,
  getProductDetail: true,
  getSellerDetail: true,
  getReviews: true,
  getSearchMetrics: false,
  getSalesMetrics: false,
};
