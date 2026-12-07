import { Badge } from '@product-intelligence/ui/components/badge';

export type TaskStepStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';

export interface TaskStepDiagnostics {
  id: string;
  name: string;
  status: TaskStepStatus;
  /** Wall-clock duration for this step. */
  durationMs?: number | undefined;
  inputCount?: number | undefined;
  outputCount?: number | undefined;
  source?: string | undefined;
  /** Redacted failure reason (code preferred over raw message). */
  errorCode?: string | undefined;
  retryCount?: number | undefined;
  /** Fraction between 0 and 1, or an already-normalized percentage. */
  confidence?: number | undefined;
}

export interface TaskDiagnosticsData {
  taskId: string;
  /** Human-readable label of the step that is currently executing. */
  currentStep?: string | undefined;
  /** Total elapsed execution time. */
  durationMs?: number | undefined;
  inputCount?: number | undefined;
  outputCount?: number | undefined;
  /** Data sources that fed this task (connector/platform/URL labels). */
  sources?: readonly string[] | undefined;
  failureReason?: string | undefined;
  retryCount?: number | undefined;
  /** Fraction between 0 and 1, or an already-normalized percentage. */
  confidence?: number | undefined;
  steps?: readonly TaskStepDiagnostics[] | undefined;
}

const EMPTY = '—';

export function formatDuration(durationMs: number | undefined): string {
  if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) {
    return EMPTY;
  }
  if (durationMs < 1_000) {
    return `${Math.round(durationMs)} ms`;
  }
  if (durationMs < 60_000) {
    return `${(durationMs / 1_000).toFixed(1)} s`;
  }
  const minutes = Math.floor(durationMs / 60_000);
  const seconds = Math.round((durationMs % 60_000) / 1_000);
  return `${minutes}m ${seconds}s`;
}

export function formatConfidence(confidence: number | undefined): string {
  if (confidence === undefined || !Number.isFinite(confidence) || confidence < 0) {
    return EMPTY;
  }
  const percent = confidence <= 1 ? confidence * 100 : confidence;
  return `${Math.round(percent)}%`;
}

function count(value: number | undefined): string {
  return value === undefined ? EMPTY : value.toLocaleString();
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-sm">{value}</dd>
    </div>
  );
}

function statusVariant(status: TaskStepStatus): 'destructive' | 'secondary' | 'outline' {
  if (status === 'failed') {
    return 'destructive';
  }
  return status === 'completed' ? 'secondary' : 'outline';
}

/**
 * Read-only task observability panel (§18.3).
 *
 * The current running-task route is still a Task 1.6 placeholder, so this
 * component is the integration point for the future `research.get`/progress
 * data: render it with a `TaskDiagnosticsData` built from the task plus its
 * step records. It never derives or invents missing values.
 */
export function TaskDiagnostics({ task }: { task: TaskDiagnosticsData }) {
  return (
    <section className="space-y-4" aria-label="Task diagnostics">
      <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border p-3 sm:grid-cols-3">
        <Field label="Current step" value={task.currentStep ?? EMPTY} />
        <Field label="Elapsed" value={formatDuration(task.durationMs)} />
        <Field label="Inputs" value={count(task.inputCount)} />
        <Field label="Outputs" value={count(task.outputCount)} />
        <Field label="Data sources" value={task.sources?.join(', ') ?? EMPTY} />
        <Field label="Retries" value={count(task.retryCount)} />
        <Field label="Confidence" value={formatConfidence(task.confidence)} />
        <Field label="Failure reason" value={task.failureReason ?? EMPTY} />
        <Field label="Task" value={task.taskId} />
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
                <Field label="Inputs" value={count(step.inputCount)} />
                <Field label="Outputs" value={count(step.outputCount)} />
                <Field label="Source" value={step.source ?? EMPTY} />
                <Field label="Error" value={step.errorCode ?? EMPTY} />
                <Field label="Retries" value={count(step.retryCount)} />
                <Field label="Confidence" value={formatConfidence(step.confidence)} />
              </dl>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
