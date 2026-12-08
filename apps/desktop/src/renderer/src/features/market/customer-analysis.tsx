import type { CustomerAnalysis as CustomerAnalysisData } from '@product-intelligence/contracts';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@product-intelligence/ui/components/card';
import { Badge } from '@product-intelligence/ui/components/badge';

import { EmptyState } from '../../components/empty-state';
import {
  MarketMetricCard,
  MarketWarnings,
  type MarketViewError,
  formatConfidence,
  marketErrorTitle,
} from './market-charts';

export interface CustomerAnalysisProps {
  analysis?: CustomerAnalysisData | undefined;
  isLoading?: boolean | undefined;
  error?: MarketViewError | null | undefined;
}

function TextList({ items, emptyMessage }: { items: readonly string[]; emptyMessage: string }) {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyMessage}</p>;
  }
  return (
    <ul className="flex list-disc flex-col gap-1 pl-4 text-sm">
      {items.map((item, index) => (
        <li key={`${index}:${item}`}>{item}</li>
      ))}
    </ul>
  );
}

/**
 * Customer analysis surface (§15.1/§15.5).
 *
 * Segments, pain points and motivations come from `market.getCustomer`. An
 * empty payload is a real empty state: no review-backed customer data exists
 * yet, so no generic personas are synthesized.
 */
export function CustomerAnalysis({ analysis, isLoading, error }: CustomerAnalysisProps) {
  if (isLoading === true) {
    return <EmptyState title="Loading customer analysis…" />;
  }

  if (error !== undefined && error !== null) {
    return (
      <EmptyState
        title={marketErrorTitle(error, 'Customer analysis')}
        description={error.message}
      />
    );
  }

  if (analysis === undefined) {
    return (
      <EmptyState
        title="No customer analysis yet"
        description="Choose a market to load review-backed segments, pain points and motivations."
      />
    );
  }

  const hasReviewBackedData =
    analysis.segments.length > 0 ||
    analysis.painPoints.length > 0 ||
    analysis.motivations.length > 0;

  return (
    <div className="flex flex-col gap-4">
      <MarketWarnings warnings={analysis.warnings} />

      {!hasReviewBackedData ? (
        <EmptyState
          title="No review-backed customer data"
          description="No segments, pain points or motivations have been derived from reviews for this market. Nothing is inferred until review evidence is collected."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card size="sm" className="lg:col-span-2">
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Customer segments
              </CardTitle>
              <CardDescription>
                Segments derived from the market&apos;s collected review evidence.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {analysis.segments.length === 0 ? (
                <p className="text-sm text-muted-foreground">No customer segments reported.</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {analysis.segments.map((segment) => (
                    <li
                      key={segment.name}
                      className="flex flex-col gap-1 border-b border-border pb-3 last:border-0 last:pb-0"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-foreground">{segment.name}</span>
                        {segment.share === undefined ? (
                          <Badge variant="outline">Share unavailable</Badge>
                        ) : (
                          <Badge variant="secondary">{formatConfidence(segment.share)} share</Badge>
                        )}
                      </div>
                      {segment.description === undefined ? null : (
                        <p className="text-sm text-muted-foreground">{segment.description}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <MarketMetricCard
            label="Confidence"
            value={formatConfidence(analysis.confidence)}
            detail="Normalized confidence in the review-backed customer findings."
          />

          <Card size="sm">
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Pain points
              </CardTitle>
              <CardDescription>Recurring problems stated in reviews.</CardDescription>
            </CardHeader>
            <CardContent>
              <TextList items={analysis.painPoints} emptyMessage="No pain points reported." />
            </CardContent>
          </Card>

          <Card size="sm" className="lg:col-span-2">
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Motivations
              </CardTitle>
              <CardDescription>
                Reasons customers give for buying or rejecting products.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <TextList items={analysis.motivations} emptyMessage="No motivations reported." />
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
