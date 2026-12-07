import type { ReportFormat, ResearchReport } from '@product-intelligence/contracts';
import { Badge } from '@product-intelligence/ui/components/badge';
import { Button } from '@product-intelligence/ui/components/button';
import { useState } from 'react';

import { EmptyState } from '../../components/empty-state';

const FORMATS: readonly ReportFormat[] = ['markdown', 'pdf', 'csv', 'xlsx'];

const FORMAT_LABELS: Record<ReportFormat, string> = {
  markdown: 'Markdown',
  pdf: 'PDF',
  csv: 'CSV',
  xlsx: 'XLSX',
};

export function reportFormatLabel(format: ReportFormat): string {
  return FORMAT_LABELS[format];
}

export function formatGeneratedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function formatEvidenceCount(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? 'evidence item' : 'evidence items'}`;
}

function opportunitiesLabel(ids: readonly string[]): string {
  return ids.length === 0 ? 'None' : ids.join(', ');
}

export interface ReportHistoryProps {
  reports: readonly ResearchReport[];
  isLoading?: boolean | undefined;
  /** Human-readable, already-redacted error text. */
  error?: string | null | undefined;
  /** Report ids currently being re-exported; only those rows are disabled. */
  pendingReportIds?: ReadonlySet<string> | undefined;
  /** Re-export an existing report in its stored format. */
  onExport?: ((report: ResearchReport) => void) | undefined;
  /** Delete an existing report after an explicit confirmation. */
  onDelete?: ((report: ResearchReport) => void) | undefined;
}

function DeleteButton({
  report,
  onDelete,
}: {
  report: ResearchReport;
  onDelete: (report: ResearchReport) => void;
}) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <Button variant="destructive" size="sm" onClick={() => setConfirming(true)}>
        Delete
      </Button>
    );
  }

  return (
    <span className="flex items-center gap-2">
      <Button variant="destructive" size="sm" onClick={() => onDelete(report)}>
        Confirm delete
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
        Cancel
      </Button>
    </span>
  );
}

function ReportRow({
  report,
  isPending,
  onExport,
  onDelete,
}: {
  report: ResearchReport;
  isPending: boolean;
  onExport?: ((report: ResearchReport) => void) | undefined;
  onDelete?: ((report: ResearchReport) => void) | undefined;
}) {
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-border p-3" aria-busy={isPending}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{reportFormatLabel(report.format)}</Badge>
        <span className="text-xs text-muted-foreground">
          {formatGeneratedAt(report.generatedAt)}
        </span>
        <span className="font-mono text-xs text-muted-foreground">{report.id}</span>
      </div>

      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Task</dt>
          <dd className="truncate font-mono text-sm">{report.taskId}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Opportunities</dt>
          <dd className="truncate text-sm">{opportunitiesLabel(report.opportunityIds)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Evidence</dt>
          <dd className="text-sm">{formatEvidenceCount(report.evidenceIds.length)}</dd>
        </div>
      </dl>

      <code className="block break-all rounded bg-muted px-2 py-1 font-mono text-xs text-muted-foreground">
        {report.filePath}
      </code>

      {onExport === undefined && onDelete === undefined ? null : (
        <div className="flex flex-wrap items-center gap-2">
          {onExport === undefined ? null : (
            <Button
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={() => onExport(report)}
            >
              {isPending ? 'Exporting…' : `Export ${reportFormatLabel(report.format)}`}
            </Button>
          )}
          {onDelete === undefined ? null : <DeleteButton report={report} onDelete={onDelete} />}
        </div>
      )}
    </li>
  );
}

/**
 * Report history list (§15.2/§15.6).
 *
 * Reports come from `reports.list` and are filtered client-side by their stored
 * format. Missing/loading/error states are rendered explicitly; nothing is
 * synthesized when the list is empty.
 */
export function ReportHistory({
  reports,
  isLoading,
  error,
  pendingReportIds,
  onExport,
  onDelete,
}: ReportHistoryProps) {
  const [formatFilter, setFormatFilter] = useState<ReportFormat | 'all'>('all');
  const pending = pendingReportIds ?? new Set<string>();

  if (isLoading === true) {
    return <EmptyState title="Loading reports…" />;
  }

  if (error !== undefined && error !== null) {
    return <EmptyState title="Reports unavailable" description={error} />;
  }

  if (reports.length === 0) {
    return (
      <EmptyState
        title="No reports yet"
        description="Generated reports appear here with their format, evidence and file path."
      />
    );
  }

  const visibleReports =
    formatFilter === 'all' ? reports : reports.filter((report) => report.format === formatFilter);
  const emptyFormat = formatFilter === 'all' ? undefined : formatFilter;

  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Filter reports by format" className="flex flex-wrap gap-2">
        <Button
          variant={formatFilter === 'all' ? 'secondary' : 'outline'}
          size="sm"
          aria-pressed={formatFilter === 'all'}
          onClick={() => setFormatFilter('all')}
        >
          All
        </Button>
        {FORMATS.map((format) => (
          <Button
            key={format}
            variant={formatFilter === format ? 'secondary' : 'outline'}
            size="sm"
            aria-pressed={formatFilter === format}
            onClick={() => setFormatFilter(format)}
          >
            {reportFormatLabel(format)}
          </Button>
        ))}
      </div>

      {visibleReports.length === 0 ? (
        <EmptyState
          title="No reports in this format"
          description={
            emptyFormat === undefined
              ? 'No reports have been generated yet.'
              : `No ${reportFormatLabel(emptyFormat)} report has been generated yet.`
          }
        />
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Reports">
          {visibleReports.map((report) => (
            <ReportRow
              key={report.id}
              report={report}
              isPending={pending.has(report.id)}
              onExport={onExport}
              onDelete={onDelete}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
