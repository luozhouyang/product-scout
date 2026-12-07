import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ResearchReport } from '@product-intelligence/contracts';
import { describe, expect, it, vi } from 'vitest';

import {
  ReportHistory,
  formatEvidenceCount,
  formatGeneratedAt,
  reportFormatLabel,
} from './report-history';

const MARKDOWN_REPORT: ResearchReport = {
  id: 'report-1',
  taskId: 'task-1',
  opportunityIds: ['opp-1', 'opp-2'],
  format: 'markdown',
  filePath: '/reports/report-1.md',
  generatedAt: '2026-12-05T10:00:00.000Z',
  evidenceIds: ['e1', 'e2', 'e3'],
};

const PDF_REPORT: ResearchReport = {
  id: 'report-2',
  taskId: 'task-2',
  opportunityIds: ['opp-3'],
  format: 'pdf',
  filePath: '/reports/report-2.pdf',
  generatedAt: '2026-12-06T12:30:00.000Z',
  evidenceIds: ['e4'],
};

describe('ReportHistory', () => {
  it('lists format, generation time, opportunities and evidence counts', () => {
    render(<ReportHistory reports={[MARKDOWN_REPORT, PDF_REPORT]} />);

    const list = screen.getByRole('list', { name: 'Reports' });
    expect(within(list).getByText('Markdown')).toBeInTheDocument();
    expect(within(list).getByText('PDF')).toBeInTheDocument();
    expect(screen.getByText(formatGeneratedAt(MARKDOWN_REPORT.generatedAt))).toBeInTheDocument();
    expect(screen.getByText('opp-1, opp-2')).toBeInTheDocument();
    expect(screen.getByText('3 evidence items')).toBeInTheDocument();
    expect(screen.getByText('1 evidence item')).toBeInTheDocument();
    expect(screen.getByText('/reports/report-1.md')).toBeInTheDocument();
  });

  it('filters reports by stored format', async () => {
    const user = userEvent.setup();
    render(<ReportHistory reports={[MARKDOWN_REPORT, PDF_REPORT]} />);

    await user.click(screen.getByRole('button', { name: 'PDF' }));

    expect(screen.getByText('report-2')).toBeInTheDocument();
    expect(screen.queryByText('report-1')).not.toBeInTheDocument();
    expect(screen.getByText('opp-3')).toBeInTheDocument();
    expect(screen.queryByText('opp-1, opp-2')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'CSV' }));
    expect(screen.getByText('No reports in this format')).toBeInTheDocument();
  });

  it('calls the export callback with the selected report', async () => {
    const user = userEvent.setup();
    const onExport = vi.fn();
    render(<ReportHistory reports={[MARKDOWN_REPORT]} onExport={onExport} />);

    await user.click(screen.getByRole('button', { name: 'Export Markdown' }));

    expect(onExport).toHaveBeenCalledWith(MARKDOWN_REPORT);
  });

  it('disables and labels only the exporting row', () => {
    render(
      <ReportHistory
        reports={[MARKDOWN_REPORT, PDF_REPORT]}
        pendingReportIds={new Set(['report-1'])}
        onExport={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Exporting…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeEnabled();
  });

  it('requires an explicit confirmation before deleting', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(<ReportHistory reports={[MARKDOWN_REPORT]} onDelete={onDelete} />);

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDelete).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(onDelete).toHaveBeenCalledWith(MARKDOWN_REPORT);
  });

  it('shows loading, empty and error states honestly', () => {
    const { rerender } = render(<ReportHistory reports={[]} isLoading />);
    expect(screen.getByText('Loading reports…')).toBeInTheDocument();

    rerender(<ReportHistory reports={[]} />);
    expect(screen.getByText('No reports yet')).toBeInTheDocument();

    rerender(<ReportHistory reports={[]} error="The reports database is offline." />);
    expect(screen.getByText('Reports unavailable')).toBeInTheDocument();
    expect(screen.getByText('The reports database is offline.')).toBeInTheDocument();
  });

  it('formats labels without inventing data', () => {
    expect(reportFormatLabel('markdown')).toBe('Markdown');
    expect(reportFormatLabel('xlsx')).toBe('XLSX');
    expect(formatEvidenceCount(0)).toBe('0 evidence items');
    expect(formatEvidenceCount(1)).toBe('1 evidence item');
    expect(formatEvidenceCount(3)).toBe('3 evidence items');
    expect(formatGeneratedAt('not-a-date')).toBe('not-a-date');
  });
});
