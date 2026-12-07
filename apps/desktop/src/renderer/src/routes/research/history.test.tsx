import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AgentMessage, AgentSession } from '@product-intelligence/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentUIMessage } from '../../features/agent/types';
import { ResearchHistoryPage, toAgentUiMessages } from './history';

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

function mockQueries({ list, detail }: { list: QueryResult; detail: QueryResult }): void {
  useIpcQueryMock.mockImplementation((channel: string) => {
    if (channel === 'agent.listSessions') {
      return { data: list.data, isLoading: list.isLoading ?? false, error: list.error ?? null };
    }
    return { data: detail.data, isLoading: detail.isLoading ?? false, error: detail.error ?? null };
  });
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
  });

  it('shows a loading state while sessions load', () => {
    mockQueries({ list: { isLoading: true }, detail: {} });

    render(<ResearchHistoryPage />);

    expect(screen.getByText('Loading research sessions…')).toBeInTheDocument();
  });

  it('shows honest empty and error states', () => {
    mockQueries({ list: { data: [] }, detail: {} });
    const { rerender } = render(<ResearchHistoryPage />);
    expect(screen.getByText('No research sessions yet')).toBeInTheDocument();

    mockQueries({ list: { error: new Error('Service offline') }, detail: {} });
    rerender(<ResearchHistoryPage />);
    expect(screen.getByText('Sessions unavailable')).toBeInTheDocument();
    expect(screen.getByText('Service offline')).toBeInTheDocument();
  });

  it('loads the selected session and renders its mapped conversation', async () => {
    const user = userEvent.setup();
    mockQueries({
      list: { data: [SESSION] },
      detail: { data: { session: SESSION, messages: MESSAGES } },
    });

    render(<ResearchHistoryPage />);

    expect(screen.getByText('Find low-competition niches')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Find low-competition niches/ }));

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

    render(<ResearchHistoryPage />);
    await user.click(screen.getByRole('button', { name: /Find low-competition niches/ }));

    expect(await screen.findByText('Conversation unavailable')).toBeInTheDocument();
    expect(screen.getByText('Session vanished')).toBeInTheDocument();
  });
});
