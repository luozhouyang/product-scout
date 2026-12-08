import type {
  ConsumerResearchConnector,
  MarketplaceConnector,
  SourcingConnector,
  TrendConnector,
} from './types.ts';

/**
 * Platform registry (architecture §7.4). New marketplaces are added by
 * registering a connector; the intelligence engine never changes.
 *
 * Sourcing, trend and consumer-research connectors are keyed by their `source`
 * for the same reason: callers resolve a connector by the source they are
 * collecting from, never by a concrete class.
 */
export class ConnectorRegistry {
  private readonly marketplaces = new Map<string, MarketplaceConnector>();

  private readonly sourcing = new Map<string, SourcingConnector>();

  private readonly trends = new Map<string, TrendConnector>();

  private readonly consumerResearch = new Map<string, ConsumerResearchConnector>();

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

  registerSourcing(connector: SourcingConnector): this {
    const existing = this.sourcing.get(connector.source);
    if (existing !== undefined) {
      throw new Error(
        `Sourcing connector already registered for source "${connector.source}" ` +
          `(existing connector id "${existing.id}").`,
      );
    }
    this.sourcing.set(connector.source, connector);
    return this;
  }

  getSourcing(source: string): SourcingConnector | undefined {
    return this.sourcing.get(source);
  }

  listSourcing(): string[] {
    return [...this.sourcing.keys()];
  }

  registerTrend(connector: TrendConnector): this {
    const existing = this.trends.get(connector.source);
    if (existing !== undefined) {
      throw new Error(
        `Trend connector already registered for source "${connector.source}" ` +
          `(existing connector id "${existing.id}").`,
      );
    }
    this.trends.set(connector.source, connector);
    return this;
  }

  getTrend(source: string): TrendConnector | undefined {
    return this.trends.get(source);
  }

  listTrends(): string[] {
    return [...this.trends.keys()];
  }

  registerConsumerResearch(connector: ConsumerResearchConnector): this {
    const existing = this.consumerResearch.get(connector.source);
    if (existing !== undefined) {
      throw new Error(
        `Consumer research connector already registered for source "${connector.source}" ` +
          `(existing connector id "${existing.id}").`,
      );
    }
    this.consumerResearch.set(connector.source, connector);
    return this;
  }

  getConsumerResearch(source: string): ConsumerResearchConnector | undefined {
    return this.consumerResearch.get(source);
  }

  listConsumerResearch(): string[] {
    return [...this.consumerResearch.keys()];
  }
}
