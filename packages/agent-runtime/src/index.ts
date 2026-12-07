/**
 * Agent runtime package (spec §13.1–13.2, §13.5).
 *
 * The runtime wires four injected pieces together: a model-backed research
 * planner, a bounded plan executor running the AI SDK tool loop, resumable
 * session memory, and a tool provider (the MCP in-process client in the desktop
 * app). Nothing here reads environment variables, opens a database, or calls a
 * network API on its own.
 */

export { mapStreamToAgentEvents, type MapStreamOptions } from './agent/events.ts';
export {
  createResearchAgent,
  type ResearchAgentOptions,
  type ResearchAgentToolApproval,
} from './agent/research-agent.ts';
export { FINAL_TOOL, tokenBudgetStop } from './agent/stop-conditions.ts';
export { createAgentTools } from './agent/tools.ts';
export {
  AgentExecutor,
  DEFAULT_TOOL_TIMEOUT_MS,
  type AgentExecutorOptions,
  type AgentRunOptions,
  type ToolCallContext,
  type ToolDefinition,
  type ToolProvider,
} from './executor/task-executor.ts';
export {
  InMemoryAgentMemoryStore,
  SessionMemory,
  type AgentMemoryStore,
  type AppendMessageOptions,
  type FinishToolCallInput,
  type RecordToolCallInput,
  type SessionMemoryOptions,
  type SessionSnapshot,
} from './memory/session-memory.ts';
export { modelError, normalizeModelError, type ModelErrorOptions } from './model/errors.ts';
export type { AiModelConfig, AiProviderKind } from './model/provider-config.ts';
export { createLanguageModel } from './model/registry.ts';
export {
  addModelUsage,
  EMPTY_MODEL_USAGE,
  toModelUsage,
  totalModelTokens,
  type ModelUsage,
} from './model/usage.ts';
export {
  effectiveStepLimit,
  MAX_PLAN_STEPS,
  normalizePlan,
  planError,
  sanitizeInteger,
  sanitizeNonNegative,
  topologicalOrder,
  type NormalizePlanOptions,
  type PlanInput,
  type PlanStepInput,
} from './planner/plan.ts';
export {
  DEFAULT_PLANNER_TIMEOUT_MS,
  ResearchPlanner,
  type PlannerCallOptions,
  type PlannerResult,
  type ResearchPlannerOptions,
  type ResearchPlannerPort,
} from './planner/research-planner.ts';
export {
  buildPlannerSystemPrompt,
  RESEARCH_AGENT_SYSTEM_PROMPT,
  RESEARCH_PLANNER_SYSTEM_PROMPT,
  type PlannerPromptOptions,
} from './prompts/system.ts';
export {
  AgentRuntime,
  type AgentRunRequest,
  type AgentRuntimeOptions,
  type PlanExecutorPort,
} from './runtime.ts';
export { createToolApprovalPolicy, type ToolPolicyEntry } from './safety/tool-approval.ts';
export {
  cancellationError,
  createAbortScope,
  isAborted,
  settleWithTimeout,
  sleepWithSignal,
  type AbortScope,
} from './utils/abort.ts';
