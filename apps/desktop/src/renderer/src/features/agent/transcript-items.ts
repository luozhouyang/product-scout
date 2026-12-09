import { isToolUIPart } from 'ai';

import type { AgentUIMessage } from './types';

export type AgentMessagePart = AgentUIMessage['parts'][number];

/** Every static or dynamic tool part in an agent message. */
export type AgentToolPart =
  | Extract<AgentMessagePart, { type: `tool-${string}` }>
  | Extract<AgentMessagePart, { type: 'dynamic-tool' }>;

export type ThinkingPart =
  | Extract<AgentMessagePart, { type: 'reasoning' }>
  | AgentToolPart;

export type TranscriptItem =
  | { type: 'thinking'; key: string; parts: ThinkingPart[] }
  | { type: 'part'; key: string; part: AgentMessagePart };

function asThinkingPart(part: AgentMessagePart): ThinkingPart | undefined {
  if (part.type === 'reasoning') {
    return part;
  }
  if (isToolUIPart(part)) {
    return part as AgentToolPart;
  }
  return undefined;
}

/**
 * Stable identity for a part. Text parts carry no id, so they fall back to the
 * owning message id plus their position; every part that has an id uses it.
 */
export function partKey(part: AgentMessagePart, messageId: string, index: number): string {
  switch (part.type) {
    case 'reasoning':
      return part.id ?? `${messageId}:reasoning:${index}`;
    case 'data-plan':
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
 * Splits one assistant message into ordered render items. Adjacent reasoning
 * and tool parts collapse into one `thinking` item; every other part is a
 * boundary and renders on its own.
 */
export function buildTranscriptItems(
  parts: AgentMessagePart[],
  messageId: string,
): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  let thinking: { key: string; parts: ThinkingPart[] } | undefined;

  const flush = (): void => {
    if (thinking === undefined) {
      return;
    }
    if (thinking.parts.length > 0) {
      items.push({ type: 'thinking', key: thinking.key, parts: thinking.parts });
    }
    thinking = undefined;
  };

  parts.forEach((part, index) => {
    const key = partKey(part, messageId, index);
    const thinkingPart = asThinkingPart(part);

    if (thinkingPart !== undefined) {
      if (thinking === undefined) {
        thinking = { key, parts: [thinkingPart] };
      } else {
        thinking.parts.push(thinkingPart);
      }
      return;
    }

    flush();
    items.push({ type: 'part', key, part });
  });

  flush();
  return items;
}
