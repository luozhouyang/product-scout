import { useState } from 'react';

import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { CustomerAnalysis } from '../../features/market/customer-analysis';
import {
  DEFAULT_MARKET_ID,
  MarketSelector,
  marketName,
  normalizeMarketError,
  type MarketCode,
} from '../../features/market/market-charts';
import { useIpcQuery } from '../../hooks/use-ipc-query';
import { useT } from '../../i18n';

/** Customer analysis route (§15.1/§15.5), backed by `market.getCustomer`. */
export function CustomerAnalysisPage() {
  const t = useT();
  const [marketId, setMarketId] = useState<MarketCode>(DEFAULT_MARKET_ID);
  const query = useIpcQuery('market.getCustomer', { marketId });

  return (
    <PageShell>
      <PageHeader
        title={t('market.customer.page.title')}
        description={t('market.customer.page.description', { market: marketName(marketId) })}
        actions={<MarketSelector value={marketId} onChange={setMarketId} />}
      />
      <CustomerAnalysis
        analysis={query.data}
        isLoading={query.isLoading}
        error={normalizeMarketError(query.error, t('market.error.fallback'))}
      />
    </PageShell>
  );
}
