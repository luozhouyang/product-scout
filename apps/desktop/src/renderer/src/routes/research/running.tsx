import type { ResearchTask } from '@product-scout/contracts';
import { Alert, AlertDescription, AlertTitle } from '@product-scout/ui/components/alert';
import { Button } from '@product-scout/ui/components/button';
import { Input } from '@product-scout/ui/components/input';
import { CircleAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { useIpcQuery } from '../../hooks/use-ipc-query';
import { EmptyState } from '../../components/empty-state';
import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { TaskDiagnostics, type TaskDiagnosticsData } from '../../components/task-diagnostics';
import { AgentChat } from '../../features/agent/agent-chat';
import { toAgentUiMessages } from '../../features/agent/session-messages';
import { TaskMonitor, type TaskMonitorTask } from '../../features/research/task-monitor';
import { useT } from '../../i18n';
import { invokeIpc } from '../../lib/ipc';

/**
 * Reads an explicit task id from the hash query, e.g.
 * `#/research/running?taskId=task-1`.
 */
export function readResearchTaskId(hash: string): string | undefined {
  const query = hash.split('?')[1] ?? '';
  const params = new URLSearchParams(query);
  const id = params.get('taskId') ?? params.get('id');
  return id === null || id.length === 0 ? undefined : id;
}

/** Reads the agent session id from the hash query (`?sessionId=…`). */
export function readResearchSessionId(hash: string): string | undefined {
  const query = hash.split('?')[1] ?? '';
  const params = new URLSearchParams(query);
  const id = params.get('sessionId') ?? params.get('session');
  return id === null || id.length === 0 ? undefined : id;
}

function errorCodeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && code.length > 0 ? code : undefined;
}

interface ActionError {
  code?: string;
  message: string;
}

function toActionError(error: unknown, fallback: string): ActionError {
  const record =
    typeof error === 'object' && error !== null
      ? (error as { code?: unknown; message?: unknown })
      : undefined;
  const code = typeof record?.code === 'string' && record.code.length > 0 ? record.code : undefined;
  const message =
    typeof record?.message === 'string' && record.message.length > 0 ? record.message : fallback;
  return { ...(code === undefined ? {} : { code }), message };
}

function taskDurationMs(task: {
  startedAt?: string | undefined;
  completedAt?: string | undefined;
}): number | undefined {
  if (task.startedAt === undefined) {
    return undefined;
  }
  const started = Date.parse(task.startedAt);
  const ended = task.completedAt === undefined ? Date.now() : Date.parse(task.completedAt);
  if (!Number.isFinite(started) || !Number.isFinite(ended) || ended < started) {
    return undefined;
  }
  return ended - started;
}

/**
 * Running/detail route. It resolves a task id from the hash query or the most
 * recent research task, loads it through `research.get`, and renders every
 * available §18.3 field. The IPC contract does not expose step records yet, so
 * `TaskDiagnostics` shows its explicit empty-steps state rather than inventing
 * progress. If the service is unavailable the route says so honestly.
 */
export function RunningResearchPage() {
  const t = useT();
  const [taskNameOverride, setTaskNameOverride] = useState<string | undefined>(undefined);
  const [taskDeleted, setTaskDeleted] = useState(false);
  const hash = window.location.hash;
  const sessionId = readResearchSessionId(hash);
  const explicitId = readResearchTaskId(hash);

  // A session page follows the conversation; only an explicit task id should
  // pull in diagnostics, so the recent-task fallback is disabled there.
  const listQuery = useIpcQuery(
    'research.list',
    { limit: 20 },
    { enabled: sessionId === undefined && explicitId === undefined },
  );
  const fallbackTask =
    listQuery.data?.find((task) => task.status === 'running') ?? listQuery.data?.[0];
  const taskId = explicitId ?? (sessionId === undefined ? fallbackTask?.id : undefined);

  const detailQuery = useIpcQuery(
    'research.get',
    { id: taskId ?? '' },
    { enabled: taskId !== undefined, retry: false },
  );

  // Deep links and reloads hydrate the chat from the persisted conversation.
  // A missing session keeps the chat empty; `AgentChat` applies this once it
  // arrives, so a loading chat is never blocked behind an extra spinner.
  const sessionQuery = useIpcQuery(
    'agent.getSession',
    { sessionId: sessionId ?? '' },
    { enabled: sessionId !== undefined, retry: false },
  );

  // The composer's model picker needs the provider list before a run starts.
  const providersQuery = useIpcQuery('ai.listProviders');

  const taskActions = (task: ResearchTask) => (
    <ResearchTaskActions
      task={task}
      refetch={detailQuery.refetch}
      onRenamed={(name) => {
        setTaskNameOverride(name);
      }}
      onDeleted={() => {
        setTaskDeleted(true);
      }}
    />
  );

  if (sessionId !== undefined) {
    const detailErrorCode = errorCodeOf(detailQuery.error);
    // `useChat` resumes an in-flight run as soon as `AgentChat` mounts. On a
    // cold reload that would flip the chat to `submitted`/`streaming` and
    // create an assistant message before the persisted history arrives, so the
    // history-sync effect would never apply it. Gate the mount on the session
    // query: the chat must not exist without its history.
    if (sessionQuery.isLoading && sessionQuery.data === undefined) {
      return (
        <PageShell>
          <PageHeader
            title={t('research.running.session.title')}
            description={t('research.running.session.description')}
            eyebrow={t('research.running.session.eyebrow')}
          />
          <EmptyState
            title={t('research.running.session.loading.title')}
            description={t('research.running.session.loading.description')}
          />
        </PageShell>
      );
    }

    // A failed history load must not hide an active run: mount the chat without
    // history so its resume effect can still reconnect to a live stream, and
    // say honestly that the persisted conversation is unavailable.
    const historyUnavailable = sessionQuery.data === undefined && sessionQuery.error !== null;
    return (
      <PageShell>
        <PageHeader
          title={t('research.running.session.title')}
          description={t('research.running.session.description')}
          eyebrow={t('research.running.session.eyebrow')}
        />
        {historyUnavailable ? (
          <EmptyState
            title={t('research.running.session.historyUnavailable.title')}
            description={t('research.running.session.historyUnavailable.description')}
          />
        ) : null}
        <AgentChat
          key={sessionId}
          sessionId={sessionId}
          {...(sessionQuery.data === undefined
            ? {}
            : { initialMessages: toAgentUiMessages(sessionQuery.data.messages) })}
          providers={providersQuery.data}
        />
        {explicitId === undefined ? null : taskDeleted ? (
          <EmptyState
            title={t('research.running.delete.success.title')}
            description={t('research.running.delete.success.description')}
          />
        ) : detailQuery.isLoading ? (
          <EmptyState title={t('research.running.diagnostics.loading')} />
        ) : detailQuery.error !== null || detailQuery.data === undefined ? (
          <EmptyState
            title={t('research.running.diagnostics.unavailable.title')}
            description={
              detailErrorCode === undefined
                ? t('research.running.diagnostics.unavailable.fallback')
                : t('research.running.errorWithCode', { code: detailErrorCode })
            }
          />
        ) : (
          <div className="flex flex-col gap-4">
            {taskActions(detailQuery.data)}
            <TaskDiagnostics task={diagnosticsFor(detailQuery.data)} />
            <TaskMonitor task={monitorFor(detailQuery.data)} />
          </div>
        )}
      </PageShell>
    );
  }

  if (taskId === undefined) {
    const listErrorCode = errorCodeOf(listQuery.error);
    return (
      <PageShell>
        <PageHeader
          title={t('research.running.title')}
          description={t('research.running.description')}
        />
        <EmptyState
          title={
            listQuery.isLoading
              ? t('research.running.loadingTasks.title')
              : t('research.running.empty.title')
          }
          description={
            listQuery.isLoading
              ? t('research.running.loadingTasks.description')
              : listErrorCode === undefined
                ? t('research.running.empty.description')
                : t('research.running.listErrorWithCode', { code: listErrorCode })
          }
        />
      </PageShell>
    );
  }

  if (detailQuery.isLoading) {
    return (
      <PageShell>
        <PageHeader
          title={t('research.running.title')}
          description={t('research.running.description')}
        />
        <EmptyState title={t('research.running.loadingDetails')} />
      </PageShell>
    );
  }

  if (detailQuery.error !== null || detailQuery.data === undefined) {
    const errorCode = errorCodeOf(detailQuery.error);
    return (
      <PageShell>
        <PageHeader
          title={t('research.running.title')}
          description={t('research.running.description')}
        />
        <EmptyState
          title={t('research.running.detailsUnavailable.title')}
          description={
            errorCode === undefined
              ? t('research.running.detailsUnavailable.fallback')
              : t('research.running.errorWithCode', { code: errorCode })
          }
        />
      </PageShell>
    );
  }

  const task = detailQuery.data;
  if (taskDeleted) {
    return (
      <PageShell>
        <PageHeader
          title={t('research.running.title')}
          description={t('research.running.description')}
        />
        <EmptyState
          title={t('research.running.delete.success.title')}
          description={t('research.running.delete.success.description')}
        />
      </PageShell>
    );
  }

  return (
    <PageShell>
      <PageHeader
        title={taskNameOverride ?? task.name}
        description={t('research.running.task.description', { goal: task.input.goal })}
        eyebrow={t('research.running.eyebrow')}
      />
      <div className="flex flex-col gap-4">
        {explicitId === undefined ? null : taskActions(task)}
        <TaskDiagnostics task={diagnosticsFor(task)} />
        {explicitId === undefined ? null : <TaskMonitor task={monitorFor(task)} />}
      </div>
    </PageShell>
  );
}

interface ResearchTaskActionsProps {
  task: ResearchTask;
  refetch: () => Promise<unknown>;
  onRenamed: (name: string) => void;
  onDeleted: () => void;
}

/**
 * Rename/delete controls for an explicitly opened task. They call the same
 * `research.update` / `research.delete` channels as the history list and only
 * report success once the desktop service confirms it.
 */
function ResearchTaskActions({ task, refetch, onRenamed, onDeleted }: ResearchTaskActionsProps) {
  const t = useT();
  const [mode, setMode] = useState<'idle' | 'renaming' | 'confirmingDelete'>('idle');
  const [draftName, setDraftName] = useState(task.name);
  const [pending, setPending] = useState<'rename' | 'delete' | null>(null);
  const [actionError, setActionError] = useState<ActionError | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);

  const beginRename = (): void => {
    setMode('renaming');
    setDraftName(task.name);
    setActionError(undefined);
    setNotice(undefined);
  };

  const submitRename = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const name = draftName.trim();
    if (name === '') {
      return;
    }

    setPending('rename');
    setActionError(undefined);
    setNotice(undefined);
    void (async () => {
      try {
        await invokeIpc('research.update', { id: task.id, name });
        onRenamed(name);
        setMode('idle');
        setNotice('research.running.rename.success');
        await refetch();
      } catch (caught) {
        setActionError(toActionError(caught, t('research.running.actionError.fallback')));
      } finally {
        setPending(null);
      }
    })();
  };

  const confirmDelete = (): void => {
    setPending('delete');
    setActionError(undefined);
    setNotice(undefined);
    void (async () => {
      try {
        const result = await invokeIpc('research.delete', { id: task.id });
        if (result.deleted) {
          onDeleted();
        } else {
          setNotice('research.running.delete.alreadyDeleted');
        }
        await refetch();
      } catch (caught) {
        setActionError(toActionError(caught, t('research.running.actionError.fallback')));
      } finally {
        setPending(null);
      }
    })();
  };

  return (
    <section className="flex flex-col gap-2" aria-label={t('research.running.actions.aria')}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={t('research.running.rename.aria', { name: task.name })}
          disabled={pending !== null}
          onClick={beginRename}
        >
          {t('research.action.rename')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={t('research.running.delete.aria', { name: task.name })}
          disabled={pending !== null}
          onClick={() => {
            setMode('confirmingDelete');
            setActionError(undefined);
            setNotice(undefined);
          }}
        >
          {t('research.action.delete')}
        </Button>
      </div>

      {mode === 'renaming' ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            submitRename(event);
          }}
        >
          <div className="min-w-0 flex-1">
            <Input
              aria-label={t('research.running.rename.inputLabel')}
              value={draftName}
              disabled={pending === 'rename'}
              onChange={(event) => {
                setDraftName(event.target.value);
              }}
            />
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={pending === 'rename' || draftName.trim() === ''}
          >
            {pending === 'rename' ? t('research.action.saving') : t('research.action.save')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setMode('idle');
            }}
          >
            {t('research.action.cancel')}
          </Button>
        </form>
      ) : null}

      {mode === 'confirmingDelete' ? (
        <div
          role="alertdialog"
          aria-label={t('research.running.delete.confirmTitle')}
          className="flex flex-col gap-2 rounded-lg border border-destructive/40 p-3"
        >
          <p className="text-sm font-medium text-destructive">
            {t('research.running.delete.confirmTitle')}
          </p>
          <p className="text-sm text-muted-foreground">
            {t('research.running.delete.confirmDescription', { name: task.name })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={pending === 'delete'}
              onClick={confirmDelete}
            >
              {pending === 'delete'
                ? t('research.action.deleting')
                : t('research.action.confirmDelete')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setMode('idle');
              }}
            >
              {t('research.action.cancel')}
            </Button>
          </div>
        </div>
      ) : null}

      {actionError === undefined ? null : (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>
            {actionError.code ??
              t(
                mode === 'confirmingDelete' || pending === 'delete'
                  ? 'research.running.actionError.deleteTitle'
                  : 'research.running.actionError.renameTitle',
              )}
          </AlertTitle>
          <AlertDescription>{actionError.message}</AlertDescription>
        </Alert>
      )}

      {notice === undefined ? null : (
        <p role="status" className="text-sm text-muted-foreground">
          {t(notice)}
        </p>
      )}
    </section>
  );
}

function diagnosticsFor(task: ResearchTask): TaskDiagnosticsData {
  return {
    taskId: task.id,
    status: task.status,
    durationMs: taskDurationMs(task),
    sources: task.platforms,
  };
}

/**
 * The IPC contract does not expose step records yet, so the monitor receives
 * only the persisted task fields and renders its explicit no-steps state.
 */
function monitorFor(task: ResearchTask): TaskMonitorTask {
  return {
    id: task.id,
    status: task.status,
    sources: task.platforms,
  };
}
