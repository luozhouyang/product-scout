import type { TaskStatus } from '@product-intelligence/contracts';
import { Badge } from '@product-intelligence/ui/components/badge';

import { formatDuration } from '../../components/task-diagnostics';

const EMPTY = '—';

export interface TaskMonitorStep {
  id: string;
  name: string;
  status: TaskStatus;
  /** How many times this step was retried before its current status. */
  retryCount?: number | undefined;
  /** Wall-clock duration for this step. */
  durationMs?: number | undefined;
  /** Redacted failure code (preferred over a raw message). */
  errorCode?: string | undefined;
  /** Data sources this step read from. */
  sources?: readonly string[] | undefined;
  /** Fraction between 0 and 1, or an already-normalized percentage. */
  confidence?: number | undefined;
}

export interface TaskMonitorTask {
  id: string;
  status: TaskStatus;
  /** Per-step records, when the data source exposes them. */
  steps?: readonly TaskMonitorStep[] | undefined;
  /** Data sources that fed the whole task. */
  sources?: readonly string[] | undefined;
  retryCount?: number | undefined;
  durationMs?: number | undefined;
  errorCode?: string | undefined;
  /** Fraction between 0 and 1, or an already-normalized percentage. */
  confidence?: number | undefined;
}

export interface TaskMonitorProps {
  task: TaskMonitorTask;
}

/** Renders a retry count with the exact wording the diagnostics spec uses. */
export function formatRetryLabel(retryCount: number | undefined): string {
  if (retryCount === undefined || !Number.isInteger(retryCount) || retryCount < 0) {
    return EMPTY;
  }
  return `${retryCount} ${retryCount === 1 ? 'retry' : 'retries'}`;
}

/** Renders a confidence fraction as `72% confidence`; never invents a value. */
export function formatConfidenceLabel(confidence: number | undefined): string {
  if (confidence === undefined || !Number.isFinite(confidence) || confidence < 0) {
    return EMPTY;
  }
  const percent = confidence <= 1 ? confidence * 100 : confidence;
  return `${Math.round(percent)}% confidence`;
}

function statusVariant(status: TaskStatus): 'destructive' | 'secondary' | 'outline' {
  if (status === 'failed') {
    return 'destructive';
  }
  return status === 'completed' ? 'secondary' : 'outline';
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-sm">{value}</dd>
    </div>
  );
}

function SourceLabels({ sources }: { sources: readonly string[] | undefined }) {
  if (sources === undefined || sources.length === 0) {
    return <span className="text-sm">{EMPTY}</span>;
  }
  return (
    <span className="flex flex-wrap gap-1">
      {sources.map((source) => (
        <Badge key={source} variant="outline">
          {source}
        </Badge>
      ))}
    </span>
  );
}

/**
 * Read-only task monitor (§18.3).
 *
 * It renders only the fields supplied by the caller: steps, retries, durations,
 * source labels, failure codes and confidence. When no step records exist it
 * says so instead of deriving progress from unrelated numbers.
 */
export function TaskMonitor({ task }: TaskMonitorProps) {
  return (
    <section className="space-y-4" aria-label="Task monitor">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-medium text-foreground">Task monitor</h2>
        <Badge variant={statusVariant(task.status)}>{task.status}</Badge>
        <span className="truncate font-mono text-xs text-muted-foreground">{task.id}</span>
      </header>

      <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border p-3 sm:grid-cols-3">
        <Field label="Retries" value={formatRetryLabel(task.retryCount)} />
        <Field label="Elapsed" value={formatDuration(task.durationMs)} />
        <Field label="Confidence" value={formatConfidenceLabel(task.confidence)} />
        <Field label="Error code" value={task.errorCode ?? EMPTY} />
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Sources</dt>
          <dd className="text-sm">
            <SourceLabels sources={task.sources} />
          </dd>
        </div>
      </dl>

      {task.steps === undefined || task.steps.length === 0 ? (
        <p className="text-sm text-muted-foreground">No step records yet.</p>
      ) : (
        <ol className="space-y-2" aria-label="Task steps">
          {task.steps.map((step) => (
            <li key={step.id} className="rounded-lg border border-border p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium">{step.name}</span>
                <Badge variant={statusVariant(step.status)}>{step.status}</Badge>
              </div>
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Field label="Duration" value={formatDuration(step.durationMs)} />
                <Field label="Retries" value={formatRetryLabel(step.retryCount)} />
                <Field label="Confidence" value={formatConfidenceLabel(step.confidence)} />
                <Field label="Error code" value={step.errorCode ?? EMPTY} />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Sources</dt>
                  <dd className="text-sm">
                    <SourceLabels sources={step.sources} />
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
