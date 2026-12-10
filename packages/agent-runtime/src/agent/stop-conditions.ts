import type { StopCondition, ToolSet } from 'ai';

/** Tool whose successful result ends the research tool loop. */
export const FINAL_TOOL = 'finalize_research';

const PUBLISHED_STATUSES = new Set(['published', 'inconclusive']);

/**
 * Stops the loop only once the last step's finalize_research call reports a
 * terminal publish status. A refused publish keeps the loop running so the
 * agent can collect more evidence or publish an inconclusive report.
 */
export const researchFinalized: StopCondition<ToolSet> = ({ steps }) => {
  const last = steps.at(-1);
  const finalized = last?.toolResults.find((result) => result.toolName === FINAL_TOOL);
  const status = (finalized?.output as { status?: string } | undefined)?.status;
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
