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

const STATUS = {
  installed: true,
  connected: true,
  browser: 'chrome',
  extensionId: EXTENSION_ID,
  browsers: [
    { browser: 'chrome', detected: true, installed: true },
    { browser: 'chromium', detected: false, installed: false },
    { browser: 'edge', detected: true, installed: false },
    { browser: 'brave', detected: true, installed: true },
  ],
};

beforeEach(() => {
  useIpcQueryMock.mockReset();
  invokeIpcMock.mockReset();
});

describe('ExtensionSettingsPage', () => {
  it('shows the persisted extension id and per-browser state', () => {
    mockStatus(STATUS);

    render(<ExtensionSettingsPage />);

    expect(useIpcQueryMock).toHaveBeenCalledWith('extension.getStatus');
    expect(screen.getByText(EXTENSION_ID)).toBeInTheDocument();
    expect(screen.getAllByText('Connected').length).toBeGreaterThan(0);
    expect(screen.getByText('Install for Edge')).toBeInTheDocument();
    expect(screen.getByText('Reinstall for Chrome')).toBeInTheDocument();
    expect(screen.getByText('Uninstall Chrome')).toBeInTheDocument();
    expect(screen.getByText('Uninstall Brave')).toBeInTheDocument();
    expect(screen.getByText('Install anyway for Chromium')).toBeInTheDocument();
  });

  it('installs the native host for the chosen browser', async () => {
    mockStatus(STATUS);
    invokeIpcMock.mockResolvedValue({
      installed: true,
      manifestPath: '/home/test/NativeMessagingHosts/com.product_intelligence.host.json',
    });

    render(<ExtensionSettingsPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Install for Edge' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('extension.installNativeHost', {
        browser: 'edge',
      }),
    );
    expect(await screen.findByText(/Native host installed/)).toBeInTheDocument();
    expect(
      screen.getByText('/home/test/NativeMessagingHosts/com.product_intelligence.host.json'),
    ).toBeInTheDocument();
  });

  it('uninstalls one browser and reports that the shared config was kept', async () => {
    mockStatus(STATUS);
    invokeIpcMock.mockResolvedValue({
      removed: true,
      manifestPath: '/home/test/NativeMessagingHosts/com.product_intelligence.host.json',
      configRemoved: false,
    });

    render(<ExtensionSettingsPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Uninstall Chrome' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('extension.uninstallNativeHost', {
        browser: 'chrome',
      }),
    );
    expect(await screen.findByText('Native host uninstalled')).toBeInTheDocument();
    expect(screen.getByText(/another browser still has a manifest/)).toBeInTheDocument();
  });

  it('persists the extension id from the settings form', async () => {
    mockStatus({ ...STATUS, extensionId: undefined });
    invokeIpcMock.mockResolvedValue({ extensionId: EXTENSION_ID });

    render(<ExtensionSettingsPage />);
    await userEvent.type(screen.getByLabelText('Extension ID'), EXTENSION_ID);
    await userEvent.click(screen.getByRole('button', { name: 'Save ID' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('extension.setExtensionId', {
        extensionId: EXTENSION_ID,
      }),
    );
  });

  it('surfaces the real install error instead of claiming success', async () => {
    mockStatus({ ...STATUS, installed: false, connected: false, browsers: [] });
    invokeIpcMock.mockRejectedValue({
      code: 'INVALID_INPUT',
      message: 'No chrome browser profile was found',
    });

    render(<ExtensionSettingsPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Install anyway for Chrome' }));

    expect(await screen.findByText('No chrome browser profile was found')).toBeInTheDocument();
    expect(screen.getByText('INVALID_INPUT')).toBeInTheDocument();
    expect(screen.queryByText(/Native host installed/)).not.toBeInTheDocument();
  });
});
