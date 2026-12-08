import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../../i18n';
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

function renderEn(ui: ReactElement): ReturnType<typeof render> {
  return render(<I18nProvider initialLocale="en">{ui}</I18nProvider>);
}

describe('NewResearchPage', () => {
  beforeEach(() => {
    useIpcQueryMock.mockReset();
    useIpcQueryMock.mockReturnValue({ data: PLATFORMS, isLoading: false, error: null });
  });

  it('selects enabled platforms by default and toggles chips', async () => {
    const user = userEvent.setup();
    renderEn(<NewResearchPage />);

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
    renderEn(<NewResearchPage />);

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
    renderEn(<NewResearchPage />);

    expect(screen.queryByTestId('agent-chat')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start research' })).toBeDisabled();
  });

  it('renders Chinese copy by default and English when requested', () => {
    const { unmount } = render(
      <I18nProvider initialLocale="zh-CN">
        <NewResearchPage />
      </I18nProvider>,
    );

    expect(screen.getByRole('heading', { name: '新建研究' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '研究目标' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '开始研究' })).toBeInTheDocument();
    expect(screen.getByText('平台')).toBeInTheDocument();

    unmount();
    renderEn(<NewResearchPage />);

    expect(screen.getByRole('heading', { name: 'New Research' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Research goal' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start research' })).toBeInTheDocument();
  });
});
