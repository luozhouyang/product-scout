import {
  ChevronDownIcon,
  DatabaseIcon,
  FileTextIcon,
  GlobeIcon,
  PlugIcon,
  SearchIcon,
  WrenchIcon,
} from 'lucide-react';
import { useState } from 'react';

import { useT, type TranslateFunction } from '../../i18n/hooks';
import { ApprovalCard } from './approval-card';
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@product-scout/ui/components/trace';
import type { AgentToolPart } from './transcript-items';
import type { ToolApprovalHandler } from './tool-approval';

const ARG_KEYS = ['query', 'url', 'path', 'keyword', 'asin', 'listingId', 'q'] as const;
const MAX_ARG_LENGTH = 40;
const MAX_PAYLOAD_LENGTH = 8_000;

export type ToolCategory = 'search' | 'web' | 'database' | 'file' | 'mcp' | 'tool';

export function humanizeToolName(name: string): string {
  const local = name.includes('__') ? (name.split('__').pop() ?? name) : name;
  return local.replaceAll('_', ' ');
}

export function toolArgSummary(input: unknown): string | undefined {
  if (input === null || typeof input !== 'object') {
    return undefined;
  }
  const record = input as Record<string, unknown>;
  for (const key of ARG_KEYS) {
    const value = record[key];
    if (typeof value === 'string' && value.trim() !== '') {
      return value.length > MAX_ARG_LENGTH ? `${value.slice(0, MAX_ARG_LENGTH)}…` : value;
    }
    if (typeof value === 'number') {
      return String(value);
    }
  }
  return undefined;
}

export function toolCategory(name: string): ToolCategory {
  if (name.startsWith('mcp__')) return 'mcp';
  if (/search|find|keyword/i.test(name)) return 'search';
  if (/http|fetch|browse|url|crawl/i.test(name)) return 'web';
  if (/db|sql|query/i.test(name)) return 'database';
  if (/file|read|write|export|import/i.test(name)) return 'file';
  return 'tool';
}

const CATEGORY_ICONS = {
  search: SearchIcon,
  web: GlobeIcon,
  database: DatabaseIcon,
  file: FileTextIcon,
  mcp: PlugIcon,
  tool: WrenchIcon,
} as const;

/** Human-readable lifecycle label; the badge-less line carries the state. */
export function toolStateLabel(state: AgentToolPart['state'], t: TranslateFunction): string {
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

function traceStatus(state: AgentToolPart['state']): 'running' | 'error' | 'pending' | undefined {
  switch (state) {
    case 'input-streaming':
    case 'input-available':
    case 'approval-responded':
      return 'running';
    case 'approval-requested':
      return 'pending';
    case 'output-error':
    case 'output-denied':
      return 'error';
    case 'output-available':
      return undefined;
  }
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

function Payload({ label, value }: { label: string; value: unknown }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const full = formatJson(value);
  const truncated = full.length > MAX_PAYLOAD_LENGTH;
  const shown = truncated && !expanded ? `${full.slice(0, MAX_PAYLOAD_LENGTH)}…` : full;

  return (
    <div className="flex flex-col gap-1">
      <p className="font-medium text-foreground">{label}</p>
      <pre className="max-h-60 overflow-auto rounded-md bg-muted/50 p-2 font-mono text-xs whitespace-pre-wrap break-words">
        {shown}
      </pre>
      {truncated && !expanded ? (
        <button
          type="button"
          className="inline-flex w-fit items-center gap-1 text-xs underline underline-offset-4"
          onClick={() => {
            setExpanded(true);
          }}
        >
          <ChevronDownIcon aria-hidden="true" className="size-3" />
          {t('agent.tool.showAll')}
        </button>
      ) : null}
    </div>
  );
}

/**
 * One tool call as a single trace line. Input and output live behind the
 * disclosure; an approval request stays outside it and is always visible.
 */
export function ToolStep({
  part,
  onApprovalResponse,
}: {
  part: AgentToolPart;
  onApprovalResponse?: ToolApprovalHandler | undefined;
}) {
  const t = useT();
  const name = part.type === 'dynamic-tool' ? part.toolName : part.type.slice('tool-'.length);
  const category = toolCategory(name);
  const Icon = CATEGORY_ICONS[category];
  const summary = 'input' in part ? toolArgSummary(part.input) : undefined;
  const input = 'input' in part ? part.input : undefined;
  const status = traceStatus(part.state);

  return (
    <div className="flex flex-col">
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine {...(status === undefined ? {} : { status })}>
            <TraceIcon>
              <Icon />
            </TraceIcon>
            <TraceTitle>
              {humanizeToolName(name)}
              {summary === undefined ? null : (
                <span className="text-muted-foreground"> · {summary}</span>
              )}
            </TraceTitle>
            <TraceDescription className="ms-auto">{toolStateLabel(part.state, t)}</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          {input === undefined ? null : <Payload label={t('agent.tool.input')} value={input} />}
          {part.state === 'output-available' ? (
            <Payload label={t('agent.tool.output')} value={part.output} />
          ) : null}
          {part.state === 'output-error' ? (
            <p role="alert" className="text-destructive">
              {part.errorText}
            </p>
          ) : null}
          {part.state === 'output-denied' ? (
            <p className="text-muted-foreground">{t('agent.tool.outputDenied')}</p>
          ) : null}
        </TraceCollapsibleContent>
      </TraceCollapsible>

      {onApprovalResponse === undefined ? null : (
        <ApprovalCard part={part} onApprovalResponse={onApprovalResponse} />
      )}
    </div>
  );
}
