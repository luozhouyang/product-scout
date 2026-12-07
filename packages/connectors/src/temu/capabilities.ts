import type { MarketplaceCapabilities } from '@product-intelligence/connector-sdk';

/**
 * Mirrors `TEMU_CAPABILITIES` in the extension adapter. Temu has no seller page
 * extraction and exposes no search/sales metrics, so those capabilities stay
 * false and the connector returns `unsupported` for them.
 */
export const TEMU_CAPABILITIES: MarketplaceCapabilities = {
  searchProducts: true,
  getProductDetail: true,
  getSellerDetail: false,
  getReviews: true,
  getSearchMetrics: false,
  getSalesMetrics: false,
};
