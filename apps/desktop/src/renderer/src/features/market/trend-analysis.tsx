import type { TrendObservation } from '@product-intelligence/contracts';
import { Badge } from '@product-intelligence/ui/components/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@product-intelligence/ui/components/card';

import { EmptyState } from '../../components/empty-state';
import {
  TrendLineChart,
  buildTrendSeries,
  type MarketViewError,
  marketErrorTitle,
} from './market-charts';

export interface TrendAnalysisProps {
  observations?: readonly TrendObservation[] | undefined;
  isLoading?: boolean | undefined;
  error?: MarketViewError | null | undefined;
}

/**
 * Trend analysis surface (§15.1/§15.5).
 *
 * Points come straight from `market.getTrends`; the contract exposes no
 * time-range filter, so the page plots exactly the observations it receives.
 * An empty payload is shown as an empty state, never as a flat zero line.
 */
export function TrendAnalysis({ observations, isLoading, error }: TrendAnalysisProps) {
  if (isLoading === true) {
    return <EmptyState title="Loading trend observations…" />;
  }

  if (error !== undefined && error !== null) {
    return (
      <EmptyState title={marketErrorTitle(error, 'Trend analysis')} description={error.message} />
    );
  }

  if (observations === undefined || observations.length === 0) {
    return (
      <EmptyState
        title="No trend observations yet"
        description="Keyword trend lines appear after observations are collected for this market. No line or zero point is drawn without data."
      />
    );
  }

  const series = buildTrendSeries(observations);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">
          {series.observationCount} observation{series.observationCount === 1 ? '' : 's'}
        </Badge>
        <Badge variant="outline">
          {series.keywords.length} keyword{series.keywords.length === 1 ? '' : 's'}
        </Badge>
        <span className="text-xs text-muted-foreground">
          All observations supplied by the market service are plotted; no time-range filter is
          applied by the contract.
        </span>
      </div>

      <Card size="sm">
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Keyword trend
          </CardTitle>
          <CardDescription>
            Observed keyword values by period. Gaps mean no observation was collected; they are not
            filled with zero.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TrendLineChart series={series} />
        </CardContent>
      </Card>

      <p className="text-xs leading-5 text-muted-foreground">
        Source: <code>market.getTrends</code>. Each point is a stored TrendObservation for a keyword
        and period; values are not demand or sales estimates.
      </p>
    </div>
  );
}
