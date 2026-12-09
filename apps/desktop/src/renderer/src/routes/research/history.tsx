import type { AgentSession, AgentSessionStatus } from '@product-scout/contracts';
import { Alert, AlertDescription, AlertTitle } from '@product-scout/ui/components/alert';
import { Badge } from '@product-scout/ui/components/badge';
import { Button } from '@product-scout/ui/components/button';
import { Input } from '@product-scout/ui/components/input';
import { cn } from '@product-scout/ui/lib/utils';
import { CircleAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { EmptyState } from '../../components/empty-state';
import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { AgentChat } from '../../features/agent/agent-chat';
import { toAgentUiMessages } from '../../features/agent/session-messages';
import { useIpcQuery } from '../../hooks/use-ipc-query';
import { useT } from '../../i18n';
import { invokeIpc } from '../../lib/ipc';

// Re-exported for existing callers/tests that imported the mapper from here.
export { toAgentUiMessages } from '../../features/agent/session-messages';

type SessionBadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline';

const SESSION_STATUS_MESSAGE_KEYS: Record<AgentSessionStatus, string> = {
  active: 'research.status.active',
  completed: 'research.status.completed',
  cancelled: 'research.status.cancelled',
  failed: 'research.status.failed',
};

function statusVariant(status: AgentSessionStatus): SessionBadgeVariant {
  switch (status) {
    case 'completed':
      return 'default';
    case 'failed':
      return 'destructive';
    case 'active':
      return 'secondary';
    case 'cancelled':
      return 'outline';
  }
}

function formatCreatedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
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

function errorTextOf(error: unknown, fallback: string): string {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === 'string' && message.length > 0 ? message : fallback;
}

/**
 * Research history: list persisted agent sessions and resume one in the same
 * chat UI. Sessions are read through the IPC contract; the selected session's
 * messages are mapped from their persisted UI-message parts.
 */
export function ResearchHistoryPage() {
  const t = useT();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ id: string; kind: 'rename' | 'delete' } | null>(null);
  const [actionError, setActionError] = useState<ActionError | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [nameOverrides, setNameOverrides] = useState<Readonly<Record<string, string>>>({});
  const listQuery = useIpcQuery('agent.listSessions');
  const sessions = listQuery.data ?? [];
  const providersQuery = useIpcQuery('ai.listProviders');

  const sessionQuery = useIpcQuery(
    'agent.getSession',
    { sessionId: selectedId ?? '' },
    { enabled: selectedId !== null, retry: false },
  );

  const nameOf = (session: AgentSession): string => nameOverrides[session.id] ?? session.goal;

  const beginRename = (session: AgentSession): void => {
    setEditingId(session.id);
    setDraftName(nameOf(session));
    setConfirmingDeleteId(null);
    setActionError(undefined);
    setNotice(undefined);
  };

  const beginDelete = (session: AgentSession): void => {
    setConfirmingDeleteId(session.id);
    setEditingId(null);
    setActionError(undefined);
    setNotice(undefined);
  };

  const cancelAction = (): void => {
    setEditingId(null);
    setConfirmingDeleteId(null);
  };

  const submitRename = (event: FormEvent<HTMLFormElement>, session: AgentSession): void => {
    event.preventDefault();
    const name = draftName.trim();
    if (name === '') {
      return;
    }

    setPending({ id: session.id, kind: 'rename' });
    setActionError(undefined);
    setNotice(undefined);
    void (async () => {
      try {
        await invokeIpc('agent.updateSession', { sessionId: session.id, goal: name });
        setNameOverrides((current) => ({ ...current, [session.id]: name }));
        setEditingId(null);
        setNotice('research.history.rename.success');
        await listQuery.refetch();
      } catch (caught) {
        setActionError(toActionError(caught, t('research.history.actionError.fallback')));
      } finally {
        setPending(null);
      }
    })();
  };

  const confirmDelete = (session: AgentSession): void => {
    setPending({ id: session.id, kind: 'delete' });
    setActionError(undefined);
    setNotice(undefined);
    void (async () => {
      try {
        const result = await invokeIpc('agent.deleteSession', { sessionId: session.id });
        if (selectedId === session.id) {
          setSelectedId(null);
        }
        setConfirmingDeleteId(null);
        setNameOverrides((current) => {
          const next = { ...current };
          delete next[session.id];
          return next;
        });
        setNotice(
          result.deleted
            ? 'research.history.delete.success'
            : 'research.history.delete.alreadyDeleted',
        );
        await listQuery.refetch();
      } catch (caught) {
        setActionError(toActionError(caught, t('research.history.actionError.fallback')));
      } finally {
        setPending(null);
      }
    })();
  };

  return (
    <PageShell>
      <PageHeader
        title={t('research.history.title')}
        description={t('research.history.description')}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <section className="flex flex-col gap-3" aria-label={t('research.history.sessions.aria')}>
          <h2 className="text-sm font-medium text-foreground">
            {t('research.history.sessions.heading')}
          </h2>

          {actionError === undefined ? null : (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>{actionError.code ?? t('research.history.actionError.title')}</AlertTitle>
              <AlertDescription>{actionError.message}</AlertDescription>
            </Alert>
          )}

          {notice === undefined ? null : (
            <p role="status" className="text-sm text-muted-foreground">
              {t(notice)}
            </p>
          )}

          {listQuery.isLoading ? (
            <EmptyState title={t('research.history.loading')} />
          ) : listQuery.error !== null ? (
            <EmptyState
              title={t('research.history.unavailable.title')}
              description={errorTextOf(listQuery.error, t('research.history.unavailable.fallback'))}
            />
          ) : sessions.length === 0 ? (
            <EmptyState
              title={t('research.history.empty.title')}
              description={t('research.history.empty.description')}
            />
          ) : (
            <ul className="flex flex-col gap-2">
              {sessions.map((session) => (
                <li key={session.id}>
                  <SessionRow
                    session={session}
                    name={nameOf(session)}
                    selected={session.id === selectedId}
                    editing={editingId === session.id}
                    confirmingDelete={confirmingDeleteId === session.id}
                    pending={pending?.id === session.id ? pending.kind : null}
                    draftName={draftName}
                    onSelect={() => {
                      setSelectedId(session.id);
                    }}
                    onBeginRename={() => {
                      beginRename(session);
                    }}
                    onBeginDelete={() => {
                      beginDelete(session);
                    }}
                    onCancel={cancelAction}
                    onDraftNameChange={setDraftName}
                    onSubmitRename={(event) => {
                      submitRename(event, session);
                    }}
                    onConfirmDelete={() => {
                      confirmDelete(session);
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          className="flex min-w-0 flex-col gap-3"
          aria-label={t('research.history.selected.aria')}
        >
          {selectedId === null ? (
            <EmptyState
              title={t('research.history.select.title')}
              description={t('research.history.select.description')}
            />
          ) : sessionQuery.isLoading ? (
            <EmptyState title={t('research.history.conversation.loading')} />
          ) : sessionQuery.error !== null || sessionQuery.data === undefined ? (
            <EmptyState
              title={t('research.history.conversation.unavailable.title')}
              description={
                sessionQuery.error === null
                  ? t('research.history.conversation.missing')
                  : errorTextOf(sessionQuery.error, t('research.history.unavailable.fallback'))
              }
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="min-w-0 truncate text-lg font-semibold text-foreground">
                  {nameOverrides[sessionQuery.data.session.id] ?? sessionQuery.data.session.goal}
                </h2>
                <Badge variant={statusVariant(sessionQuery.data.session.status)}>
                  {t(SESSION_STATUS_MESSAGE_KEYS[sessionQuery.data.session.status])}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {formatCreatedAt(sessionQuery.data.session.createdAt)}
                </span>
              </div>
              <AgentChat
                key={sessionQuery.data.session.id}
                sessionId={sessionQuery.data.session.id}
                initialMessages={toAgentUiMessages(sessionQuery.data.messages)}
                providers={providersQuery.data}
              />
            </>
          )}
        </section>
      </div>
    </PageShell>
  );
}

interface SessionRowProps {
  session: AgentSession;
  name: string;
  selected: boolean;
  editing: boolean;
  confirmingDelete: boolean;
  pending: 'rename' | 'delete' | null;
  draftName: string;
  onSelect: () => void;
  onBeginRename: () => void;
  onBeginDelete: () => void;
  onCancel: () => void;
  onDraftNameChange: (value: string) => void;
  onSubmitRename: (event: FormEvent<HTMLFormElement>) => void;
  onConfirmDelete: () => void;
}

function SessionRow({
  session,
  name,
  selected,
  editing,
  confirmingDelete,
  pending,
  draftName,
  onSelect,
  onBeginRename,
  onBeginDelete,
  onCancel,
  onDraftNameChange,
  onSubmitRename,
  onConfirmDelete,
}: SessionRowProps) {
  const t = useT();
  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-lg border p-3',
        selected ? 'border-primary bg-muted/40' : 'border-border',
      )}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          aria-pressed={selected}
          onClick={onSelect}
          className="flex min-w-0 flex-1 flex-col gap-1 rounded-md text-left transition-colors hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <span className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-sm font-medium text-foreground">{name}</span>
            <Badge variant={statusVariant(session.status)}>
              {t(SESSION_STATUS_MESSAGE_KEYS[session.status])}
            </Badge>
          </span>
          <span className="text-xs text-muted-foreground">
            {formatCreatedAt(session.createdAt)}
          </span>
        </button>
        <div className="flex shrink-0 gap-1">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={t('research.history.rename.aria', { name })}
            disabled={pending !== null}
            onClick={onBeginRename}
          >
            {t('research.action.rename')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={t('research.history.delete.aria', { name })}
            disabled={pending !== null}
            onClick={onBeginDelete}
          >
            {t('research.action.delete')}
          </Button>
        </div>
      </div>

      {editing ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            onSubmitRename(event);
          }}
        >
          <div className="min-w-0 flex-1">
            <Input
              aria-label={t('research.history.rename.inputLabel')}
              value={draftName}
              disabled={pending === 'rename'}
              onChange={(event) => {
                onDraftNameChange(event.target.value);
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
          <Button type="button" size="sm" variant="outline" onClick={onCancel}>
            {t('research.action.cancel')}
          </Button>
        </form>
      ) : null}

      {confirmingDelete ? (
        <div className="flex flex-col gap-2 rounded-md border border-destructive/40 p-2">
          <p className="text-sm text-destructive">
            {t(
              session.status === 'active'
                ? 'research.history.delete.confirmActiveDescription'
                : 'research.history.delete.confirmDescription',
              { name },
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={pending === 'delete'}
              onClick={onConfirmDelete}
            >
              {pending === 'delete'
                ? t('research.action.deleting')
                : t('research.action.confirmDelete')}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={onCancel}>
              {t('research.action.cancel')}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
