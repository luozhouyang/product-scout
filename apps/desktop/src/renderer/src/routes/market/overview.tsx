import { useState } from 'react';

import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { MarketOverview } from '../../features/market/market-overview';
import {
  DEFAULT_MARKET_ID,
  MarketSelector,
  marketName,
  normalizeMarketError,
  type MarketCode,
} from '../../features/market/market-charts';
import { useIpcQuery } from '../../hooks/use-ipc-query';

/** Market overview route (§15.1/§15.5), backed by `market.getOverview`. */
export function MarketOverviewPage() {
  const [marketId, setMarketId] = useState<MarketCode>(DEFAULT_MARKET_ID);
  const query = useIpcQuery('market.getOverview', { marketId });

  return (
    <PageShell>
      <PageHeader
        title="Market Overview"
        description={`Listing, seller, price and keyword coverage for ${marketName(marketId)}.`}
        actions={<MarketSelector value={marketId} onChange={setMarketId} />}
      />
      <MarketOverview
        overview={query.data}
        isLoading={query.isLoading}
        error={normalizeMarketError(query.error)}
      />
    </PageShell>
  );
}
