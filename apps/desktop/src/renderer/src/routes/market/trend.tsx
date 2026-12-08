import { useState } from 'react';

import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { TrendAnalysis } from '../../features/market/trend-analysis';
import {
  DEFAULT_MARKET_ID,
  MarketSelector,
  marketName,
  normalizeMarketError,
  type MarketCode,
} from '../../features/market/market-charts';
import { useIpcQuery } from '../../hooks/use-ipc-query';

const TREND_OBSERVATION_LIMIT = 200;

/** Trend route (§15.1/§15.5), backed by `market.getTrends`. */
export function TrendAnalysisPage() {
  const [marketId, setMarketId] = useState<MarketCode>(DEFAULT_MARKET_ID);
  const query = useIpcQuery('market.getTrends', {
    marketId,
    limit: TREND_OBSERVATION_LIMIT,
  });

  return (
    <PageShell>
      <PageHeader
        title="Trend Analysis"
        description={`Keyword observations over time for ${marketName(marketId)}.`}
        actions={<MarketSelector value={marketId} onChange={setMarketId} />}
      />
      <TrendAnalysis
        observations={query.data}
        isLoading={query.isLoading}
        error={normalizeMarketError(query.error)}
      />
    </PageShell>
  );
}
