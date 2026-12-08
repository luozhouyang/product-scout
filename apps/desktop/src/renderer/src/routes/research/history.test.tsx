import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AgentMessage, AgentSession } from '@product-intelligence/contracts';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentUIMessage } from '../../features/agent/types';
import { I18nProvider } from '../../i18n';
import { ResearchHistoryPage, toAgentUiMessages } from './history';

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

const SESSION: AgentSession = {
  id: 's1',
  goal: 'Find low-competition niches',
  status: 'completed',
  createdAt: '2026-12-05T10:00:00.000Z',
  metadata: {},
};

const MESSAGES: AgentMessage[] = [
  {
    id: 'u1',
    sessionId: 's1',
    role: 'user',
    content: 'Find low-competition niches',
    createdAt: '2026-12-05T10:00:01.000Z',
  },
  {
    id: 'a1',
    sessionId: 's1',
    role: 'assistant',
    content: 'I found three niches.',
    parts: [{ type: 'text', text: 'I found three niches.' }],
    createdAt: '2026-12-05T10:00:02.000Z',
  },
  {
    id: 't1',
    sessionId: 's1',
    role: 'tool',
    content: 'tool-only row that must be skipped',
    createdAt: '2026-12-05T10:00:03.000Z',
  },
];

interface QueryResult {
  data?: unknown;
  isLoading?: boolean;
  error?: unknown;
}

function mockQueries({ list, detail }: { list: QueryResult; detail: QueryResult }): {
  listRefetch: ReturnType<typeof vi.fn>;
} {
  const listRefetch = vi.fn().mockResolvedValue(undefined);
  const detailRefetch = vi.fn().mockResolvedValue(undefined);
  useIpcQueryMock.mockImplementation((channel: string) => {
    if (channel === 'agent.listSessions') {
      return {
        data: list.data,
        isLoading: list.isLoading ?? false,
        error: list.error ?? null,
        refetch: listRefetch,
      };
    }
    return {
      data: detail.data,
      isLoading: detail.isLoading ?? false,
      error: detail.error ?? null,
      refetch: detailRefetch,
    };
  });
  return { listRefetch };
}

function renderEn(ui: ReactElement): ReturnType<typeof render> {
  return render(<I18nProvider initialLocale="en">{ui}</I18nProvider>);
}

describe('toAgentUiMessages', () => {
  it('uses persisted parts, falls back to content and skips tool rows', () => {
    const mapped = toAgentUiMessages(MESSAGES);

    expect(mapped).toHaveLength(2);
    expect(mapped[0]).toMatchObject({
      id: 'u1',
      role: 'user',
      parts: [{ type: 'text', text: 'Find low-competition niches' }],
    });
    expect(mapped[1]).toMatchObject({
      id: 'a1',
      role: 'assistant',
      parts: [{ type: 'text', text: 'I found three niches.' }],
    });
  });
});

describe('ResearchHistoryPage', () => {
  beforeEach(() => {
    useIpcQueryMock.mockReset();
    invokeIpcMock.mockReset();
  });

  it('shows a loading state while sessions load', () => {
    mockQueries({ list: { isLoading: true }, detail: {} });

    renderEn(<ResearchHistoryPage />);

    expect(screen.getByText('Loading research sessions…')).toBeInTheDocument();
  });

  it('shows honest empty and error states', () => {
    mockQueries({ list: { data: [] }, detail: {} });
    const { rerender } = renderEn(<ResearchHistoryPage />);
    expect(screen.getByText('No research sessions yet')).toBeInTheDocument();

    mockQueries({ list: { error: new Error('Service offline') }, detail: {} });
    rerender(
      <I18nProvider initialLocale="en">
        <ResearchHistoryPage />
      </I18nProvider>,
    );
    expect(screen.getByText('Sessions unavailable')).toBeInTheDocument();
    expect(screen.getByText('Service offline')).toBeInTheDocument();
  });

  it('loads the selected session and renders its mapped conversation', async () => {
    const user = userEvent.setup();
    mockQueries({
      list: { data: [SESSION] },
      detail: { data: { session: SESSION, messages: MESSAGES } },
    });

    renderEn(<ResearchHistoryPage />);

    expect(screen.getByText('Find low-competition niches')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Find low-competition niches/ }));

    await waitFor(() => {
      expect(useIpcQueryMock).toHaveBeenCalledWith(
        'agent.getSession',
        { sessionId: 's1' },
        expect.objectContaining({ enabled: true }),
      );
    });

    const chat = await screen.findByTestId('agent-chat');
    expect(chat.dataset['sessionId']).toBe('s1');
    expect(chat).toHaveTextContent('I found three niches.');
    expect(chat).not.toHaveTextContent('tool-only row that must be skipped');
  });

  it('reports a selected session that cannot be loaded', async () => {
    const user = userEvent.setup();
    mockQueries({
      list: { data: [SESSION] },
      detail: { error: new Error('Session vanished') },
    });

    renderEn(<ResearchHistoryPage />);
    await user.click(screen.getByRole('button', { name: /^Find low-competition niches/ }));

    expect(await screen.findByText('Conversation unavailable')).toBeInTheDocument();
    expect(screen.getByText('Session vanished')).toBeInTheDocument();
  });

  it('renames a session through IPC and refetches the list', async () => {
    const user = userEvent.setup();
    const { listRefetch } = mockQueries({ list: { data: [SESSION] }, detail: {} });
    invokeIpcMock.mockResolvedValue({ ...SESSION, goal: 'Renamed session' });

    renderEn(<ResearchHistoryPage />);

    await user.click(screen.getByRole('button', { name: 'Rename Find low-competition niches' }));

    const input = screen.getByRole('textbox', { name: 'Session name' });
    await user.clear(input);
    await user.type(input, 'Renamed session');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('agent.updateSession', {
        sessionId: 's1',
        goal: 'Renamed session',
      }),
    );
    expect(listRefetch).toHaveBeenCalled();
    expect(await screen.findByText('Research session renamed.')).toBeInTheDocument();
    expect(screen.getByText('Renamed session')).toBeInTheDocument();
  });

  it('confirms before deleting, clears the selected session and refetches', async () => {
    const user = userEvent.setup();
    const { listRefetch } = mockQueries({
      list: { data: [SESSION] },
      detail: { data: { session: SESSION, messages: MESSAGES } },
    });
    invokeIpcMock.mockResolvedValue({ deleted: true });

    renderEn(<ResearchHistoryPage />);

    await user.click(screen.getByRole('button', { name: /^Find low-competition niches/ }));
    expect(await screen.findByTestId('agent-chat')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete Find low-competition niches' }));
    expect(
      screen.getByText(
        'This permanently deletes “Find low-competition niches” and its conversation. This cannot be undone.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('agent.deleteSession', { sessionId: 's1' }),
    );
    expect(listRefetch).toHaveBeenCalled();
    expect(await screen.findByText('Select a session')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-chat')).not.toBeInTheDocument();
  });

  it('reports an already-deleted session without claiming a fresh delete', async () => {
    const user = userEvent.setup();
    const { listRefetch } = mockQueries({
      list: { data: [SESSION] },
      detail: { data: { session: SESSION, messages: MESSAGES } },
    });
    invokeIpcMock.mockResolvedValue({ deleted: false });

    renderEn(<ResearchHistoryPage />);

    await user.click(screen.getByRole('button', { name: /^Find low-competition niches/ }));
    await user.click(screen.getByRole('button', { name: 'Delete Find low-competition niches' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    expect(
      await screen.findByText('This session was already deleted; the list has been refreshed.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Research session deleted.')).not.toBeInTheDocument();
    expect(listRefetch).toHaveBeenCalled();
  });

  it('shows the IPC error code and message instead of claiming success', async () => {
    const user = userEvent.setup();
    mockQueries({ list: { data: [SESSION] }, detail: {} });
    invokeIpcMock.mockRejectedValue({
      code: 'DATABASE_ERROR',
      message: 'Unable to update the research session',
    });

    renderEn(<ResearchHistoryPage />);

    await user.click(screen.getByRole('button', { name: 'Delete Find low-competition niches' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    expect(await screen.findByText('DATABASE_ERROR')).toBeInTheDocument();
    expect(screen.getByText('Unable to update the research session')).toBeInTheDocument();
    expect(screen.queryByText('Research session deleted.')).not.toBeInTheDocument();
  });

  it('warns that deleting an active session stops its run', async () => {
    const user = userEvent.setup();
    const active: AgentSession = { ...SESSION, status: 'active' };
    mockQueries({ list: { data: [active] }, detail: {} });

    renderEn(<ResearchHistoryPage />);

    await user.click(screen.getByRole('button', { name: 'Delete Find low-competition niches' }));

    expect(
      screen.getByText(
        'This permanently deletes “Find low-competition niches”, stops its active run and deletes its conversation. This cannot be undone.',
      ),
    ).toBeInTheDocument();
    expect(invokeIpcMock).not.toHaveBeenCalled();
  });

  it('does not delete until the confirmation is accepted', async () => {
    const user = userEvent.setup();
    mockQueries({ list: { data: [SESSION] }, detail: {} });

    renderEn(<ResearchHistoryPage />);

    await user.click(screen.getByRole('button', { name: 'Delete Find low-competition niches' }));

    expect(
      screen.getByText(
        'This permanently deletes “Find low-competition niches” and its conversation. This cannot be undone.',
      ),
    ).toBeInTheDocument();
    expect(invokeIpcMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(
      screen.queryByText(
        'This permanently deletes “Find low-competition niches” and its conversation. This cannot be undone.',
      ),
    ).not.toBeInTheDocument();
    expect(invokeIpcMock).not.toHaveBeenCalled();
  });

  it('renders Chinese copy by default and English when requested', () => {
    mockQueries({ list: { data: [] }, detail: {} });
    const { unmount } = render(
      <I18nProvider initialLocale="zh-CN">
        <ResearchHistoryPage />
      </I18nProvider>,
    );

    expect(screen.getByRole('heading', { name: '研究历史' })).toBeInTheDocument();
    expect(screen.getByText('会话')).toBeInTheDocument();
    expect(screen.getByText('暂无研究会话')).toBeInTheDocument();

    unmount();
    mockQueries({ list: { data: [] }, detail: {} });
    renderEn(<ResearchHistoryPage />);

    expect(screen.getByRole('heading', { name: 'Research History' })).toBeInTheDocument();
    expect(screen.getByText('Sessions')).toBeInTheDocument();
    expect(screen.getByText('No research sessions yet')).toBeInTheDocument();
  });
});
