import { isToolUIPart } from 'ai';

import { EvidenceCitations } from './evidence-citations';
import { PlanTimeline } from './plan-timeline';
import { ToolCallCard, type ToolApprovalHandler } from './tool-call-card';
import type { AgentUIMessage } from './types';

type AgentMessagePart = AgentUIMessage['parts'][number];

/** Only schemes the main window can open are rendered as links. */
function isHttpUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Stable identity for a part. Text parts carry no id, so they fall back to the
 * owning message id plus their position; every part that has an id uses it.
 */
function partKey(part: AgentMessagePart, messageId: string, index: number): string {
  switch (part.type) {
    case 'reasoning':
      return part.id ?? `${messageId}:reasoning:${index}`;
    case 'data-plan':
      // `data` is typed, but persisted/streamed JSON can be malformed.
      return part.id ?? `${messageId}:plan:${part.data?.planId ?? 'unknown'}:${index}`;
    case 'data-evidence':
      return part.id ?? `${messageId}:evidence:${index}`;
    case 'source-url':
      return part.sourceId;
    default:
      return isToolUIPart(part) ? part.toolCallId : `${messageId}:${part.type}:${index}`;
  }
}

/**
 * Renders the parts of an agent message in order. Unknown or unsupported parts
 * (files, step boundaries, custom provider content) are ignored rather than
 * rendered as placeholder noise.
 */
export function MessageParts({
  message,
  onApprovalResponse,
}: {
  message: AgentUIMessage;
  onApprovalResponse?: ToolApprovalHandler | undefined;
}) {
  return (
    <div className="flex flex-col gap-2">
      {message.parts.map((part, index) => {
        const key = partKey(part, message.id, index);

        if (part.type === 'text') {
          return (
            <p key={key} className="text-sm leading-6 whitespace-pre-wrap break-words">
              {part.text}
            </p>
          );
        }

        if (part.type === 'reasoning') {
          return (
            <pre
              key={key}
              className="overflow-x-auto rounded-md bg-muted/50 p-2 text-xs whitespace-pre-wrap break-words text-muted-foreground"
            >
              {part.text}
            </pre>
          );
        }

        if (part.type === 'data-plan') {
          return <PlanTimeline key={key} plan={part.data} />;
        }

        if (part.type === 'data-evidence') {
          return <EvidenceCitations key={key} evidence={part.data} />;
        }

        if (part.type === 'source-url') {
          const label = part.title ?? part.url;

          // The main window only opens http(s); other schemes (javascript:,
          // file:, mailto:…) stay as selectable text instead of a link.
          if (!isHttpUrl(part.url)) {
            return (
              <span
                key={key}
                title={part.url}
                className="text-sm break-all text-muted-foreground select-text"
              >
                {label}
              </span>
            );
          }

          return (
            <a
              key={key}
              href={part.url}
              target="_blank"
              rel="noreferrer"
              className="text-sm text-primary underline underline-offset-4 hover:text-primary/80"
            >
              {label}
            </a>
          );
        }

        return isToolUIPart(part) ? (
          <ToolCallCard key={key} part={part} onApprovalResponse={onApprovalResponse} />
        ) : null;
      })}
    </div>
  );
}
