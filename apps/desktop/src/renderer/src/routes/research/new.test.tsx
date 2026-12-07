import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NewResearchPage } from './new';

const { useIpcQueryMock } = vi.hoisted(() => ({ useIpcQueryMock: vi.fn() }));

vi.mock('../../hooks/use-ipc-query', () => ({
  useIpcQuery: (...args: unknown[]) => useIpcQueryMock(...args),
}));

vi.mock('../../features/agent/agent-chat', () => ({
  AgentChat: ({ sessionId, initialPrompt }: { sessionId: string; initialPrompt?: string }) => (
    <div data-testid="agent-chat" data-session-id={sessionId}>
      {initialPrompt ?? ''}
    </div>
  ),
}));

const PLATFORMS = [
  { id: 'etsy', name: 'etsy', displayName: 'Etsy', enabled: true },
  { id: 'temu', name: 'temu', displayName: 'Temu', enabled: false },
];

describe('NewResearchPage', () => {
  beforeEach(() => {
    useIpcQueryMock.mockReset();
    useIpcQueryMock.mockReturnValue({ data: PLATFORMS, isLoading: false, error: null });
  });

  it('selects enabled platforms by default and toggles chips', async () => {
    const user = userEvent.setup();
    render(<NewResearchPage />);

    const etsy = screen.getByRole('button', { name: 'Etsy' });
    const temu = screen.getByRole('button', { name: 'Temu' });
    expect(etsy).toHaveAttribute('aria-pressed', 'true');
    expect(temu).toHaveAttribute('aria-pressed', 'false');

    await user.click(etsy);
    expect(etsy).toHaveAttribute('aria-pressed', 'false');

    await user.click(temu);
    expect(temu).toHaveAttribute('aria-pressed', 'true');
  });

  it('submits the goal and renders the agent chat for a new session', async () => {
    const user = userEvent.setup();
    render(<NewResearchPage />);

    await user.type(screen.getByRole('textbox', { name: 'Research goal' }), 'Find wall art niches');
    await user.click(screen.getByRole('button', { name: 'Start research' }));

    const chat = await screen.findByTestId('agent-chat');
    expect(chat).toHaveTextContent('Find wall art niches');
    expect(chat).toHaveTextContent('Etsy');
    expect(chat.dataset['sessionId']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it('leaves the chat unmounted until the goal is submitted', () => {
    render(<NewResearchPage />);

    expect(screen.queryByTestId('agent-chat')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start research' })).toBeDisabled();
  });
});
