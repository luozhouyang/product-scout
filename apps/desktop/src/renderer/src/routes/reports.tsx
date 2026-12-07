import type { ResearchReport } from '@product-intelligence/contracts';
import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useState } from 'react';

import { PageHeader } from '../components/page-header';
import { PageShell } from '../components/page-shell';
import { redactFailureReason } from '../components/task-diagnostics';
import { ReportHistory } from '../features/reports/report-history';
import { useIpcQuery } from '../hooks/use-ipc-query';
import { invokeIpc, isIpcClientError } from '../lib/ipc';

interface ExportError {
  code?: string;
  message: string;
}

function toExportError(error: unknown): ExportError {
  const rawMessage =
    isIpcClientError(error) || error instanceof Error
      ? error.message
      : 'The report could not be exported.';
  const message = redactFailureReason(rawMessage) ?? 'The report could not be exported.';

  if (isIpcClientError(error)) {
    return { code: error.code, message };
  }
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return {
    ...(typeof code === 'string' && code.length > 0 ? { code } : {}),
    message,
  };
}

function listErrorText(error: Error | null): string | null {
  if (error === null) {
    return null;
  }
  return redactFailureReason(error.message) ?? 'The reports list could not be loaded.';
}

/**
 * Reports route (§15.6).
 *
 * The list comes from `reports.list`; re-exporting a report calls
 * `reports.export` with the report's stored format. The returned record carries
 * the real file path, which is shown on success. Failures are redacted before
 * they reach the UI so credentials in an upstream message never leak.
 */
export function ReportsPage() {
  const listQuery = useIpcQuery('reports.list', { limit: 50 });
  const [exported, setExported] = useState<ResearchReport | undefined>(undefined);
  const [exportError, setExportError] = useState<ExportError | undefined>(undefined);
  const [pendingReportId, setPendingReportId] = useState<string | undefined>(undefined);

  const exportReport = (report: ResearchReport): void => {
    setPendingReportId(report.id);
    setExported(undefined);
    setExportError(undefined);
    void (async () => {
      try {
        const result = await invokeIpc('reports.export', {
          reportId: report.id,
          format: report.format,
        });
        setExported(result);
      } catch (error) {
        setExportError(toExportError(error));
      } finally {
        setPendingReportId(undefined);
      }
    })();
  };

  return (
    <PageShell>
      <PageHeader
        title="Reports"
        description="Generate and export research reports with their supporting evidence."
      />

      {exported === undefined ? null : (
        <Alert>
          <CircleCheck />
          <AlertTitle>Report exported</AlertTitle>
          <AlertDescription>
            <p>Written to:</p>
            <code className="mt-1 block break-all rounded bg-muted px-2 py-1 font-mono text-xs">
              {exported.filePath}
            </code>
          </AlertDescription>
        </Alert>
      )}

      {exportError === undefined ? null : (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>{exportError.code ?? 'Export failed'}</AlertTitle>
          <AlertDescription>{exportError.message}</AlertDescription>
        </Alert>
      )}

      {pendingReportId === undefined ? null : (
        <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
          Exporting report…
        </p>
      )}

      <ReportHistory
        reports={listQuery.data ?? []}
        isLoading={listQuery.isLoading}
        error={listErrorText(listQuery.error)}
        onExport={exportReport}
      />
    </PageShell>
  );
}
