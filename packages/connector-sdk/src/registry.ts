import type { MarketplaceConnector } from './types.ts';

/**
 * Platform registry (architecture §7.4). New marketplaces are added by
 * registering a connector; the intelligence engine never changes.
 */
export class ConnectorRegistry {
  private readonly marketplaces = new Map<string, MarketplaceConnector>();

  registerMarketplace(connector: MarketplaceConnector): this {
    const existing = this.marketplaces.get(connector.platform);
    if (existing !== undefined) {
      throw new Error(
        `Marketplace connector already registered for platform "${connector.platform}" ` +
          `(existing connector id "${existing.id}").`,
      );
    }
    this.marketplaces.set(connector.platform, connector);
    return this;
  }

  getMarketplace(platform: string): MarketplaceConnector | undefined {
    return this.marketplaces.get(platform);
  }

  listMarketplaces(): string[] {
    return [...this.marketplaces.keys()];
  }
}
