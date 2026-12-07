import type {
  AgentMessage,
  AgentSession,
  AgentSessionStatus,
} from '@product-intelligence/contracts';
import { Badge } from '@product-intelligence/ui/components/badge';
import { cn } from '@product-intelligence/ui/lib/utils';
import { useState } from 'react';

import { EmptyState } from '../../components/empty-state';
import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { AgentChat } from '../../features/agent/agent-chat';
import type { AgentUIMessage } from '../../features/agent/types';
import { useIpcQuery } from '../../hooks/use-ipc-query';

type SessionBadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline';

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

/**
 * Converts persisted agent rows into the AI SDK's UI message shape.
 *
 * Persisted parts are the source of truth; a row without parts falls back to
 * its text content. Tool rows are skipped because their result is already part
 * of the owning assistant message's tool part.
 */
export function toAgentUiMessages(messages: readonly AgentMessage[]): AgentUIMessage[] {
  const result: AgentUIMessage[] = [];

  for (const message of messages) {
    if (message.role === 'tool') continue;

    const parts =
      message.parts !== undefined && message.parts.length > 0
        ? (message.parts as unknown as AgentUIMessage['parts'])
        : ([{ type: 'text', text: message.content }] satisfies AgentUIMessage['parts']);

    result.push({ id: message.id, role: message.role, parts });
  }

  return result;
}

function errorTextOf(error: unknown): string {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === 'string' && message.length > 0
    ? message
    : 'The desktop service could not load research sessions.';
}

/**
 * Research history: list persisted agent sessions and resume one in the same
 * chat UI. Sessions are read through the IPC contract; the selected session's
 * messages are mapped from their persisted UI-message parts.
 */
export function ResearchHistoryPage() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const listQuery = useIpcQuery('agent.listSessions');
  const sessions = listQuery.data ?? [];

  const sessionQuery = useIpcQuery(
    'agent.getSession',
    { sessionId: selectedId ?? '' },
    { enabled: selectedId !== null, retry: false },
  );

  return (
    <PageShell>
      <PageHeader
        title="Research History"
        description="Revisit completed research runs, their evidence and their findings."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <section className="flex flex-col gap-3" aria-label="Research sessions">
          <h2 className="text-sm font-medium text-foreground">Sessions</h2>

          {listQuery.isLoading ? (
            <EmptyState title="Loading research sessions…" />
          ) : listQuery.error !== null ? (
            <EmptyState title="Sessions unavailable" description={errorTextOf(listQuery.error)} />
          ) : sessions.length === 0 ? (
            <EmptyState
              title="No research sessions yet"
              description="Start a research run and it will appear here with its conversation."
            />
          ) : (
            <ul className="flex flex-col gap-2">
              {sessions.map((session) => (
                <li key={session.id}>
                  <SessionButton
                    session={session}
                    selected={session.id === selectedId}
                    onSelect={() => {
                      setSelectedId(session.id);
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="flex min-w-0 flex-col gap-3" aria-label="Selected session">
          {selectedId === null ? (
            <EmptyState
              title="Select a session"
              description="Pick a research session to read its conversation and continue the work."
            />
          ) : sessionQuery.isLoading ? (
            <EmptyState title="Loading conversation…" />
          ) : sessionQuery.error !== null || sessionQuery.data === undefined ? (
            <EmptyState
              title="Conversation unavailable"
              description={
                sessionQuery.error === null
                  ? 'The desktop service did not return this session.'
                  : errorTextOf(sessionQuery.error)
              }
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="min-w-0 truncate text-lg font-semibold text-foreground">
                  {sessionQuery.data.session.goal}
                </h2>
                <Badge variant={statusVariant(sessionQuery.data.session.status)}>
                  {sessionQuery.data.session.status}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {formatCreatedAt(sessionQuery.data.session.createdAt)}
                </span>
              </div>
              <AgentChat
                key={sessionQuery.data.session.id}
                sessionId={sessionQuery.data.session.id}
                initialMessages={toAgentUiMessages(sessionQuery.data.messages)}
              />
            </>
          )}
        </section>
      </div>
    </PageShell>
  );
}

function SessionButton({
  session,
  selected,
  onSelect,
}: {
  session: AgentSession;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'flex w-full flex-col gap-1 rounded-lg border p-3 text-left transition-colors hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        selected ? 'border-primary bg-muted/40' : 'border-border',
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-medium text-foreground">{session.goal}</span>
        <Badge variant={statusVariant(session.status)}>{session.status}</Badge>
      </span>
      <span className="text-xs text-muted-foreground">{formatCreatedAt(session.createdAt)}</span>
    </button>
  );
}
