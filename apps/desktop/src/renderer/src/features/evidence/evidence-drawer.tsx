import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import { Badge } from '@product-intelligence/ui/components/badge';
import { Card, CardContent } from '@product-intelligence/ui/components/card';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@product-intelligence/ui/components/sheet';
import type { Evidence } from '@product-intelligence/contracts';
import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { EmptyState } from '../../components/empty-state';
import { redactFailureReason } from '../../components/task-diagnostics';
import { useIpcQuery } from '../../hooks/use-ipc-query';

const MISSING = '—';

export function formatEvidenceTime(value: string | undefined): string {
  if (value === undefined || value === '') {
    return MISSING;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function formatEvidenceConfidence(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    return 'Not reported';
  }
  const percent = value <= 1 ? value * 100 : value;
  return `${Math.round(percent)}%`;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' && code !== '' ? code : undefined;
  }
  return undefined;
}

function errorMessage(error: unknown): string {
  const raw =
    error instanceof Error && error.message !== ''
      ? error.message
      : 'The evidence record could not be loaded.';
  return redactFailureReason(raw) ?? 'The evidence record could not be loaded.';
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm text-foreground">{children}</dd>
    </div>
  );
}

function EvidenceDetails({ evidence }: { evidence: Evidence }) {
  return (
    <Card size="sm">
      <CardContent>
        <dl className="grid grid-cols-1 gap-3" aria-label="Evidence details">
          <Field label="Source type">
            <Badge variant="outline">{evidence.sourceType}</Badge>
          </Field>
          <Field label="Source URL">
            {evidence.sourceUrl === undefined ? (
              <span className="text-muted-foreground">{MISSING}</span>
            ) : (
              <a
                href={evidence.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="break-all text-primary underline-offset-4 hover:underline"
              >
                {evidence.sourceUrl}
              </a>
            )}
          </Field>
          <Field label="Observed at">
            {evidence.observedAt === undefined ? (
              <span className="text-muted-foreground">{MISSING}</span>
            ) : (
              <time dateTime={evidence.observedAt}>{formatEvidenceTime(evidence.observedAt)}</time>
            )}
          </Field>
          <Field label="Collected at">
            <time dateTime={evidence.collectedAt}>{formatEvidenceTime(evidence.collectedAt)}</time>
          </Field>
          <Field label="Raw value">
            {evidence.rawValue === undefined ? (
              <span className="text-muted-foreground">{MISSING}</span>
            ) : (
              <code className="block whitespace-pre-wrap rounded bg-muted px-2 py-1 font-mono text-xs">
                {evidence.rawValue}
              </code>
            )}
          </Field>
          <Field label="Normalized value">
            {evidence.normalizedValue === undefined ? (
              <span className="text-muted-foreground">{MISSING}</span>
            ) : (
              <code className="block whitespace-pre-wrap rounded bg-muted px-2 py-1 font-mono text-xs">
                {evidence.normalizedValue}
              </code>
            )}
          </Field>
          <Field label="Methodology">
            {evidence.methodology === undefined ? (
              <span className="text-muted-foreground">{MISSING}</span>
            ) : (
              evidence.methodology
            )}
          </Field>
          <Field label="Confidence">
            <Badge variant="secondary">{formatEvidenceConfidence(evidence.confidence)}</Badge>
          </Field>
          <Field label="Evidence id">
            <code className="break-all font-mono text-xs">{evidence.id}</code>
          </Field>
        </dl>
      </CardContent>
    </Card>
  );
}

function EvidenceBody({ evidenceId }: { evidenceId: string }) {
  const { data, error, isLoading } = useIpcQuery('evidence.get', { evidenceId });

  if (isLoading && data === undefined) {
    return <EmptyState title="Loading evidence…" />;
  }

  if (error !== null && error !== undefined) {
    const code = errorCode(error);
    return (
      <div className="flex flex-col gap-2">
        {code === undefined ? null : <Badge variant="destructive">{code}</Badge>}
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>
            {code === 'NOT_IMPLEMENTED'
              ? 'Evidence retrieval is not implemented'
              : 'Evidence unavailable'}
          </AlertTitle>
          <AlertDescription>{errorMessage(error)}</AlertDescription>
        </Alert>
      </div>
    );
  }

  if (data === undefined) {
    return <EmptyState title="Evidence unavailable" />;
  }

  return <EvidenceDetails evidence={data} />;
}

export interface EvidenceDrawerProps {
  open: boolean;
  /** Persisted evidence id; the query only runs while the drawer is open. */
  evidenceId: string | undefined;
  onOpenChange: (open: boolean) => void;
}

/**
 * Right-hand evidence drawer (§15.5).
 *
 * The body mounts only while the drawer is open, so `evidence.get` is never
 * queried for a closed unstyled panel. Errors are redacted before rendering and
 * only persisted fields are displayed.
 */
export function EvidenceDrawer({ open, evidenceId, onOpenChange }: EvidenceDrawerProps) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
      }}
    >
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Evidence</SheetTitle>
          <SheetDescription>
            Persisted source record behind this conclusion. Values are shown exactly as stored.
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4 pb-4">
          {evidenceId === undefined ? (
            <EmptyState
              title="No evidence selected"
              description="Choose an evidence link to inspect its persisted source record."
            />
          ) : (
            <EvidenceBody evidenceId={evidenceId} />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
