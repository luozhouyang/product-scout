import type { AgentSession } from '@product-scout/contracts';
import { useEffect, useMemo, useState } from 'react';

import { saveChatPreferences } from '../features/agent/chat-preferences';
import { Conversation } from '../features/research/conversation';
import type { ComposerSelection } from '../features/research/composer';
import { SessionRail } from '../features/research/session-rail';
import { useIpcQuery } from '../hooks/use-ipc-query';
import { subscribeIpcEvent } from '../lib/ipc';

interface PendingSession {
  id: string;
  prompt: string;
}

/**
 * Reads the selected session from `#/research?session=<id>`. The router already
 * strips the query for matching; this is the only place that parses it.
 */
export function readResearchSessionId(hash: string): string | undefined {
  const query = hash.split('?')[1] ?? '';
  const id = new URLSearchParams(query).get('session');
  return id === null || id.length === 0 ? undefined : id;
}

function useLocationHash(): string {
  const [hash, setHash] = useState(() =>
    typeof window === 'undefined' ? '' : window.location.hash,
  );

  useEffect(() => {
    const onChange = (): void => {
      setHash(window.location.hash);
    };
    window.addEventListener('hashchange', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
    };
  }, []);

  return hash;
}

/**
 * The single research entry point: a session rail beside one conversation.
 * There are no task panels or forms; a new session starts from the composer and
 * every run detail lives inline in the conversation header.
 */
export function ResearchPage() {
  const hash = useLocationHash();
  const selectedId = readResearchSessionId(hash);
  const [pending, setPending] = useState<PendingSession | null>(null);
  const sessionsQuery = useIpcQuery('agent.listSessions');
  const providersQuery = useIpcQuery('ai.listProviders');
  const refreshSessions = sessionsQuery.refetch;

  // A run update changes the rail's status dot and activity copy.
  useEffect(
    () =>
      subscribeIpcEvent('research.run.updated', () => {
        void refreshSessions();
      }),
    [refreshSessions],
  );

  const sessions = sessionsQuery.data ?? [];
  const optimistic = useMemo<AgentSession | undefined>(() => {
    if (pending === null || sessions.some((session) => session.id === pending.id)) {
      return undefined;
    }
    return {
      id: pending.id,
      goal: pending.prompt,
      status: 'active',
      createdAt: new Date().toISOString(),
      metadata: {},
    };
  }, [pending, sessions]);
  const items = optimistic === undefined ? sessions : [optimistic, ...sessions];
  const activeId = selectedId ?? pending?.id;
  const activeSession = items.find((session) => session.id === activeId);

  const navigate = (id: string | undefined): void => {
    const next = id === undefined ? '#/research' : `#/research?session=${encodeURIComponent(id)}`;
    if (window.location.hash !== next) {
      window.location.hash = next;
    }
  };

  const startResearch = (text: string, selection: ComposerSelection): void => {
    const sessionId = crypto.randomUUID();
    saveChatPreferences(sessionId, selection);
    setPending({ id: sessionId, prompt: text });
    navigate(sessionId);
  };

  return (
    <div className="flex min-h-0 flex-1">
      <SessionRail
        sessions={items}
        selectedId={activeId}
        isLoading={sessionsQuery.isLoading}
        error={sessionsQuery.error?.message ?? null}
        onSelect={(id) => {
          setPending(null);
          navigate(id);
        }}
        onCreate={() => {
          setPending(null);
          navigate(undefined);
        }}
        onRefresh={sessionsQuery.refetch}
        onDeleted={(id) => {
          if (activeId === id) {
            setPending(null);
            navigate(undefined);
          }
        }}
      />
      <Conversation
        sessionId={activeId}
        session={activeSession}
        initialPrompt={pending !== null && pending.id === activeId ? pending.prompt : undefined}
        providers={providersQuery.data}
        onStart={startResearch}
      />
    </div>
  );
}
