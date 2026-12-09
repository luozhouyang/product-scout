import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentUIMessage } from '../../features/agent/types';
import { I18nProvider } from '../../i18n';
import { RunningResearchPage, readResearchSessionId } from './running';

const { useIpcQueryMock, invokeIpcMock } = vi.hoisted(() => ({
  useIpcQueryMock: vi.fn(),
  invokeIpcMock: vi.fn(),
}));

vi.mock('../../hooks/use-ipc-query', () => ({
  useIpcQuery: (...args: unknown[]) => useIpcQueryMock(...args),
}));

vi.mock('../../lib/ipc', () => ({
  invokeIpc: (...args: unknown[]) => invokeIpcMock(...args),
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
}): { detailRefetch: ReturnType<typeof vi.fn> } {
  const detailRefetch = vi.fn().mockResolvedValue(undefined);
  useIpcQueryMock.mockImplementation((channel: string) => {
    const result =
      (channel === 'research.list' ? list : channel === 'research.get' ? detail : session) ?? {};
    return {
      data: result.data,
      isLoading: result.isLoading ?? false,
      error: result.error ?? null,
      refetch: detailRefetch,
    };
  });
  return { detailRefetch };
}

function renderEn(ui: ReactElement): ReturnType<typeof render> {
  return render(<I18nProvider initialLocale="en">{ui}</I18nProvider>);
}

const TASK = {
  id: 't1',
  name: 'Wall art sweep',
  status: 'partial',
  input: { goal: 'Find wall art niches' },
  platforms: ['etsy'],
  progress: 0.5,
  createdAt: '2026-12-05T10:00:00.000Z',
};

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
    invokeIpcMock.mockReset();
    window.location.hash = '';
  });

  it('follows a session without loading an unrelated task', () => {
    window.location.hash = '#/research/running?sessionId=s1';
    mockQueries({});

    renderEn(<RunningResearchPage />);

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

    renderEn(<RunningResearchPage />);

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

    const { rerender } = renderEn(<RunningResearchPage />);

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
    rerender(
      <I18nProvider initialLocale="en">
        <RunningResearchPage />
      </I18nProvider>,
    );

    expect(screen.getByTestId('agent-chat')).toHaveTextContent('Load this history first');
  });

  it('mounts the chat without history when the session query errors', () => {
    window.location.hash = '#/research/running?sessionId=s1';
    mockQueries({ session: { error: new Error('session unavailable') } });

    renderEn(<RunningResearchPage />);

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
    mockQueries({ detail: { data: { ...TASK, id: 't1' } } });

    renderEn(<RunningResearchPage />);

    expect(screen.getByTestId('agent-chat').dataset['sessionId']).toBe('s1');
    expect(screen.getByTestId('task-diagnostics').dataset['taskId']).toBe('t1');
    expect(screen.getByTestId('task-monitor').dataset['taskId']).toBe('t1');
    expect(useIpcQueryMock).toHaveBeenCalledWith(
      'research.get',
      { id: 't1' },
      expect.objectContaining({ enabled: true }),
    );
  });

  it('offers rename and delete beside the chat for an explicit task id', () => {
    window.location.hash = '#/research/running?sessionId=s1&taskId=t1';
    mockQueries({ detail: { data: { ...TASK, id: 't1' } } });

    renderEn(<RunningResearchPage />);

    expect(screen.getByRole('button', { name: 'Rename Wall art sweep' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Wall art sweep' })).toBeInTheDocument();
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

    renderEn(<RunningResearchPage />);

    expect(screen.queryByTestId('agent-chat')).not.toBeInTheDocument();
    expect(screen.getByTestId('task-diagnostics').dataset['taskId']).toBe('t9');
    // Only an explicit ?taskId= gets the monitor; the recent-task fallback
    // keeps its existing diagnostics panel.
    expect(screen.queryByTestId('task-monitor')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Rename/ })).not.toBeInTheDocument();
  });

  it('renders the task monitor for an explicit task id without a session', () => {
    window.location.hash = '#/research/running?taskId=t1';
    mockQueries({ detail: { data: TASK } });

    renderEn(<RunningResearchPage />);

    expect(screen.getByTestId('task-diagnostics').dataset['taskId']).toBe('t1');
    expect(screen.getByTestId('task-monitor').dataset['taskId']).toBe('t1');
  });

  it('renames an explicit task through IPC and refetches its details', async () => {
    const user = userEvent.setup();
    window.location.hash = '#/research/running?taskId=t1';
    const { detailRefetch } = mockQueries({ detail: { data: TASK } });
    invokeIpcMock.mockResolvedValue({ ...TASK, name: 'Renamed task' });

    renderEn(<RunningResearchPage />);

    await user.click(screen.getByRole('button', { name: 'Rename Wall art sweep' }));
    const input = screen.getByRole('textbox', { name: 'Task name' });
    await user.clear(input);
    await user.type(input, 'Renamed task');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('research.update', {
        id: 't1',
        name: 'Renamed task',
      }),
    );
    expect(detailRefetch).toHaveBeenCalled();
    expect(await screen.findByText('Research task renamed.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Renamed task' })).toBeInTheDocument();
  });

  it('confirms before deleting an explicit task and shows the removed state', async () => {
    const user = userEvent.setup();
    window.location.hash = '#/research/running?taskId=t1';
    const { detailRefetch } = mockQueries({ detail: { data: TASK } });
    invokeIpcMock.mockResolvedValue({ deleted: true });

    renderEn(<RunningResearchPage />);

    await user.click(screen.getByRole('button', { name: 'Delete Wall art sweep' }));
    expect(screen.getByRole('alertdialog', { name: 'Delete research task?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('research.delete', { id: 't1' }),
    );
    expect(detailRefetch).toHaveBeenCalled();
    expect(await screen.findByText('Task deleted')).toBeInTheDocument();
    expect(screen.queryByTestId('task-diagnostics')).not.toBeInTheDocument();
  });

  it('reports an already-deleted task without showing the removed state', async () => {
    const user = userEvent.setup();
    window.location.hash = '#/research/running?taskId=t1';
    const { detailRefetch } = mockQueries({ detail: { data: TASK } });
    invokeIpcMock.mockResolvedValue({ deleted: false });

    renderEn(<RunningResearchPage />);

    await user.click(screen.getByRole('button', { name: 'Delete Wall art sweep' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    expect(
      await screen.findByText(
        'This research task was already deleted; the list has been refreshed.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Task deleted')).not.toBeInTheDocument();
    expect(detailRefetch).toHaveBeenCalled();
  });

  it('surfaces a rename failure instead of claiming the task changed', async () => {
    const user = userEvent.setup();
    window.location.hash = '#/research/running?taskId=t1';
    mockQueries({ detail: { data: TASK } });
    invokeIpcMock.mockRejectedValue({
      code: 'DATABASE_ERROR',
      message: 'Unable to rename the research task',
    });

    renderEn(<RunningResearchPage />);

    await user.click(screen.getByRole('button', { name: 'Rename Wall art sweep' }));
    const input = screen.getByRole('textbox', { name: 'Task name' });
    await user.clear(input);
    await user.type(input, 'Renamed task');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('DATABASE_ERROR')).toBeInTheDocument();
    expect(screen.getByText('Unable to rename the research task')).toBeInTheDocument();
    expect(screen.queryByText('Research task renamed.')).not.toBeInTheDocument();
  });

  it('names the loading and missing-task states honestly', () => {
    window.location.hash = '#/research/running';
    mockQueries({ list: { isLoading: true } });

    const { rerender } = renderEn(<RunningResearchPage />);
    expect(screen.getByText('Loading research tasks…')).toBeInTheDocument();

    mockQueries({ list: { data: [] } });
    rerender(
      <I18nProvider initialLocale="en">
        <RunningResearchPage />
      </I18nProvider>,
    );
    expect(screen.getByText('No research task selected')).toBeInTheDocument();
  });

  it('renders Chinese copy by default and English when requested', () => {
    window.location.hash = '#/research/running';
    mockQueries({ list: { data: [] } });
    const { unmount } = render(
      <I18nProvider initialLocale="zh-CN">
        <RunningResearchPage />
      </I18nProvider>,
    );

    expect(screen.getByRole('heading', { name: '运行中的任务' })).toBeInTheDocument();
    expect(screen.getByText('未选择研究任务')).toBeInTheDocument();

    unmount();
    renderEn(<RunningResearchPage />);

    expect(screen.getByRole('heading', { name: 'Running Tasks' })).toBeInTheDocument();
    expect(screen.getByText('No research task selected')).toBeInTheDocument();
  });
});
