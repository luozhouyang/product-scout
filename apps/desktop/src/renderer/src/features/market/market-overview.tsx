import type { MarketOverview as MarketOverviewData } from '@product-intelligence/contracts';
import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import { CircleAlert } from 'lucide-react';

import { EmptyState } from '../../components/empty-state';
import {
  MarketMetricCard,
  MarketWarnings,
  type MarketViewError,
  formatConfidence,
  formatCount,
  formatPrice,
  marketErrorTitle,
  marketName,
} from './market-charts';

export interface MarketOverviewProps {
  overview?: MarketOverviewData | undefined;
  isLoading?: boolean | undefined;
  error?: MarketViewError | null | undefined;
}

/**
 * Market overview surface (§15.1/§15.5).
 *
 * Every value is read from `market.getOverview`. The payload carries no sales
 * metrics, so that card explicitly says sales are unavailable instead of
 * rendering a zero. When `available` is false, counts are labelled
 * unavailable too, because the service could not confirm them.
 */
export function MarketOverview({ overview, isLoading, error }: MarketOverviewProps) {
  if (isLoading === true) {
    return <EmptyState title="Loading market overview…" />;
  }

  if (error !== undefined && error !== null) {
    return (
      <EmptyState title={marketErrorTitle(error, 'Market overview')} description={error.message} />
    );
  }

  if (overview === undefined) {
    return (
      <EmptyState
        title="No market overview yet"
        description="Choose a market to load its listing, seller, price and keyword coverage."
      />
    );
  }

  const available = overview.available;
  const currency = overview.market.currency;
  const warnings = overview.warnings;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">
          {overview.market.name} ({overview.market.countryCode})
        </span>
        <span aria-hidden="true">·</span>
        <span>{overview.market.currency}</span>
        <span aria-hidden="true">·</span>
        <span>{available ? 'Collected market data' : 'Collection incomplete'}</span>
      </div>

      <MarketWarnings
        warnings={warnings}
        unavailable={!available}
        title={available ? 'Data quality warnings' : 'Market data unavailable'}
      />

      {!available && warnings.length === 0 ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Market data unavailable</AlertTitle>
          <AlertDescription>
            The market service did not confirm collected data for{' '}
            {marketName(overview.market.countryCode)}. Counts are shown as unavailable rather than
            as zero.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <MarketMetricCard
          label="Listings"
          value={available ? formatCount(overview.listingCount) : 'Unavailable'}
          unavailable={!available}
          detail="Collected listings for this market."
        />
        <MarketMetricCard
          label="Sellers"
          value={available ? formatCount(overview.sellerCount) : 'Unavailable'}
          unavailable={!available}
          detail="Distinct sellers behind the collected listings."
        />
        <MarketMetricCard
          label="Average price"
          value={
            available && overview.averagePrice !== undefined
              ? formatPrice(overview.averagePrice, currency)
              : 'Price unavailable'
          }
          unavailable={!available || overview.averagePrice === undefined}
          detail={
            available && overview.averagePrice !== undefined
              ? 'Mean listing price in the market currency.'
              : 'No average price was supplied for this market.'
          }
        />
        <MarketMetricCard
          label="Keywords"
          value={available ? formatCount(overview.keywordCount) : 'Unavailable'}
          unavailable={!available}
          detail="Tracked keywords with observations in this market."
        />
        <MarketMetricCard
          label="Confidence"
          value={available ? formatConfidence(overview.confidence) : 'Unavailable'}
          unavailable={!available}
          detail="Normalized confidence in the collected market evidence."
        />
        <MarketMetricCard
          label="Estimated sales"
          value="Estimated sales unavailable"
          unavailable
          detail="The market data source does not expose sales estimates; no zero is inferred."
        />
      </div>

      <p className="text-xs leading-5 text-muted-foreground">
        Source: <code>market.getOverview</code> for {overview.market.name}. Counts reflect collected
        listings; keywords reflect collected observations. Values are not sales estimates.
      </p>
    </div>
  );
}
