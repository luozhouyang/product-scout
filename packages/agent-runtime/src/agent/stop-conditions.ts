import type { StopCondition, ToolSet } from 'ai';

/** Tool name that, when called, ends the research loop. */
export const FINAL_TOOL = 'generate_research_report';

/**
 * Stops the tool loop once the accumulated token usage of all completed steps
 * reaches `maxTokens`. Without a configured budget this condition never stops
 * the loop; the step-count and final-tool conditions still bound it.
 */
export function tokenBudgetStop(maxTokens: number | undefined): StopCondition<ToolSet> {
  return ({ steps }) => {
    if (maxTokens === undefined) return false;
    const used = steps.reduce((sum, step) => sum + (step.usage?.totalTokens ?? 0), 0);
    return used >= maxTokens;
  };
}
