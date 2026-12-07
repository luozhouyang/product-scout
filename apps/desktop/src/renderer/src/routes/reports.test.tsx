import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ResearchReport } from '@product-intelligence/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ReportsPage } from './reports';

const { useIpcQueryMock, invokeIpcMock } = vi.hoisted(() => ({
  useIpcQueryMock: vi.fn(),
  invokeIpcMock: vi.fn(),
}));

vi.mock('../hooks/use-ipc-query', () => ({
  useIpcQuery: (...args: unknown[]) => useIpcQueryMock(...args),
}));

vi.mock('../lib/ipc', () => ({
  invokeIpc: (...args: unknown[]) => invokeIpcMock(...args),
  isIpcClientError: (value: unknown) =>
    typeof value === 'object' && value !== null && 'code' in value,
}));

const REPORT: ResearchReport = {
  id: 'report-1',
  taskId: 'task-1',
  opportunityIds: ['opp-1'],
  format: 'markdown',
  filePath: '/reports/report-1.md',
  generatedAt: '2026-12-05T10:00:00.000Z',
  evidenceIds: ['e1', 'e2'],
};

const PDF_REPORT: ResearchReport = {
  id: 'report-2',
  taskId: 'task-2',
  opportunityIds: ['opp-2'],
  format: 'pdf',
  filePath: '/reports/report-2.pdf',
  generatedAt: '2026-12-06T10:00:00.000Z',
  evidenceIds: ['e3'],
};

function mockList(
  data: ResearchReport[] | undefined,
  options: { isLoading?: boolean; error?: Error | null } = {},
) {
  useIpcQueryMock.mockReturnValue({
    data,
    isLoading: options.isLoading ?? false,
    error: options.error ?? null,
    refetch: vi.fn(),
  });
}

describe('ReportsPage', () => {
  beforeEach(() => {
    useIpcQueryMock.mockReset();
    invokeIpcMock.mockReset();
  });

  it('loads report history through the IPC contract', () => {
    mockList([REPORT]);

    render(<ReportsPage />);

    expect(useIpcQueryMock).toHaveBeenCalledWith('reports.list', { limit: 50 });
    expect(screen.getByText('opp-1')).toBeInTheDocument();
    expect(screen.getByText('2 evidence items')).toBeInTheDocument();
    expect(screen.getByText('/reports/report-1.md')).toBeInTheDocument();
  });

  it('exports a report and shows the real output path', async () => {
    const user = userEvent.setup();
    mockList([REPORT]);
    invokeIpcMock.mockResolvedValue({ ...REPORT, filePath: '/reports/regenerated-report-1.md' });

    render(<ReportsPage />);
    await user.click(screen.getByRole('button', { name: 'Export Markdown' }));

    await waitFor(() =>
      expect(invokeIpcMock).toHaveBeenCalledWith('reports.export', {
        reportId: 'report-1',
        format: 'markdown',
      }),
    );
    expect(await screen.findByText('Report exported')).toBeInTheDocument();
    expect(screen.getByText('/reports/regenerated-report-1.md')).toBeInTheDocument();
    expect(screen.getByText(/Exported in \d+ ms\./)).toBeInTheDocument();
  });

  it('describes the page as listing and re-exporting, not generating', () => {
    mockList([REPORT]);

    render(<ReportsPage />);

    expect(
      screen.getByText(
        'Review generated research reports and re-export them in their stored format.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Generate and export/)).not.toBeInTheDocument();
  });

  it('tracks pending state per report so one export cannot corrupt another', async () => {
    const user = userEvent.setup();
    mockList([REPORT, PDF_REPORT]);
    let resolveExport: ((value: ResearchReport) => void) | undefined;
    invokeIpcMock.mockReturnValue(
      new Promise<ResearchReport>((resolve) => {
        resolveExport = resolve;
      }),
    );

    render(<ReportsPage />);
    await user.click(screen.getByRole('button', { name: 'Export Markdown' }));

    expect(await screen.findByRole('button', { name: 'Exporting…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeEnabled();

    resolveExport?.({ ...REPORT, filePath: '/reports/regenerated-report-1.md' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Export Markdown' })).toBeEnabled(),
    );
  });

  it('redacts a failed export and never claims success', async () => {
    const user = userEvent.setup();
    mockList([REPORT]);
    invokeIpcMock.mockRejectedValue({
      code: 'RATE_LIMITED',
      message: 'Bearer super-secret-token was rejected while rendering',
    });

    render(<ReportsPage />);
    await user.click(screen.getByRole('button', { name: 'Export Markdown' }));

    expect(await screen.findByText('RATE_LIMITED')).toBeInTheDocument();
    expect(screen.queryByText(/super-secret-token/)).not.toBeInTheDocument();
    expect(screen.getByText(/Bearer \[REDACTED\]/)).toBeInTheDocument();
    expect(screen.queryByText('Report exported')).not.toBeInTheDocument();
  });

  it('shows honest loading, empty and error states', () => {
    mockList(undefined, { isLoading: true });
    const { rerender } = render(<ReportsPage />);
    expect(screen.getByText('Loading reports…')).toBeInTheDocument();

    mockList([]);
    rerender(<ReportsPage />);
    expect(screen.getByText('No reports yet')).toBeInTheDocument();

    mockList(undefined, { error: new Error('Reports database is offline') });
    rerender(<ReportsPage />);
    expect(screen.getByText('Reports unavailable')).toBeInTheDocument();
    expect(screen.getByText('Reports database is offline')).toBeInTheDocument();
  });
});
