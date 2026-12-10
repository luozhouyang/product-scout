import type { StopCondition, ToolSet } from 'ai';

/** Tool whose successful result ends the research tool loop. */
export const FINAL_TOOL = 'finalize_research';

const PUBLISHED_STATUSES = new Set(['published', 'inconclusive']);

function statusOf(value: unknown): string | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  const status = (value as { status?: unknown }).status;
  return typeof status === 'string' ? status : undefined;
}

function statusFromText(text: string): string | undefined {
  try {
    return statusOf(JSON.parse(text));
  } catch {
    return undefined;
  }
}

/**
 * Reads the publish status from a tool result, accepting both shapes the
 * runtime sees: the raw ResearchPublishResult returned by in-process tools and
 * the MCP envelope (`structuredContent`, a JSON `content` text part, or a
 * `toolResult` payload). Returns undefined when no status can be found, so an
 * unrelated tool result never counts as a successful publish.
 */
export function readPublishStatus(output: unknown, seen = new Set<object>()): string | undefined {
  const direct = statusOf(output);
  if (direct !== undefined) return direct;
  if (output === null || typeof output !== 'object') return undefined;
  if (seen.has(output)) return undefined;
  seen.add(output);

  const wrapped = output as {
    structuredContent?: unknown;
    content?: unknown;
    toolResult?: unknown;
  };

  const structured = readPublishStatus(wrapped.structuredContent, seen);
  if (structured !== undefined) return structured;

  const nested = readPublishStatus(wrapped.toolResult, seen);
  if (nested !== undefined) return nested;

  if (Array.isArray(wrapped.content)) {
    for (const part of wrapped.content) {
      if (part === null || typeof part !== 'object') continue;
      const { type, text } = part as { type?: unknown; text?: unknown };
      if (type !== 'text' || typeof text !== 'string') continue;
      const parsed = statusFromText(text);
      if (parsed !== undefined) return parsed;
    }
  }

  return undefined;
}

/**
 * Stops the loop only once the last step's finalize_research call reports a
 * terminal publish status. A refused publish keeps the loop running so the
 * agent can collect more evidence or publish an inconclusive report.
 */
export const researchFinalized: StopCondition<ToolSet> = ({ steps }) => {
  const last = steps.at(-1);
  const finalized = last?.toolResults.find((result) => result.toolName === FINAL_TOOL);
  const status = readPublishStatus(finalized?.output);
  return status !== undefined && PUBLISHED_STATUSES.has(status);
};

/**
 * Stops the tool loop once the accumulated token usage of all completed steps
 * reaches maxTokens. Without a configured budget this condition never stops
 * the loop; the step-count and publish conditions still bound it.
 */
export function tokenBudgetStop(maxTokens?: number): StopCondition<ToolSet> {
  return ({ steps }) => {
    if (maxTokens === undefined) return false;
    const used = steps.reduce((sum, step) => sum + (step.usage?.totalTokens ?? 0), 0);
    return used >= maxTokens;
  };
}
