'use client';

import type * as React from 'react';
import { WrenchIcon } from 'lucide-react';

import { CodeBlock, CodeBlockContent } from '@product-scout/ui/components/code-block';
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
  type TraceStatus,
} from '@product-scout/ui/components/trace';

export type ToolState =
  | 'input-streaming'
  | 'input-available'
  | 'approval-requested'
  | 'approval-responded'
  | 'output-available'
  | 'output-error'
  | 'output-denied';

type ToolProps = {
  title: React.ReactNode;
  state?: ToolState;
  input?: unknown;
  output?: unknown;
  errorText?: React.ReactNode;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
};

function stateStatus(state: ToolState | undefined, streaming: boolean): TraceStatus | undefined {
  switch (state) {
    case 'output-error':
      return 'error';
    case 'input-streaming':
    case 'input-available':
    case 'approval-responded':
      return streaming ? 'running' : 'error';
    case 'approval-requested':
      return 'pending';
    default:
      return undefined;
  }
}

function outputText(output: unknown, errorText: React.ReactNode) {
  if (errorText !== undefined) return errorText;
  if (typeof output === 'string') return output;
  if (output === undefined || output === null) return '';
  return JSON.stringify(output, null, 2);
}

function Tool({ title, state, output, errorText, icon, defaultOpen, className }: ToolProps) {
  const failed = state === 'output-error';
  const denied = state === 'output-denied';
  const hasOutput =
    state === 'output-available' ||
    state === 'output-error' ||
    (state === undefined && output !== undefined);
  const status = stateStatus(state, true);
  const line = (
    <TraceLine
      {...(failed ? { status: 'error' as const } : status === undefined ? {} : { status })}
    >
      <TraceIcon>{icon ?? <WrenchIcon />}</TraceIcon>
      <TraceTitle>{title}</TraceTitle>
    </TraceLine>
  );

  if (denied) {
    return (
      <Trace className={className}>
        <TraceLine>
          <TraceIcon>{icon ?? <WrenchIcon />}</TraceIcon>
          <TraceTitle>{title}</TraceTitle>
        </TraceLine>
      </Trace>
    );
  }

  if (!hasOutput) {
    return <Trace className={className}>{line}</Trace>;
  }

  return (
    <Trace className={className}>
      <TraceCollapsible defaultOpen={defaultOpen ?? failed}>
        <TraceCollapsibleTrigger>
          <TraceLine {...(failed ? { status: 'error' as const } : {})}>
            <TraceIcon>{icon ?? <WrenchIcon />}</TraceIcon>
            <TraceTitle>{title}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <CodeBlock size="sm" variant={failed ? 'destructive' : 'default'}>
            <CodeBlockContent wrap className="max-h-64">
              {outputText(output, errorText)}
            </CodeBlockContent>
          </CodeBlock>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

export { Tool };
export type { ToolProps };
