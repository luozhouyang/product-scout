import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ExtensionSettingsPage } from './extension';

const { useIpcQueryMock, invokeIpcMock } = vi.hoisted(() => ({
  useIpcQueryMock: vi.fn(),
  invokeIpcMock: vi.fn(),
}));

vi.mock('../../hooks/use-ipc-query', () => ({
  useIpcQuery: (...args: unknown[]) => useIpcQueryMock(...args),
}));

vi.mock('../../lib/ipc', () => ({
  invokeIpc: (...args: unknown[]) => invokeIpcMock(...args),
  isIpcClientError: (value: unknown) =>
    typeof value === 'object' && value !== null && 'code' in value,
}));

const EXTENSION_ID = 'a'.repeat(32);

function mockStatus(status: unknown, options: { error?: unknown } = {}) {
  useIpcQueryMock.mockReturnValue({
    data: status,
    isLoading: false,
    error: options.error ?? null,
    refetch: vi.fn(),
  });
}

beforeEach(() => {
  useIpcQueryMock.mockReset();
  invokeIpcMock.mockReset();
});

describe('ExtensionSettingsPage', () => {
  it('shows the extension id, connection state and browser actions', () => {
    mockStatus({ installed: true, connected: true, browser: 'chrome' });

    render(<ExtensionSettingsPage extensionId={EXTENSION_ID} />);

    expect(useIpcQueryMock).toHaveBeenCalledWith('extension.getStatus');
    expect(screen.getByText(EXTENSION_ID)).toBeInTheDocument();
    expect(screen.getAllByText('Connected').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Reinstall' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Install for Chromium' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Install for Edge' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Install for Brave' })).toBeInTheDocument();
  });

  it('installs the native host for the chosen browser', async () => {
    mockStatus({ installed: false, connected: false });
    invokeIpcMock.mockResolvedValue({
      installed: true,
      manifestPath: '/home/test/NativeMessagingHosts/com.product_intelligence.host.json',
    });

    render(<ExtensionSettingsPage extensionId={EXTENSION_ID} />);
    await userEvent.click(screen.getByRole('button', { name: 'Install for Chrome' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('extension.installNativeHost', {
        browser: 'chrome',
      }),
    );
    expect(await screen.findByText(/Native host installed/)).toBeInTheDocument();
    expect(
      screen.getByText('/home/test/NativeMessagingHosts/com.product_intelligence.host.json'),
    ).toBeInTheDocument();
  });

  it('surfaces the real install error instead of claiming success', async () => {
    mockStatus({ installed: false, connected: false });
    invokeIpcMock.mockRejectedValue({
      code: 'INVALID_INPUT',
      message: 'No chrome browser profile was found',
    });

    render(<ExtensionSettingsPage extensionId={EXTENSION_ID} />);
    await userEvent.click(screen.getByRole('button', { name: 'Install for Chrome' }));

    expect(await screen.findByText('No chrome browser profile was found')).toBeInTheDocument();
    expect(screen.getByText('INVALID_INPUT')).toBeInTheDocument();
    expect(screen.queryByText(/Native host installed/)).not.toBeInTheDocument();
  });

  it('does not offer an uninstall action that silently does nothing', async () => {
    mockStatus({ installed: true, connected: false, browser: 'brave' });

    render(<ExtensionSettingsPage extensionId={EXTENSION_ID} />);
    const uninstall = screen.getByRole('button', { name: 'Uninstall' });

    expect(uninstall).toBeDisabled();
    expect(screen.getByText(/uninstall channel/)).toBeInTheDocument();
  });
});
