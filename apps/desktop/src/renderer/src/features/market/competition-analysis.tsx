import type { CompetitionAnalysis as CompetitionAnalysisData } from '@product-intelligence/contracts';
import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@product-intelligence/ui/components/card';
import { Progress } from '@product-intelligence/ui/components/progress';
import { Info } from 'lucide-react';

import { EmptyState } from '../../components/empty-state';
import {
  MarketMetricCard,
  MarketWarnings,
  PriceRangeChart,
  type MarketViewError,
  formatConfidence,
  formatCount,
  formatPrice,
  formatPriceRange,
  marketErrorTitle,
} from './market-charts';

export interface CompetitionAnalysisProps {
  analysis?: CompetitionAnalysisData | undefined;
  isLoading?: boolean | undefined;
  error?: MarketViewError | null | undefined;
  currency?: string | undefined;
}

/**
 * Competition analysis surface (§15.1/§15.5).
 *
 * `sellerConcentration` is a normalized concentration signal from the
 * competition payload. It is presented as review/listing concentration, never
 * as a sales-market share, because the payload contains no sales data.
 */
export function CompetitionAnalysis({
  analysis,
  isLoading,
  error,
  currency,
}: CompetitionAnalysisProps) {
  if (isLoading === true) {
    return <EmptyState title="Loading competition analysis…" />;
  }

  if (error !== undefined && error !== null) {
    return (
      <EmptyState
        title={marketErrorTitle(error, 'Competition analysis')}
        description={error.message}
      />
    );
  }

  if (analysis === undefined) {
    return (
      <EmptyState
        title="No competition analysis yet"
        description="Choose a market to load competitor counts, price bands and seller concentration."
      />
    );
  }

  const concentrationPercent = Math.round(analysis.sellerConcentration * 100);

  return (
    <div className="flex flex-col gap-4">
      <MarketWarnings warnings={analysis.warnings} />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <MarketMetricCard
          label="Competitors"
          value={formatCount(analysis.competitorCount)}
          detail="Distinct competitors recorded for this market."
        />
        <MarketMetricCard
          label="Average price"
          value={
            analysis.averagePrice === undefined
              ? 'Average price unavailable'
              : formatPrice(analysis.averagePrice, currency)
          }
          unavailable={analysis.averagePrice === undefined}
          detail={
            analysis.averagePrice === undefined
              ? 'No average price was supplied for the competition payload.'
              : 'Mean competitor price in the market currency.'
          }
        />
        <MarketMetricCard
          label="Price range"
          value={
            analysis.priceRange === undefined
              ? 'Price range unavailable'
              : formatPriceRange(analysis.priceRange, currency)
          }
          unavailable={analysis.priceRange === undefined}
          detail={
            analysis.priceRange === undefined
              ? 'No minimum or maximum price was supplied.'
              : 'Lowest and highest competitor price observed.'
          }
        />
        <MarketMetricCard
          label="Review/listing concentration"
          value={formatConfidence(analysis.sellerConcentration)}
          detail="Share of review and listing activity, not sales share."
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card size="sm">
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Price range
            </CardTitle>
            <CardDescription>
              {analysis.priceRange === undefined
                ? 'No price band was supplied.'
                : 'Observed minimum and maximum prices; the marker is the average when available.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {analysis.priceRange === undefined ? (
              <p className="text-sm text-muted-foreground">Price range unavailable.</p>
            ) : (
              <PriceRangeChart
                range={analysis.priceRange}
                average={analysis.averagePrice}
                currency={currency}
              />
            )}
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Seller concentration
            </CardTitle>
            <CardDescription>
              Review and listing concentration derived from collected competitors.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Progress
              value={concentrationPercent}
              aria-label={`Review and listing concentration ${concentrationPercent}%`}
              className="w-full"
            />
            <p className="text-2xl font-semibold tabular-nums text-foreground">
              {formatConfidence(analysis.sellerConcentration)}
            </p>
            <p className="text-xs leading-5 text-muted-foreground">
              {concentrationPercent}% of review and listing activity. This is not a sales-market
              share; the payload provides no sales data.
            </p>
          </CardContent>
        </Card>
      </div>

      <Alert>
        <Info />
        <AlertTitle>How to read concentration</AlertTitle>
        <AlertDescription>
          Concentration is calculated from review counts and listing counts, not from unit or
          revenue sales. A high value means a few competitors dominate collected review/listing
          activity; it does not prove they dominate sales.
        </AlertDescription>
      </Alert>
    </div>
  );
}
