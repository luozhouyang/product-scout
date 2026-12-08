import { useState } from 'react';

import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { CompetitionAnalysis } from '../../features/market/competition-analysis';
import {
  DEFAULT_MARKET_ID,
  MarketSelector,
  marketCurrency,
  marketName,
  normalizeMarketError,
  type MarketCode,
} from '../../features/market/market-charts';
import { useIpcQuery } from '../../hooks/use-ipc-query';
import { useT } from '../../i18n';

/** Competition route (§15.1/§15.5), backed by `market.getCompetition`. */
export function CompetitionAnalysisPage() {
  const t = useT();
  const [marketId, setMarketId] = useState<MarketCode>(DEFAULT_MARKET_ID);
  const query = useIpcQuery('market.getCompetition', { marketId });

  return (
    <PageShell>
      <PageHeader
        title={t('market.competition.page.title')}
        description={t('market.competition.page.description', {
          market: marketName(marketId),
        })}
        actions={<MarketSelector value={marketId} onChange={setMarketId} />}
      />
      <CompetitionAnalysis
        analysis={query.data}
        isLoading={query.isLoading}
        error={normalizeMarketError(query.error, t('market.error.fallback'))}
        currency={marketCurrency(marketId)}
      />
    </PageShell>
  );
}
