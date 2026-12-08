import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider, type Locale } from '../../i18n';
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

function renderSettings(locale: Locale = 'zh-CN') {
  return render(
    <I18nProvider initialLocale={locale}>
      <ExtensionSettingsPage />
    </I18nProvider>,
  );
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
  window.localStorage.clear();
});

describe('ExtensionSettingsPage', () => {
  it('shows the persisted extension id and per-browser state', () => {
    mockStatus(STATUS);

    renderSettings();

    expect(useIpcQueryMock).toHaveBeenCalledWith('extension.getStatus');
    expect(screen.getByText(EXTENSION_ID)).toBeInTheDocument();
    expect(screen.getAllByText('已连接').length).toBeGreaterThan(0);
    expect(screen.getByText('为 Edge 安装')).toBeInTheDocument();
    expect(screen.getByText('重新安装 Chrome')).toBeInTheDocument();
    expect(screen.getByText('卸载 Chrome')).toBeInTheDocument();
    expect(screen.getByText('卸载 Brave')).toBeInTheDocument();
    expect(screen.getByText('仍要为 Chromium 安装')).toBeInTheDocument();
  });

  it('renders English copy with the same browser state', () => {
    mockStatus(STATUS);

    renderSettings('en');

    expect(screen.getByRole('heading', { name: 'Browser Extension' })).toBeInTheDocument();
    expect(screen.getAllByText('Connected').length).toBeGreaterThan(0);
    expect(screen.getByText('Install for Edge')).toBeInTheDocument();
    expect(screen.getByText('Reinstall for Chrome')).toBeInTheDocument();
    expect(screen.getByText('Uninstall Chrome')).toBeInTheDocument();
    expect(screen.getByText('Install anyway for Chromium')).toBeInTheDocument();
  });

  it('installs the native host for the chosen browser', async () => {
    mockStatus(STATUS);
    invokeIpcMock.mockResolvedValue({
      installed: true,
      manifestPath: '/home/test/NativeMessagingHosts/com.product_intelligence.host.json',
    });

    renderSettings();
    await userEvent.click(screen.getByRole('button', { name: '为 Edge 安装' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('extension.installNativeHost', {
        browser: 'edge',
      }),
    );
    expect(await screen.findByText(/原生主机已安装/)).toBeInTheDocument();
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

    renderSettings();
    await userEvent.click(screen.getByRole('button', { name: '卸载 Chrome' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('extension.uninstallNativeHost', {
        browser: 'chrome',
      }),
    );
    expect(await screen.findByText('原生主机已卸载')).toBeInTheDocument();
    expect(screen.getByText(/另一个浏览器仍有清单/)).toBeInTheDocument();
  });

  it('persists the extension id from the settings form', async () => {
    mockStatus({ ...STATUS, extensionId: undefined });
    invokeIpcMock.mockResolvedValue({ extensionId: EXTENSION_ID });

    renderSettings();
    await userEvent.type(screen.getByRole('textbox', { name: '扩展 ID' }), EXTENSION_ID);
    await userEvent.click(screen.getByRole('button', { name: '保存 ID' }));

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

    renderSettings();
    await userEvent.click(screen.getByRole('button', { name: '仍要为 Chrome 安装' }));

    expect(await screen.findByText('No chrome browser profile was found')).toBeInTheDocument();
    expect(screen.getByText('INVALID_INPUT')).toBeInTheDocument();
    expect(screen.queryByText(/原生主机已安装/)).not.toBeInTheDocument();
  });
});
