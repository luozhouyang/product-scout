import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RunningResearchPage, readResearchSessionId } from './running';

const { useIpcQueryMock } = vi.hoisted(() => ({ useIpcQueryMock: vi.fn() }));

vi.mock('../../hooks/use-ipc-query', () => ({
  useIpcQuery: (...args: unknown[]) => useIpcQueryMock(...args),
}));

vi.mock('../../features/agent/agent-chat', () => ({
  AgentChat: ({ sessionId }: { sessionId: string }) => (
    <div data-testid="agent-chat" data-session-id={sessionId} />
  ),
}));

vi.mock('../../components/task-diagnostics', () => ({
  TaskDiagnostics: ({ task }: { task: { taskId: string } }) => (
    <div data-testid="task-diagnostics" data-task-id={task.taskId} />
  ),
}));

interface QueryResult {
  data?: unknown;
  isLoading?: boolean;
  error?: unknown;
}

function mockQueries({ list, detail }: { list?: QueryResult; detail?: QueryResult }): void {
  useIpcQueryMock.mockImplementation((channel: string) => {
    const result = (channel === 'research.list' ? list : detail) ?? {};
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
    // The recent-task fallback is disabled when a session is present.
    expect(useIpcQueryMock).toHaveBeenCalledWith(
      'research.list',
      { limit: 20 },
      { enabled: false },
    );
  });

  it('shows task diagnostics beside the session only for an explicit task id', () => {
    window.location.hash = '#/research/running?sessionId=s1&taskId=t1';
    mockQueries({ detail: { data: { id: 't1' } } });

    render(<RunningResearchPage />);

    expect(screen.getByTestId('agent-chat').dataset['sessionId']).toBe('s1');
    expect(screen.getByTestId('task-diagnostics').dataset['taskId']).toBe('t1');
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
