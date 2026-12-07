import { ToolLoopAgent, hasToolCall, isStepCount } from 'ai';
import type { LanguageModel, ToolSet } from 'ai';

import { FINAL_TOOL, tokenBudgetStop } from './stop-conditions.ts';

export interface ResearchAgentOptions {
  model: LanguageModel;
  tools: ToolSet;
  instructions: string;
  maxSteps?: number;
  maxTokens?: number;
}

/**
 * Builds the native AI SDK tool-loop agent used for research runs.
 *
 * The loop is bounded three ways: the step count (default 12), the explicit
 * final-report tool call, and the optional token budget.
 */
export function createResearchAgent(options: ResearchAgentOptions): ToolLoopAgent<never, ToolSet> {
  return new ToolLoopAgent({
    model: options.model,
    instructions: options.instructions,
    tools: options.tools,
    stopWhen: [
      isStepCount(Math.max(1, options.maxSteps ?? 12)),
      hasToolCall(FINAL_TOOL),
      tokenBudgetStop(options.maxTokens),
    ],
    toolCallConcurrency: 1,
  });
}
