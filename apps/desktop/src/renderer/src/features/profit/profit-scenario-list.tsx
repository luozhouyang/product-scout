import type { ProfitScenario } from '@product-intelligence/contracts';
import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import { Button } from '@product-intelligence/ui/components/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@product-intelligence/ui/components/table';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useState } from 'react';

import { EmptyState } from '../../components/empty-state';
import { redactFailureReason } from '../../components/task-diagnostics';
import { useIpcQuery } from '../../hooks/use-ipc-query';
import { useT } from '../../i18n';
import { invokeIpc } from '../../lib/ipc';
import { describeActionError, type ActionError } from './profit-errors';
import { formatMoney, formatPercent } from './profit-simulation-table';

export function formatCreatedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export interface ProfitScenarioListProps {
  /** Called with the persisted scenario when the user loads one. */
  onLoad: (scenario: ProfitScenario) => void;
}

/**
 * Saved scenarios for the profit calculator.
 *
 * The list and every figure in it come from `profit.listScenarios`;
 * deleting calls `profit.deleteScenario` and then refetches the list. The
 * renderer never derives a scenario or its margins locally.
 */
export function ProfitScenarioList({ onLoad }: ProfitScenarioListProps) {
  const t = useT();
  const { data, error, isLoading, refetch } = useIpcQuery('profit.listScenarios', {
    limit: 50,
  });
  const [pendingDeleteId, setPendingDeleteId] = useState<string | undefined>(undefined);
  const [deletingId, setDeletingId] = useState<string | undefined>(undefined);
  const [deleteError, setDeleteError] = useState<ActionError | undefined>(undefined);
  const [deletedScenarioName, setDeletedScenarioName] = useState<string | undefined>(undefined);

  const scenarios = data ?? [];
  const listError =
    error === null || error === undefined
      ? undefined
      : (redactFailureReason(error.message) ?? t('profit.error.listFailed'));

  const deleteScenario = (scenario: ProfitScenario): void => {
    setDeletingId(scenario.id);
    setDeleteError(undefined);
    setDeletedScenarioName(undefined);
    void (async () => {
      try {
        await invokeIpc('profit.deleteScenario', { id: scenario.id });
        setPendingDeleteId(undefined);
        setDeletedScenarioName(scenario.name);
        await refetch();
      } catch (caught) {
        setDeleteError(describeActionError(caught, t('profit.error.deleteFailed')));
      } finally {
        setDeletingId(undefined);
      }
    })();
  };

  return (
    <section aria-label={t('profit.scenarios.ariaLabel')} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">{t('profit.scenarios.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('profit.scenarios.description')}</p>
      </div>

      {isLoading && data === undefined ? (
        <EmptyState title={t('profit.scenarios.loading')} />
      ) : listError !== undefined ? (
        <EmptyState title={t('profit.scenarios.error.title')} description={listError} />
      ) : scenarios.length === 0 ? (
        <EmptyState
          title={t('profit.scenarios.empty.title')}
          description={t('profit.scenarios.empty.description')}
        />
      ) : (
        <Table aria-label={t('profit.scenarios.ariaLabel')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('profit.scenarios.name')}</TableHead>
              <TableHead>{t('profit.scenarios.createdAt')}</TableHead>
              <TableHead>{t('profit.scenarios.netMargin')}</TableHead>
              <TableHead>{t('profit.scenarios.netProfit')}</TableHead>
              <TableHead>{t('profit.scenarios.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {scenarios.map((scenario) => {
              const currency = scenario.input.costs.currency;
              const confirming = pendingDeleteId === scenario.id;
              const deleting = deletingId === scenario.id;

              return (
                <TableRow key={scenario.id}>
                  <TableCell className="font-medium">{scenario.name}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatCreatedAt(scenario.createdAt)}
                  </TableCell>
                  <TableCell>{formatPercent(scenario.result.netMargin)}</TableCell>
                  <TableCell>{formatMoney(scenario.result.netProfit, currency)}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={t('profit.scenarios.loadAria', { name: scenario.name })}
                        onClick={() => onLoad(scenario)}
                      >
                        {t('profit.scenarios.load')}
                      </Button>
                      {confirming ? (
                        <>
                          <span className="text-sm text-muted-foreground">
                            {t('profit.scenarios.confirmPrompt', { name: scenario.name })}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={deleting}
                            onClick={() => deleteScenario(scenario)}
                          >
                            {deleting
                              ? t('profit.scenarios.deleting')
                              : t('profit.scenarios.confirm')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={deleting}
                            onClick={() => setPendingDeleteId(undefined)}
                          >
                            {t('profit.scenarios.cancel')}
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          aria-label={t('profit.scenarios.deleteAria', { name: scenario.name })}
                          onClick={() => {
                            setPendingDeleteId(scenario.id);
                            setDeleteError(undefined);
                            setDeletedScenarioName(undefined);
                          }}
                        >
                          {t('profit.scenarios.delete')}
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {deleteError === undefined ? null : (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>{t('profit.scenarios.deleteError.title')}</AlertTitle>
          <AlertDescription>{deleteError.message}</AlertDescription>
        </Alert>
      )}

      {deletedScenarioName === undefined ? null : (
        <Alert>
          <CircleCheck />
          <AlertTitle>{t('profit.scenarios.deleted.title')}</AlertTitle>
          <AlertDescription>
            {t('profit.scenarios.deleted.description', { name: deletedScenarioName })}
          </AlertDescription>
        </Alert>
      )}
    </section>
  );
}
