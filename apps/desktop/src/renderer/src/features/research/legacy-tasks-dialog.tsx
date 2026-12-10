import type { ResearchTask } from '@product-scout/contracts';
import { Badge } from '@product-scout/ui/components/badge';
import { Button } from '@product-scout/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@product-scout/ui/components/dialog';
import { cn } from '@product-scout/ui/lib/utils';
import { useState } from 'react';

import { EmptyState } from '../../components/empty-state';
import { useIpcQuery } from '../../hooks/use-ipc-query';
import { useT } from '../../i18n';
import { TaskMonitor, taskStatusLabel } from './task-monitor';

export interface LegacyTasksDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function errorMessage(error: unknown, fallback: string): string {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === 'string' && message.length > 0 ? message : fallback;
}

function formatCreatedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function monitorTask(task: ResearchTask) {
  return {
    id: task.id,
    status: task.status,
    sources: task.platforms,
    ...(task.startedAt === undefined || task.completedAt === undefined
      ? {}
      : {
          durationMs: Math.max(0, Date.parse(task.completedAt) - Date.parse(task.startedAt)),
        }),
  };
}

/**
 * Read-only list of the pre-agent collection tasks. It stays out of the
 * conversation rail: the dialog is the only entry point, and it never mutates
 * a task.
 */
export function LegacyTasksDialog({ open, onOpenChange }: LegacyTasksDialogProps) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('research.legacy.title')}</DialogTitle>
          <DialogDescription>{t('research.legacy.description')}</DialogDescription>
        </DialogHeader>
        {open ? <LegacyTasksContent /> : null}
      </DialogContent>
    </Dialog>
  );
}

function LegacyTasksContent() {
  const t = useT();
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const listQuery = useIpcQuery('research.list', { limit: 20 });
  const detailQuery = useIpcQuery(
    'research.get',
    { id: selectedId ?? '' },
    { enabled: selectedId !== undefined, retry: false },
  );
  const tasks = listQuery.data ?? [];

  return (
    <div className="grid min-h-64 gap-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
      <section className="flex flex-col gap-2" aria-label={t('research.legacy.title')}>
        {listQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">{t('research.legacy.loading')}</p>
        ) : listQuery.error !== null ? (
          <EmptyState
            title={t('research.legacy.unavailable')}
            description={errorMessage(listQuery.error, t('research.rail.unavailable.fallback'))}
          />
        ) : tasks.length === 0 ? (
          <EmptyState
            title={t('research.legacy.empty.title')}
            description={t('research.legacy.empty.description')}
          />
        ) : (
          <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
            {tasks.map((task) => (
              <li key={task.id}>
                <Button
                  type="button"
                  variant={task.id === selectedId ? 'secondary' : 'ghost'}
                  size="sm"
                  className={cn('h-auto w-full flex-col items-start gap-1 py-2 text-left')}
                  aria-pressed={task.id === selectedId}
                  onClick={() => {
                    setSelectedId(task.id);
                  }}
                >
                  <span className="w-full truncate text-sm font-medium">{task.name}</span>
                  <span className="flex w-full items-center gap-1 text-xs text-muted-foreground">
                    <Badge variant="outline">{taskStatusLabel(task.status, t)}</Badge>
                    <span className="truncate">{formatCreatedAt(task.createdAt)}</span>
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="min-w-0" aria-label={t('research.legacy.select.title')}>
        {selectedId === undefined ? (
          <EmptyState
            title={t('research.legacy.select.title')}
            description={t('research.legacy.select.description')}
          />
        ) : detailQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">{t('research.legacy.detail.loading')}</p>
        ) : detailQuery.error !== null || detailQuery.data === undefined ? (
          <EmptyState
            title={t('research.legacy.detail.unavailable')}
            description={t('research.legacy.goal', {
              goal: tasks.find((task) => task.id === selectedId)?.input.goal ?? selectedId,
            })}
          />
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h3 className="truncate text-sm font-medium text-foreground">
                {detailQuery.data.name}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t('research.legacy.goal', { goal: detailQuery.data.input.goal })}
              </p>
              <p className="text-xs text-muted-foreground">
                {t('research.legacy.createdAt', {
                  date: formatCreatedAt(detailQuery.data.createdAt),
                })}
              </p>
            </div>
            <TaskMonitor task={monitorTask(detailQuery.data)} />
          </div>
        )}
      </section>
    </div>
  );
}
