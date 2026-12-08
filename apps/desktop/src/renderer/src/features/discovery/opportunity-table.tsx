import { Badge } from '@product-intelligence/ui/components/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@product-intelligence/ui/components/table';
import type {
  Opportunity,
  OpportunityDimensions,
  OpportunityScore,
} from '@product-intelligence/contracts';

import { EmptyState } from '../../components/empty-state';

const INSUFFICIENT_DATA = '数据不足';

const DIMENSION_COLUMNS: readonly {
  key: keyof OpportunityDimensions;
  label: string;
}[] = [
  { key: 'demand', label: '需求' },
  { key: 'growth', label: '增长' },
  { key: 'competition', label: '竞争' },
  { key: 'profitability', label: '利润' },
];

export interface OpportunityTableProps {
  opportunities: readonly Opportunity[];
  /** Latest persisted scores, keyed by opportunity id. */
  scoreByOpportunityId?: Readonly<Record<string, OpportunityScore | undefined>> | undefined;
  selectedId?: string | undefined;
  onSelect?: ((opportunity: Opportunity) => void) | undefined;
  emptyTitle?: string | undefined;
  emptyDescription?: string | undefined;
}

/** A score cell, or the explicit missing-data marker; never a zero stand-in. */
export function formatScoreValue(
  score: number | undefined,
  status: OpportunityScore['status'] | undefined,
): string {
  if (status === 'insufficient_data' || score === undefined) {
    return INSUFFICIENT_DATA;
  }
  return `${Math.round(score)}`;
}

export function formatConfidenceValue(confidence: number | undefined): string {
  if (confidence === undefined || !Number.isFinite(confidence) || confidence < 0) {
    return INSUFFICIENT_DATA;
  }
  const percent = confidence <= 1 ? confidence * 100 : confidence;
  return `${Math.round(percent)}%`;
}

function ScoreBadge({ value, label }: { value: string; label: string }) {
  const missing = value === INSUFFICIENT_DATA;
  return (
    <Badge variant={missing ? 'outline' : 'secondary'} title={`${label}: ${value}`}>
      {value}
    </Badge>
  );
}

function OpportunityName({ opportunity }: { opportunity: Opportunity }) {
  return (
    <div className="flex max-w-xs flex-col gap-0.5 whitespace-normal">
      <span className="font-medium text-foreground">{opportunity.name}</span>
      {opportunity.description === undefined || opportunity.description === '' ? null : (
        <span className="line-clamp-2 text-xs text-muted-foreground">
          {opportunity.description}
        </span>
      )}
    </div>
  );
}

function PlatformList({ platforms }: { platforms: readonly string[] }) {
  if (platforms.length === 0) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <span className="flex flex-wrap gap-1">
      {platforms.map((platform) => (
        <Badge key={platform} variant="outline">
          {platform}
        </Badge>
      ))}
    </span>
  );
}

function OpportunityRow({
  opportunity,
  score,
  selected,
  onSelect,
}: {
  opportunity: Opportunity;
  score: OpportunityScore | undefined;
  selected: boolean;
  onSelect: ((opportunity: Opportunity) => void) | undefined;
}) {
  const status = score?.status;
  const confidence =
    status === 'insufficient_data'
      ? undefined
      : (score?.evidenceConfidence ?? opportunity.confidence);

  const select = (): void => {
    onSelect?.(opportunity);
  };

  return (
    <TableRow
      data-selected={selected ? 'true' : undefined}
      tabIndex={onSelect === undefined ? undefined : 0}
      aria-label={onSelect === undefined ? undefined : `Open ${opportunity.name}`}
      className={onSelect === undefined ? undefined : 'cursor-pointer'}
      onClick={onSelect === undefined ? undefined : select}
      onKeyDown={
        onSelect === undefined
          ? undefined
          : (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                select();
              }
            }
      }
    >
      <TableCell>
        <OpportunityName opportunity={opportunity} />
      </TableCell>
      <TableCell>
        <PlatformList platforms={opportunity.platforms} />
      </TableCell>
      {DIMENSION_COLUMNS.map((column) => (
        <TableCell key={column.key}>
          <ScoreBadge
            label={column.label}
            value={formatScoreValue(score?.dimensions[column.key], status)}
          />
        </TableCell>
      ))}
      <TableCell>
        <ScoreBadge label="可信度" value={formatConfidenceValue(confidence)} />
      </TableCell>
    </TableRow>
  );
}

/**
 * Opportunity exploration table (§15.4).
 *
 * Columns are exactly the six dimensions plus confidence. Scores come from the
 * persisted `OpportunityScore` supplied by the caller; when a dimension was not
 * measured the cell says 数据不足 — it never renders an invented zero. The
 * component is presentational so list and detail queries stay in the route.
 */
export function OpportunityTable({
  opportunities,
  scoreByOpportunityId,
  selectedId,
  onSelect,
  emptyTitle = 'No opportunities yet',
  emptyDescription,
}: OpportunityTableProps) {
  return (
    <Table aria-label="Opportunities">
      <TableHeader>
        <TableRow>
          <TableHead scope="col">商品机会</TableHead>
          <TableHead scope="col">平台</TableHead>
          {DIMENSION_COLUMNS.map((column) => (
            <TableHead key={column.key} scope="col">
              {column.label}
            </TableHead>
          ))}
          <TableHead scope="col">可信度</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {opportunities.length === 0 ? (
          <TableRow>
            <TableCell colSpan={7} className="p-0">
              <EmptyState
                title={emptyTitle}
                {...(emptyDescription === undefined ? {} : { description: emptyDescription })}
                className="border-0"
              />
            </TableCell>
          </TableRow>
        ) : (
          opportunities.map((opportunity) => (
            <OpportunityRow
              key={opportunity.id}
              opportunity={opportunity}
              score={scoreByOpportunityId?.[opportunity.id]}
              selected={selectedId === opportunity.id}
              onSelect={onSelect}
            />
          ))
        )}
      </TableBody>
    </Table>
  );
}
