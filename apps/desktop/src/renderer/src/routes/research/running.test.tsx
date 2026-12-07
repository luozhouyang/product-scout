import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentUIMessage } from '../../features/agent/types';
import { RunningResearchPage, readResearchSessionId } from './running';

const { useIpcQueryMock } = vi.hoisted(() => ({ useIpcQueryMock: vi.fn() }));

vi.mock('../../hooks/use-ipc-query', () => ({
  useIpcQuery: (...args: unknown[]) => useIpcQueryMock(...args),
}));

vi.mock('../../features/agent/agent-chat', () => ({
  AgentChat: ({
    sessionId,
    initialMessages,
  }: {
    sessionId: string;
    initialMessages?: AgentUIMessage[];
  }) => (
    <div data-testid="agent-chat" data-session-id={sessionId}>
      {(initialMessages ?? []).map((message) => (
        <p key={message.id}>
          {message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('')}
        </p>
      ))}
    </div>
  ),
}));

vi.mock('../../components/task-diagnostics', () => ({
  TaskDiagnostics: ({ task }: { task: { taskId: string } }) => (
    <div data-testid="task-diagnostics" data-task-id={task.taskId} />
  ),
}));

vi.mock('../../features/research/task-monitor', () => ({
  TaskMonitor: ({ task }: { task: { id: string } }) => (
    <div data-testid="task-monitor" data-task-id={task.id} />
  ),
}));

interface QueryResult {
  data?: unknown;
  isLoading?: boolean;
  error?: unknown;
}

function mockQueries({
  list,
  detail,
  session,
}: {
  list?: QueryResult;
  detail?: QueryResult;
  session?: QueryResult;
}): void {
  useIpcQueryMock.mockImplementation((channel: string) => {
    const result =
      (channel === 'research.list' ? list : channel === 'research.get' ? detail : session) ?? {};
    return {
      data: result.data,
      isLoading: result.isLoading ?? false,
      error: result.error ?? null,
    };
  });
}

describe('readResearchSessionId', () => {
  it('reads sessionId and session while ignoring empty values', () => {
    expect(readResearchSessionId('#/research/running?sessionId=s1')).toBe('s1');
    expect(readResearchSessionId('#/research/running?session=s2')).toBe('s2');
    expect(readResearchSessionId('#/research/running?taskId=t1')).toBeUndefined();
    expect(readResearchSessionId('#/research/running')).toBeUndefined();
    expect(readResearchSessionId('#/research/running?sessionId=')).toBeUndefined();
  });
});

describe('RunningResearchPage', () => {
  beforeEach(() => {
    useIpcQueryMock.mockReset();
    window.location.hash = '';
  });

  it('follows a session without loading an unrelated task', () => {
    window.location.hash = '#/research/running?sessionId=s1';
    mockQueries({});

    render(<RunningResearchPage />);

    expect(screen.getByTestId('agent-chat').dataset['sessionId']).toBe('s1');
    expect(screen.queryByTestId('task-diagnostics')).not.toBeInTheDocument();
    expect(screen.queryByTestId('task-monitor')).not.toBeInTheDocument();
    // The recent-task fallback is disabled when a session is present.
    expect(useIpcQueryMock).toHaveBeenCalledWith(
      'research.list',
      { limit: 20 },
      { enabled: false },
    );
  });

  it('loads the session deep link and renders its persisted conversation', () => {
    window.location.hash = '#/research/running?sessionId=s1';
    mockQueries({
      session: {
        data: {
          session: {
            id: 's1',
            goal: 'Find wall art niches',
            status: 'completed',
            createdAt: '2026-12-05T10:00:00.000Z',
            metadata: {},
          },
          messages: [
            {
              id: 'u1',
              sessionId: 's1',
              role: 'user',
              content: 'Find wall art niches',
              createdAt: '2026-12-05T10:00:01.000Z',
            },
            {
              id: 'a1',
              sessionId: 's1',
              role: 'assistant',
              content: 'Found three promising niches.',
              createdAt: '2026-12-05T10:00:02.000Z',
            },
          ],
        },
      },
    });

    render(<RunningResearchPage />);

    expect(useIpcQueryMock).toHaveBeenCalledWith(
      'agent.getSession',
      { sessionId: 's1' },
      expect.objectContaining({ enabled: true }),
    );
    expect(screen.getByTestId('agent-chat')).toHaveTextContent('Find wall art niches');
    expect(screen.getByTestId('agent-chat')).toHaveTextContent('Found three promising niches.');
  });

  it('waits for the session history before mounting the chat', () => {
    window.location.hash = '#/research/running?sessionId=s1';
    mockQueries({ session: { isLoading: true } });

    const { rerender } = render(<RunningResearchPage />);

    expect(screen.queryByTestId('agent-chat')).not.toBeInTheDocument();
    expect(screen.getByText('Loading conversation…')).toBeInTheDocument();

    mockQueries({
      session: {
        data: {
          session: { id: 's1' },
          messages: [
            {
              id: 'u1',
              sessionId: 's1',
              role: 'user',
              content: 'Load this history first',
              createdAt: '2026-12-05T10:00:01.000Z',
            },
          ],
        },
      },
    });
    rerender(<RunningResearchPage />);

    expect(screen.getByTestId('agent-chat')).toHaveTextContent('Load this history first');
  });

  it('mounts the chat without history when the session query errors', () => {
    window.location.hash = '#/research/running?sessionId=s1';
    mockQueries({ session: { error: new Error('session unavailable') } });

    render(<RunningResearchPage />);

    // A failed history load must not hide an active run, so the chat still
    // mounts (with no history) and can resume its live stream.
    const chat = screen.getByTestId('agent-chat');
    expect(chat.dataset['sessionId']).toBe('s1');
    // With no persisted history there are no messages to render, but the chat
    // still mounts so it can resume the active run.
    expect(chat.querySelectorAll('p')).toHaveLength(0);
    expect(screen.getByText('Conversation history unavailable')).toBeInTheDocument();
  });

  it('shows task diagnostics beside the session only for an explicit task id', () => {
    window.location.hash = '#/research/running?sessionId=s1&taskId=t1';
    mockQueries({ detail: { data: { id: 't1' } } });

    render(<RunningResearchPage />);

    expect(screen.getByTestId('agent-chat').dataset['sessionId']).toBe('s1');
    expect(screen.getByTestId('task-diagnostics').dataset['taskId']).toBe('t1');
    expect(screen.getByTestId('task-monitor').dataset['taskId']).toBe('t1');
    expect(useIpcQueryMock).toHaveBeenCalledWith(
      'research.get',
      { id: 't1' },
      expect.objectContaining({ enabled: true }),
    );
  });

  it('falls back to the task-only view without a session', () => {
    window.location.hash = '#/research/running';
    mockQueries({
      list: { data: [{ id: 't9', status: 'running' }] },
      detail: {
        data: {
          id: 't9',
          name: 'Wall art sweep',
          status: 'running',
          input: { goal: 'Find wall art niches' },
          platforms: ['etsy'],
        },
      },
    });

    render(<RunningResearchPage />);

    expect(screen.queryByTestId('agent-chat')).not.toBeInTheDocument();
    expect(screen.getByTestId('task-diagnostics').dataset['taskId']).toBe('t9');
    // Only an explicit ?taskId= gets the monitor; the recent-task fallback
    // keeps its existing diagnostics panel.
    expect(screen.queryByTestId('task-monitor')).not.toBeInTheDocument();
  });

  it('renders the task monitor for an explicit task id without a session', () => {
    window.location.hash = '#/research/running?taskId=t1';
    mockQueries({
      detail: {
        data: {
          id: 't1',
          name: 'Wall art sweep',
          status: 'partial',
          input: { goal: 'Find wall art niches' },
          platforms: ['etsy'],
        },
      },
    });

    render(<RunningResearchPage />);

    expect(screen.getByTestId('task-diagnostics').dataset['taskId']).toBe('t1');
    expect(screen.getByTestId('task-monitor').dataset['taskId']).toBe('t1');
  });

  it('names the loading and missing-task states honestly', () => {
    window.location.hash = '#/research/running';
    mockQueries({ list: { isLoading: true } });

    const { rerender } = render(<RunningResearchPage />);
    expect(screen.getByText('Loading research tasks…')).toBeInTheDocument();

    mockQueries({ list: { data: [] } });
    rerender(<RunningResearchPage />);
    expect(screen.getByText('No research task selected')).toBeInTheDocument();
  });
});
