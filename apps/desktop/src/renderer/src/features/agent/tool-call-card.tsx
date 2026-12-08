import { Badge } from '@product-intelligence/ui/components/badge';
import { Button } from '@product-intelligence/ui/components/button';
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from '@product-intelligence/ui/components/card';
import { useState } from 'react';

import { useT, type TranslateFunction } from '../../i18n/hooks';
import type { AgentUIMessage } from './types';

/** Callback the chat hands to a pending tool card. */
export interface ToolApprovalResponse {
  id: string;
  approved: boolean;
  reason?: string;
}

export type ToolApprovalHandler = (response: ToolApprovalResponse) => void | Promise<void>;

/** Every static or dynamic tool part in an agent message. */
export type AgentToolPart =
  | Extract<AgentUIMessage['parts'][number], { type: `tool-${string}` }>
  | Extract<AgentUIMessage['parts'][number], { type: 'dynamic-tool' }>;

type ToolState = AgentToolPart['state'];
type ToolBadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline';

function stateBadgeVariant(state: ToolState): ToolBadgeVariant {
  switch (state) {
    case 'output-available':
      return 'default';
    case 'output-error':
    case 'output-denied':
      return 'destructive';
    case 'approval-requested':
    case 'approval-responded':
      return 'outline';
    case 'input-streaming':
    case 'input-available':
      return 'secondary';
  }
}

/** Human-readable lifecycle label; the underlying state stays in the badge variant. */
function toolStateLabel(state: ToolState, t: TranslateFunction): string {
  switch (state) {
    case 'input-streaming':
      return t('agent.tool.state.inputStreaming');
    case 'input-available':
      return t('agent.tool.state.inputAvailable');
    case 'output-available':
      return t('agent.tool.state.outputAvailable');
    case 'output-error':
      return t('agent.tool.state.outputError');
    case 'output-denied':
      return t('agent.tool.state.outputDenied');
    case 'approval-requested':
      return t('agent.tool.state.approvalRequested');
    case 'approval-responded':
      return t('agent.tool.state.approvalResponded');
  }
}

/** Tool names are encoded in the part type for static tools. */
function toolName(part: AgentToolPart): string {
  return part.type === 'dynamic-tool' ? part.toolName : part.type.slice('tool-'.length);
}

function formatJson(value: unknown): string {
  if (value === undefined) {
    return '…';
  }
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

function ToolInput({ part }: { part: AgentToolPart }) {
  const t = useT();

  if (part.state === 'input-streaming') {
    return (
      <div className="flex flex-col gap-1">
        <p className="font-medium text-foreground">{t('agent.tool.input')}</p>
        <pre className="overflow-x-auto rounded-md bg-muted/50 p-2 font-mono text-xs whitespace-pre-wrap break-words text-muted-foreground">
          {part.rawInput ?? t('agent.tool.inputStreaming')}
        </pre>
      </div>
    );
  }

  // `output-error` may omit the input entirely; fall back to `rawInput` when
  // the part carries it and otherwise omit the block rather than rendering a
  // bare placeholder. Dynamic tool parts have no `rawInput` field.
  if (part.input === undefined) {
    const rawInput =
      part.state === 'output-error' && 'rawInput' in part ? part.rawInput : undefined;

    if (rawInput !== undefined) {
      return (
        <div className="flex flex-col gap-1">
          <p className="font-medium text-foreground">{t('agent.tool.input')}</p>
          <pre className="overflow-x-auto rounded-md bg-muted/50 p-2 font-mono text-xs whitespace-pre-wrap break-words">
            {formatJson(rawInput)}
          </pre>
        </div>
      );
    }

    return null;
  }

  return (
    <div className="flex flex-col gap-1">
      <p className="font-medium text-foreground">{t('agent.tool.input')}</p>
      <pre className="overflow-x-auto rounded-md bg-muted/50 p-2 font-mono text-xs whitespace-pre-wrap break-words">
        {formatJson(part.input)}
      </pre>
    </div>
  );
}

function ToolOutput({ part }: { part: AgentToolPart }) {
  const t = useT();

  if (part.state === 'output-available') {
    return (
      <div className="flex flex-col gap-1">
        <p className="font-medium text-foreground">{t('agent.tool.output')}</p>
        <pre className="overflow-x-auto rounded-md bg-muted/50 p-2 font-mono text-xs whitespace-pre-wrap break-words">
          {formatJson(part.output)}
        </pre>
      </div>
    );
  }

  if (part.state === 'output-error') {
    return (
      <p role="alert" className="text-destructive">
        {part.errorText}
      </p>
    );
  }

  if (part.state === 'output-denied') {
    return <p className="text-muted-foreground">{t('agent.tool.outputDenied')}</p>;
  }

  return null;
}

function ApprovalActions({
  part,
  onApprovalResponse,
}: {
  part: Extract<AgentToolPart, { state: 'approval-requested' }>;
  onApprovalResponse: ToolApprovalHandler;
}) {
  const t = useT();
  const [responding, setResponding] = useState(false);

  const respond = (approved: boolean): void => {
    if (responding) return;
    setResponding(true);
    // Keep the buttons disabled for the whole round trip: the chat's handler
    // returns a promise that settles once the approval update has landed.
    void Promise.resolve()
      .then(() => onApprovalResponse({ id: part.approval.id, approved }))
      .catch(() => {
        // The chat reports failures through its own error state; the buttons
        // must recover so the user can retry.
      })
      .finally(() => {
        // The part usually becomes `approval-responded` and unmounts this; the
        // reset only matters if it does not.
        setResponding(false);
      });
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" disabled={responding} onClick={() => respond(true)}>
        {t('agent.tool.approve')}
      </Button>
      <Button size="sm" variant="outline" disabled={responding} onClick={() => respond(false)}>
        {t('agent.tool.deny')}
      </Button>
      {responding ? (
        <span role="status" className="text-muted-foreground">
          {t('agent.tool.waiting')}
        </span>
      ) : null}
    </div>
  );
}

function ApprovalNotice({
  part,
  onApprovalResponse,
}: {
  part: AgentToolPart;
  onApprovalResponse?: ToolApprovalHandler | undefined;
}) {
  const t = useT();

  if (part.state === 'approval-requested') {
    return (
      <div
        role="status"
        className="flex flex-col gap-2 rounded-md border border-border bg-muted/40 px-2 py-1.5"
      >
        <div>
          <p className="font-medium text-foreground">{t('agent.tool.approval.title')}</p>
          <p className="text-muted-foreground">{t('agent.tool.approval.description')}</p>
          {part.approval.requestReason === undefined ? null : (
            <p className="mt-1 text-muted-foreground">{part.approval.requestReason}</p>
          )}
        </div>
        {onApprovalResponse === undefined ? null : (
          <ApprovalActions part={part} onApprovalResponse={onApprovalResponse} />
        )}
      </div>
    );
  }

  if (part.state === 'approval-responded') {
    return (
      <p role="status" className="text-muted-foreground">
        {part.approval.approved
          ? t('agent.tool.approval.granted')
          : t('agent.tool.approval.denied')}
      </p>
    );
  }

  return null;
}

/**
 * Renders one tool invocation: name, lifecycle state, and the input/output
 * payloads. Approval actions are rendered when the chat passes a handler;
 * standalone cards (history snapshots, tests) stay read-only.
 */
export function ToolCallCard({
  part,
  onApprovalResponse,
}: {
  part: AgentToolPart;
  onApprovalResponse?: ToolApprovalHandler | undefined;
}) {
  const t = useT();

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="min-w-0 truncate font-mono text-xs">{toolName(part)}</CardTitle>
        <CardAction>
          <Badge variant={stateBadgeVariant(part.state)}>{toolStateLabel(part.state, t)}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-xs">
        <ToolInput part={part} />
        <ToolOutput part={part} />
        <ApprovalNotice part={part} onApprovalResponse={onApprovalResponse} />
      </CardContent>
    </Card>
  );
}
