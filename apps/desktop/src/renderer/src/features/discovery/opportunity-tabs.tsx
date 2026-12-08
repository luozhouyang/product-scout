import { Badge } from '@product-intelligence/ui/components/badge';
import { Button } from '@product-intelligence/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@product-intelligence/ui/components/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@product-intelligence/ui/components/tabs';
import type {
  OpportunityDetail,
  OpportunityDimension,
  OpportunityScore,
} from '@product-intelligence/contracts';
import type { ReactNode } from 'react';

import { EmptyState } from '../../components/empty-state';
import { OpportunityCard } from './opportunity-card';

const MISSING = '数据不足';

const DIMENSION_LABELS: Record<OpportunityDimension, string> = {
  demand: 'Demand',
  growth: 'Growth',
  competition: 'Competition',
  profitability: 'Profitability',
  entryFeasibility: 'Entry feasibility',
};

const ALL_DIMENSIONS: readonly OpportunityDimension[] = [
  'demand',
  'growth',
  'competition',
  'profitability',
  'entryFeasibility',
];

const SCORE_STATUS_LABELS: Record<OpportunityScore['status'], string> = {
  scored: 'Scored',
  low_confidence: 'Low confidence',
  insufficient_data: MISSING,
};

function formatScore(
  score: number | undefined,
  status: OpportunityScore['status'] | undefined,
): string {
  if (status === 'insufficient_data' || score === undefined) {
    return MISSING;
  }
  return `${Math.round(score)}`;
}

function formatPercent(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    return MISSING;
  }
  const percent = value <= 1 ? value * 100 : value;
  return `${Math.round(percent)}%`;
}

function ScoreBadge({ value }: { value: string }) {
  return <Badge variant={value === MISSING ? 'outline' : 'secondary'}>{value}</Badge>;
}

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm text-foreground">{children}</dd>
    </div>
  );
}

function EvidenceButton({
  dimension,
  evidence,
  onEvidence,
}: {
  dimension: OpportunityDimension;
  evidence: OpportunityDetail['evidence'];
  onEvidence: ((evidenceId: string) => void) | undefined;
}) {
  const label = DIMENSION_LABELS[dimension];
  const linked = evidence.filter((entry) => entry.dimension === dimension);

  if (linked.length === 0) {
    return (
      <Button
        variant="outline"
        size="xs"
        disabled
        aria-label={`No evidence linked for ${label}`}
        title={`No evidence is linked to ${label}`}
      >
        Evidence
      </Button>
    );
  }

  return (
    <span className="flex flex-wrap gap-1">
      {linked.map((entry) => (
        <Button
          key={`${entry.evidenceId}:${entry.dimension}`}
          variant="outline"
          size="xs"
          disabled={onEvidence === undefined}
          aria-label={`Evidence for ${label} (${entry.evidenceId})`}
          title={`Linked evidence weight ${formatPercent(entry.weight)}`}
          onClick={() => {
            onEvidence?.(entry.evidenceId);
          }}
        >
          Evidence
        </Button>
      ))}
    </span>
  );
}

function DimensionList({
  dimensions,
  score,
  evidence,
  onEvidence,
}: {
  dimensions: readonly OpportunityDimension[];
  score: OpportunityScore | undefined;
  evidence: OpportunityDetail['evidence'];
  onEvidence: ((evidenceId: string) => void) | undefined;
}) {
  return (
    <ul className="flex flex-col gap-2" aria-label="Score dimensions">
      {dimensions.map((dimension) => (
        <li
          key={dimension}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
        >
          <span className="text-sm font-medium text-foreground">{DIMENSION_LABELS[dimension]}</span>
          <span className="flex items-center gap-2">
            <ScoreBadge value={formatScore(score?.dimensions[dimension], score?.status)} />
            <EvidenceButton dimension={dimension} evidence={evidence} onEvidence={onEvidence} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function TabCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  );
}

function OverviewTab({
  detail,
  onEvidence,
}: {
  detail: OpportunityDetail;
  onEvidence: ((evidenceId: string) => void) | undefined;
}) {
  const score = detail.score;

  return (
    <div className="flex flex-col gap-4">
      <OpportunityCard opportunity={detail.opportunity} score={score} />
      <TabCard
        title="Overview"
        description="Persisted opportunity summary, score coverage and evidence-backed dimensions."
      >
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Metric label="Total score">
            <ScoreBadge value={formatScore(score?.totalScore, score?.status)} />
          </Metric>
          <Metric label="Coverage">{formatPercent(score?.coverage)}</Metric>
          <Metric label="Confidence">{formatPercent(score?.evidenceConfidence)}</Metric>
          <Metric label="Score status">
            {score === undefined ? MISSING : SCORE_STATUS_LABELS[score.status]}
          </Metric>
          <Metric label="Score version">{score?.scoreVersion ?? MISSING}</Metric>
          <Metric label="Opportunity id">
            <span className="font-mono text-xs">{detail.opportunity.id}</span>
          </Metric>
        </dl>

        <section aria-label="Missing data" className="flex flex-col gap-1">
          <h3 className="text-xs font-medium text-muted-foreground uppercase">Missing data</h3>
          {score === undefined ? (
            <p className="text-sm text-muted-foreground">No persisted score data.</p>
          ) : score.missingData.length === 0 ? (
            <p className="text-sm text-muted-foreground">No missing data reported.</p>
          ) : (
            <ul className="flex flex-wrap gap-1">
              {score.missingData.map((item) => (
                <li key={item}>
                  <Badge variant="outline">{item}</Badge>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Dimension scores" className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground uppercase">Dimensions</h3>
          <DimensionList
            dimensions={ALL_DIMENSIONS}
            score={score}
            evidence={detail.evidence}
            onEvidence={onEvidence}
          />
        </section>
      </TabCard>
    </div>
  );
}

function CustomerTab({ detail }: { detail: OpportunityDetail }) {
  return (
    <TabCard title="Customer" description="Persisted audience information for this opportunity.">
      <section aria-label="Target markets" className="flex flex-col gap-1">
        <h3 className="text-xs font-medium text-muted-foreground uppercase">Target markets</h3>
        {detail.opportunity.targetMarkets.length === 0 ? (
          <p className="text-sm text-muted-foreground">No target markets recorded.</p>
        ) : (
          <ul className="flex flex-wrap gap-1">
            {detail.opportunity.targetMarkets.map((market) => (
              <li key={market}>
                <Badge variant="outline">{market}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
      <EmptyState
        title="No persisted customer data"
        description="Customer segments, scenarios, motivations, pain points and price sensitivity are not stored for this opportunity yet."
        className="border-0 px-0 py-4"
      />
    </TabCard>
  );
}

function MarketTab({
  detail,
  onEvidence,
}: {
  detail: OpportunityDetail;
  onEvidence: ((evidenceId: string) => void) | undefined;
}) {
  return (
    <TabCard title="Market" description="Demand and growth signals backed by persisted evidence.">
      <DimensionList
        dimensions={['demand', 'growth']}
        score={detail.score}
        evidence={detail.evidence}
        onEvidence={onEvidence}
      />
      <EmptyState
        title="No persisted market data"
        description="Search volume, listing counts, sales, revenue and seasonality are not stored for this opportunity yet."
        className="border-0 px-0 py-4"
      />
    </TabCard>
  );
}

function CompetitionTab({
  detail,
  onEvidence,
}: {
  detail: OpportunityDetail;
  onEvidence: ((evidenceId: string) => void) | undefined;
}) {
  return (
    <TabCard
      title="Competition"
      description="The persisted competition score and its evidence links."
    >
      <DimensionList
        dimensions={['competition']}
        score={detail.score}
        evidence={detail.evidence}
        onEvidence={onEvidence}
      />
      <EmptyState
        title="No persisted competition data"
        description="Price distribution, leading listings and sellers, concentration and differentiation space are not stored for this opportunity yet."
        className="border-0 px-0 py-4"
      />
    </TabCard>
  );
}

function ProfitabilityTab({
  detail,
  onEvidence,
}: {
  detail: OpportunityDetail;
  onEvidence: ((evidenceId: string) => void) | undefined;
}) {
  return (
    <TabCard
      title="Profitability"
      description="The persisted profitability score and a link to the profit calculator."
    >
      <DimensionList
        dimensions={['profitability']}
        score={detail.score}
        evidence={detail.evidence}
        onEvidence={onEvidence}
      />
      <EmptyState
        title="No persisted profitability data"
        description="Cost structure, margin and break-even figures are not stored for this opportunity yet."
        className="border-0 px-0 py-4"
      />
      <a
        href="#/profit"
        className="w-fit text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        Open profit calculator
      </a>
    </TabCard>
  );
}

function EntryStrategyTab({
  detail,
  onEvidence,
}: {
  detail: OpportunityDetail;
  onEvidence: ((evidenceId: string) => void) | undefined;
}) {
  return (
    <TabCard
      title="Entry Strategy"
      description="Entry feasibility backed by persisted evidence, plus the next research step."
    >
      <DimensionList
        dimensions={['entryFeasibility']}
        score={detail.score}
        evidence={detail.evidence}
        onEvidence={onEvidence}
      />
      <EmptyState
        title="No persisted entry strategy data"
        description="Product concept, differentiation, sourcing, pricing, listing, marketing, risks and action plan are not stored for this opportunity yet."
        className="border-0 px-0 py-4"
      />
      <a
        href="#/research/new"
        className="w-fit text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        Plan a research run
      </a>
    </TabCard>
  );
}

export interface OpportunityTabsProps {
  detail: OpportunityDetail;
  /** Opens the evidence drawer for a persisted evidence id. */
  onEvidence?: ((evidenceId: string) => void) | undefined;
}

/**
 * Six-tab opportunity detail (§15.5).
 *
 * Every tab renders only what `opportunities.get` returns: the opportunity, its
 * score dimensions and evidence links. Sections whose data is not persisted
 * show an explicit “No persisted … data” state instead of fabricated metrics.
 */
export function OpportunityTabs({ detail, onEvidence }: OpportunityTabsProps) {
  return (
    <Tabs defaultValue="overview" className="gap-4">
      <TabsList variant="line" aria-label="Opportunity detail tabs">
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="customer">Customer</TabsTrigger>
        <TabsTrigger value="market">Market</TabsTrigger>
        <TabsTrigger value="competition">Competition</TabsTrigger>
        <TabsTrigger value="profitability">Profitability</TabsTrigger>
        <TabsTrigger value="entry-strategy">Entry Strategy</TabsTrigger>
      </TabsList>

      <TabsContent value="overview">
        <OverviewTab detail={detail} onEvidence={onEvidence} />
      </TabsContent>
      <TabsContent value="customer">
        <CustomerTab detail={detail} />
      </TabsContent>
      <TabsContent value="market">
        <MarketTab detail={detail} onEvidence={onEvidence} />
      </TabsContent>
      <TabsContent value="competition">
        <CompetitionTab detail={detail} onEvidence={onEvidence} />
      </TabsContent>
      <TabsContent value="profitability">
        <ProfitabilityTab detail={detail} onEvidence={onEvidence} />
      </TabsContent>
      <TabsContent value="entry-strategy">
        <EntryStrategyTab detail={detail} onEvidence={onEvidence} />
      </TabsContent>
    </Tabs>
  );
}
