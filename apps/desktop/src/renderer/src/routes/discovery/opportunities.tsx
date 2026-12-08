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
import { useT } from '../../i18n';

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

function errorMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error && error.message !== '' ? error.message : fallback;
  return redactFailureReason(raw) ?? fallback;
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
  const t = useT();
  const { data, error, isLoading } = useIpcQuery('opportunities.get', { id: opportunityId });

  useEffect(() => {
    if (data !== undefined) {
      onDetailLoaded(data);
    }
  }, [data, onDetailLoaded]);

  const code = errorCode(error);

  return (
    <section
      aria-label={t('discovery.opportunities.detail.aria')}
      className="flex flex-col gap-4 rounded-xl border border-border p-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            {data?.opportunity.name ?? t('discovery.opportunities.detail.title')}
          </h2>
          <p className="font-mono text-xs text-muted-foreground">{opportunityId}</p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('discovery.opportunities.detail.close')}
          onClick={onClose}
        >
          <X />
        </Button>
      </header>

      {isLoading && data === undefined ? (
        <EmptyState title={t('discovery.opportunities.loadingDetail')} />
      ) : null}

      {error !== null && error !== undefined ? (
        <div className="flex flex-col gap-2">
          {code === undefined ? null : <Badge variant="destructive">{code}</Badge>}
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>
              {code === 'NOT_IMPLEMENTED'
                ? t('discovery.opportunities.error.detailNotImplemented')
                : t('discovery.opportunities.error.detailTitle')}
            </AlertTitle>
            <AlertDescription>
              {errorMessage(error, t('discovery.opportunities.error.generic'))}
            </AlertDescription>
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
  const t = useT();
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
        title={t('discovery.opportunities.title')}
        description={t('discovery.opportunities.description')}
        actions={code === undefined ? null : <Badge variant="destructive">{code}</Badge>}
      />

      {listQuery.error !== null && listQuery.error !== undefined ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>
            {code === 'NOT_IMPLEMENTED'
              ? t('discovery.opportunities.error.listNotImplemented')
              : t('discovery.opportunities.error.listTitle')}
          </AlertTitle>
          <AlertDescription>
            <p>{errorMessage(listQuery.error, t('discovery.opportunities.error.generic'))}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                void listQuery.refetch();
              }}
            >
              {t('discovery.opportunities.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : listQuery.isLoading && listQuery.data === undefined ? (
        <EmptyState title={t('discovery.opportunities.loading')} />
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
                  emptyTitle: t('discovery.opportunities.empty.filteredTitle'),
                  emptyDescription: t('discovery.opportunities.empty.filteredDescription'),
                }
              : {
                  emptyDescription: t('discovery.opportunities.empty.description'),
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
