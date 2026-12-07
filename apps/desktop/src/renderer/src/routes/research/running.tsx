import type { ResearchTask } from '@product-intelligence/contracts';

import { useIpcQuery } from '../../hooks/use-ipc-query';
import { EmptyState } from '../../components/empty-state';
import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { TaskDiagnostics, type TaskDiagnosticsData } from '../../components/task-diagnostics';
import { AgentChat } from '../../features/agent/agent-chat';
import { toAgentUiMessages } from '../../features/agent/session-messages';
import { TaskMonitor, type TaskMonitorTask } from '../../features/research/task-monitor';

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
            title="Research session"
            description="Follow the agent's plan, tool calls and findings as they stream in."
            eyebrow="Running session"
          />
          <EmptyState
            title="Loading conversation…"
            description="The persisted conversation is loading before the chat resumes."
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
          title="Research session"
          description="Follow the agent's plan, tool calls and findings as they stream in."
          eyebrow="Running session"
        />
        {historyUnavailable ? (
          <EmptyState
            title="Conversation history unavailable"
            description="The chat can still resume an active run, but earlier messages could not be loaded."
          />
        ) : null}
        <AgentChat
          key={sessionId}
          sessionId={sessionId}
          {...(sessionQuery.data === undefined
            ? {}
            : { initialMessages: toAgentUiMessages(sessionQuery.data.messages) })}
        />
        {explicitId === undefined ? null : detailQuery.isLoading ? (
          <EmptyState title="Loading task diagnostics…" />
        ) : detailQuery.error !== null || detailQuery.data === undefined ? (
          <EmptyState
            title="Task diagnostics unavailable"
            description={
              detailErrorCode === undefined
                ? 'The desktop service did not return this research task.'
                : `The desktop service returned ${detailErrorCode}.`
            }
          />
        ) : (
          <div className="flex flex-col gap-4">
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
          title="Running Tasks"
          description="Follow live research steps, data sources and per-step progress."
        />
        <EmptyState
          title={listQuery.isLoading ? 'Loading research tasks…' : 'No research task selected'}
          description={
            listQuery.isLoading
              ? 'The task list is loading from the desktop service.'
              : listErrorCode === undefined
                ? 'Start a research task or open this page with ?taskId=… to inspect its diagnostics.'
                : `Task details are unavailable (${listErrorCode}).`
          }
        />
      </PageShell>
    );
  }

  if (detailQuery.isLoading) {
    return (
      <PageShell>
        <PageHeader
          title="Running Tasks"
          description="Follow live research steps, data sources and per-step progress."
        />
        <EmptyState title="Loading task details…" />
      </PageShell>
    );
  }

  if (detailQuery.error !== null || detailQuery.data === undefined) {
    const errorCode = errorCodeOf(detailQuery.error);
    return (
      <PageShell>
        <PageHeader
          title="Running Tasks"
          description="Follow live research steps, data sources and per-step progress."
        />
        <EmptyState
          title="Task details unavailable"
          description={
            errorCode === undefined
              ? 'The desktop service did not return this research task.'
              : `The desktop service returned ${errorCode}.`
          }
        />
      </PageShell>
    );
  }

  const task = detailQuery.data;
  return (
    <PageShell>
      <PageHeader
        title={task.name}
        description={`Live diagnostics for ${task.input.goal}`}
        eyebrow="Running task"
      />
      <div className="flex flex-col gap-4">
        <TaskDiagnostics task={diagnosticsFor(task)} />
        {explicitId === undefined ? null : <TaskMonitor task={monitorFor(task)} />}
      </div>
    </PageShell>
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
