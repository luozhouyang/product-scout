import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import { Badge } from '@product-intelligence/ui/components/badge';
import { Button } from '@product-intelligence/ui/components/button';
import type {
  Opportunity,
  OpportunityDetail,
  OpportunityScore,
} from '@product-intelligence/contracts';
import { CircleAlert, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { EmptyState } from '../../components/empty-state';
import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { redactFailureReason } from '../../components/task-diagnostics';
import {
  OpportunityFilters,
  applyOpportunityFilters,
  isFilterActive,
  type OpportunityFilterValues,
} from '../../features/discovery/opportunity-filters';
import { OpportunityTable } from '../../features/discovery/opportunity-table';
import { OpportunityTabs } from '../../features/discovery/opportunity-tabs';
import { EvidenceDrawer } from '../../features/evidence/evidence-drawer';
import { useIpcQuery } from '../../hooks/use-ipc-query';

const EMPTY_OPPORTUNITIES: readonly Opportunity[] = [];

const INITIAL_FILTERS: OpportunityFilterValues = {
  platform: 'all',
  confidence: 'all',
  status: 'all',
  minScore: '',
  maxScore: '',
};

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' && code !== '' ? code : undefined;
  }
  return undefined;
}

function errorMessage(error: unknown): string {
  const raw =
    error instanceof Error && error.message !== ''
      ? error.message
      : 'The opportunity request could not be completed.';
  return redactFailureReason(raw) ?? 'The opportunity request could not be completed.';
}

function OpportunityDetailPanel({
  opportunityId,
  onClose,
  onEvidence,
  onDetailLoaded,
}: {
  opportunityId: string;
  onClose: () => void;
  onEvidence: (evidenceId: string) => void;
  onDetailLoaded: (detail: OpportunityDetail) => void;
}) {
  const { data, error, isLoading } = useIpcQuery('opportunities.get', { id: opportunityId });

  useEffect(() => {
    if (data !== undefined) {
      onDetailLoaded(data);
    }
  }, [data, onDetailLoaded]);

  const code = errorCode(error);

  return (
    <section
      aria-label="Opportunity detail"
      className="flex flex-col gap-4 rounded-xl border border-border p-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            {data?.opportunity.name ?? 'Opportunity detail'}
          </h2>
          <p className="font-mono text-xs text-muted-foreground">{opportunityId}</p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close detail" onClick={onClose}>
          <X />
        </Button>
      </header>

      {isLoading && data === undefined ? <EmptyState title="Loading opportunity detail…" /> : null}

      {error !== null && error !== undefined ? (
        <div className="flex flex-col gap-2">
          {code === undefined ? null : <Badge variant="destructive">{code}</Badge>}
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>
              {code === 'NOT_IMPLEMENTED'
                ? 'Opportunity detail is not available yet'
                : 'Could not load opportunity detail'}
            </AlertTitle>
            <AlertDescription>{errorMessage(error)}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      {data === undefined ? null : <OpportunityTabs detail={data} onEvidence={onEvidence} />}
    </section>
  );
}

/**
 * Opportunity Explorer (§15.4–15.5).
 *
 * The list comes from `opportunities.list`; selecting a row mounts an inline
 * detail panel backed by `opportunities.get` without changing routes. Details
 * only ever render persisted fields, and every score/evidence link opens the
 * evidence drawer backed by `evidence.get`. Missing/error states stay explicit.
 */
export function OpportunityExplorerPage() {
  const listQuery = useIpcQuery('opportunities.list', { limit: 50 });
  const [filters, setFilters] = useState<OpportunityFilterValues>(INITIAL_FILTERS);
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [evidenceId, setEvidenceId] = useState<string | undefined>(undefined);
  const [scores, setScores] = useState<Readonly<Record<string, OpportunityScore | undefined>>>({});

  const opportunities = listQuery.data ?? EMPTY_OPPORTUNITIES;
  const visible = useMemo(
    () => applyOpportunityFilters(opportunities, filters),
    [opportunities, filters],
  );
  const filtered = isFilterActive(filters);
  const code = errorCode(listQuery.error);

  const handleDetailLoaded = useCallback((detail: OpportunityDetail) => {
    const score = detail.score;
    if (score === undefined) {
      return;
    }
    setScores((current) =>
      current[detail.opportunity.id] === undefined
        ? { ...current, [detail.opportunity.id]: score }
        : current,
    );
  }, []);

  return (
    <PageShell>
      <PageHeader
        title="Opportunity Explorer"
        description="Search, filter and score product opportunities backed by collected evidence."
        actions={code === undefined ? null : <Badge variant="destructive">{code}</Badge>}
      />

      {listQuery.error !== null && listQuery.error !== undefined ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>
            {code === 'NOT_IMPLEMENTED'
              ? 'Opportunity data is not available yet'
              : 'Could not load opportunities'}
          </AlertTitle>
          <AlertDescription>
            <p>{errorMessage(listQuery.error)}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                void listQuery.refetch();
              }}
            >
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      ) : listQuery.isLoading && listQuery.data === undefined ? (
        <EmptyState title="Loading opportunities…" />
      ) : (
        <>
          {opportunities.length === 0 ? null : (
            <OpportunityFilters
              opportunities={opportunities}
              filters={filters}
              onFiltersChange={setFilters}
            />
          )}

          <OpportunityTable
            opportunities={visible}
            scoreByOpportunityId={scores}
            selectedId={selectedId}
            onSelect={(opportunity) => {
              setSelectedId(opportunity.id);
            }}
            {...(filtered
              ? {
                  emptyTitle: 'No opportunities match these filters',
                  emptyDescription: 'Adjust the platform, confidence, status or score range.',
                }
              : {
                  emptyDescription:
                    'Opportunities appear here after a research run persists scored results.',
                })}
          />
        </>
      )}

      {selectedId === undefined ? null : (
        <OpportunityDetailPanel
          opportunityId={selectedId}
          onClose={() => {
            setSelectedId(undefined);
          }}
          onEvidence={setEvidenceId}
          onDetailLoaded={handleDetailLoaded}
        />
      )}

      <EvidenceDrawer
        open={evidenceId !== undefined}
        evidenceId={evidenceId}
        onOpenChange={(open) => {
          if (!open) {
            setEvidenceId(undefined);
          }
        }}
      />
    </PageShell>
  );
}
