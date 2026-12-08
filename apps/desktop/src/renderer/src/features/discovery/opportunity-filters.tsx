import { Button } from '@product-intelligence/ui/components/button';
import { Input } from '@product-intelligence/ui/components/input';
import { Label } from '@product-intelligence/ui/components/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@product-intelligence/ui/components/select';
import type { Opportunity } from '@product-intelligence/contracts';

export type ConfidenceBucket = 'all' | 'high' | 'medium' | 'low';

export interface OpportunityFilterValues {
  /** `all` or an exact platform name. */
  platform: string;
  confidence: ConfidenceBucket;
  /** `all` or an exact opportunity status. */
  status: string;
  /** Raw input value; an empty string means the bound is disabled. */
  minScore: string;
  /** Raw input value; an empty string means the bound is disabled. */
  maxScore: string;
}

export const DEFAULT_OPPORTUNITY_FILTERS: OpportunityFilterValues = {
  platform: 'all',
  confidence: 'all',
  status: 'all',
  minScore: '',
  maxScore: '',
};

const CONFIDENCE_ITEMS = [
  { label: 'All confidence levels', value: 'all' },
  { label: 'High (≥ 70%)', value: 'high' },
  { label: 'Medium (40–69%)', value: 'medium' },
  { label: 'Low (< 40%)', value: 'low' },
] as const;

/** Unique platforms in list order, so the filter mirrors what is displayed. */
export function platformFilterOptions(opportunities: readonly Opportunity[]): string[] {
  const seen = new Set<string>();
  const options: string[] = [];
  for (const opportunity of opportunities) {
    for (const platform of opportunity.platforms) {
      if (!seen.has(platform)) {
        seen.add(platform);
        options.push(platform);
      }
    }
  }
  return options;
}

/** Unique opportunity statuses in list order. */
export function statusFilterOptions(opportunities: readonly Opportunity[]): string[] {
  const seen = new Set<string>();
  const options: string[] = [];
  for (const opportunity of opportunities) {
    if (!seen.has(opportunity.status)) {
      seen.add(opportunity.status);
      options.push(opportunity.status);
    }
  }
  return options;
}

function parseScoreBound(value: string): number | undefined {
  const trimmed = value.trim();
  if (trimmed === '') {
    return undefined;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return undefined;
  }
  return Math.min(100, Math.max(0, parsed));
}

function matchesConfidence(confidence: number | undefined, bucket: ConfidenceBucket): boolean {
  if (bucket === 'all') {
    return true;
  }
  // Missing confidence is never guessed into a bucket.
  if (confidence === undefined) {
    return false;
  }
  if (bucket === 'high') {
    return confidence >= 0.7;
  }
  if (bucket === 'medium') {
    return confidence >= 0.4 && confidence < 0.7;
  }
  return confidence < 0.4;
}

/**
 * Client-side list filters. The IPC list input only accepts a single minimum
 * score, so confidence, status, platform and the range are all evaluated
 * locally against the rows that were actually returned. Rows missing the
 * metric a filter targets are excluded rather than treated as zero.
 */
export function applyOpportunityFilters(
  opportunities: readonly Opportunity[],
  filters: OpportunityFilterValues,
): Opportunity[] {
  const minScore = parseScoreBound(filters.minScore);
  const maxScore = parseScoreBound(filters.maxScore);

  return opportunities.filter((opportunity) => {
    if (filters.platform !== 'all' && !opportunity.platforms.includes(filters.platform)) {
      return false;
    }
    if (filters.status !== 'all' && opportunity.status !== filters.status) {
      return false;
    }
    if (!matchesConfidence(opportunity.confidence, filters.confidence)) {
      return false;
    }
    if (minScore !== undefined || maxScore !== undefined) {
      if (opportunity.score === undefined) {
        return false;
      }
      if (minScore !== undefined && opportunity.score < minScore) {
        return false;
      }
      if (maxScore !== undefined && opportunity.score > maxScore) {
        return false;
      }
    }
    return true;
  });
}

export function isFilterActive(filters: OpportunityFilterValues): boolean {
  return (
    filters.platform !== 'all' ||
    filters.confidence !== 'all' ||
    filters.status !== 'all' ||
    filters.minScore.trim() !== '' ||
    filters.maxScore.trim() !== ''
  );
}

export interface OpportunityFiltersProps {
  opportunities: readonly Opportunity[];
  filters: OpportunityFilterValues;
  onFiltersChange: (filters: OpportunityFilterValues) => void;
}

/**
 * Opportunity list filters (§15.4): platform, confidence, status and score
 * range. Every control is labelled and every change is reported as a complete
 * filter object so the route owns the single source of truth.
 */
export function OpportunityFilters({
  opportunities,
  filters,
  onFiltersChange,
}: OpportunityFiltersProps) {
  const platforms = platformFilterOptions(opportunities);
  const statuses = statusFilterOptions(opportunities);
  const platformItems = [
    { label: 'All platforms', value: 'all' },
    ...platforms.map((platform) => ({ label: platform, value: platform })),
  ];
  const statusItems = [
    { label: 'All statuses', value: 'all' },
    ...statuses.map((status) => ({ label: status, value: status })),
  ];

  const update = (patch: Partial<OpportunityFilterValues>): void => {
    onFiltersChange({ ...filters, ...patch });
  };

  return (
    <section
      aria-label="Opportunity filters"
      className="flex flex-wrap items-end gap-3 rounded-lg border border-border p-3"
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor="opportunity-platform-filter">Platform</Label>
        <Select
          items={platformItems}
          value={filters.platform}
          onValueChange={(value) => {
            update({ platform: value ?? 'all' });
          }}
        >
          <SelectTrigger id="opportunity-platform-filter" aria-label="Platform" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {platformItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="opportunity-confidence-filter">Confidence</Label>
        <Select
          items={[...CONFIDENCE_ITEMS]}
          value={filters.confidence}
          onValueChange={(value) => {
            update({ confidence: (value as ConfidenceBucket | null) ?? 'all' });
          }}
        >
          <SelectTrigger id="opportunity-confidence-filter" aria-label="Confidence" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CONFIDENCE_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="opportunity-status-filter">Status</Label>
        <Select
          items={statusItems}
          value={filters.status}
          onValueChange={(value) => {
            update({ status: value ?? 'all' });
          }}
        >
          <SelectTrigger id="opportunity-status-filter" aria-label="Status" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {statusItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="opportunity-min-score">Minimum score</Label>
        <Input
          id="opportunity-min-score"
          aria-label="Minimum score"
          type="number"
          min={0}
          max={100}
          value={filters.minScore}
          placeholder="0"
          className="w-28"
          onChange={(event) => {
            update({ minScore: event.currentTarget.value });
          }}
        />
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="opportunity-max-score">Maximum score</Label>
        <Input
          id="opportunity-max-score"
          aria-label="Maximum score"
          type="number"
          min={0}
          max={100}
          value={filters.maxScore}
          placeholder="100"
          className="w-28"
          onChange={(event) => {
            update({ maxScore: event.currentTarget.value });
          }}
        />
      </div>

      <Button
        variant="ghost"
        size="sm"
        disabled={!isFilterActive(filters)}
        onClick={() => {
          onFiltersChange({ ...DEFAULT_OPPORTUNITY_FILTERS });
        }}
      >
        Clear filters
      </Button>
    </section>
  );
}
