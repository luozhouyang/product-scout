import {
  DelegatingMarketplaceConnector,
  type MarketplaceConnectorRuntimeOptions,
} from '../marketplace.ts';
import { TEMU_CAPABILITIES } from './capabilities.ts';

const CONNECTOR_ID = 'temu';
const TEMU_ORIGIN = 'https://www.temu.com';

export type TemuConnectorOptions = MarketplaceConnectorRuntimeOptions;

/**
 * Temu marketplace connector.
 *
 * Temu product URLs follow the extension adapter's `/goods/<id>` detection.
 * Seller detail is not extractable by the adapter, so the shared base returns
 * `unsupported` without sending a collection task.
 */
export class TemuConnector extends DelegatingMarketplaceConnector {
  readonly id = CONNECTOR_ID;

  readonly platform = 'temu' as const;

  readonly capabilities = TEMU_CAPABILITIES;

  constructor(options: MarketplaceConnectorRuntimeOptions = {}) {
    super(options);
  }

  protected buildSearchUrl(query: string): string {
    return `${TEMU_ORIGIN}/search_result.html?search_key=${encodeURIComponent(query)}`;
  }

  protected buildProductUrl(externalId: string): string {
    return `${TEMU_ORIGIN}/goods/${encodeURIComponent(externalId)}`;
  }

  protected buildSellerUrl(externalId: string): string {
    return `${TEMU_ORIGIN}/store/${encodeURIComponent(externalId)}`;
  }

  protected buildReviewsUrl(listingExternalId: string): string {
    return `${TEMU_ORIGIN}/goods/${encodeURIComponent(listingExternalId)}/reviews`;
  }
}
