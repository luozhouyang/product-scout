/**
 * Agent runtime package (spec §13.1–13.2, §13.5).
 *
 * The runtime wires four injected pieces together: a model-backed research
 * planner, a bounded plan executor, resumable session memory, and a tool
 * provider (the MCP in-process client in the desktop app). Nothing here reads
 * environment variables, opens a database, or calls a network API on its own.
 */

export {
  AgentExecutor,
  DEFAULT_BACKOFF_MS,
  DEFAULT_MAX_TOOL_CALLS,
  DEFAULT_NARRATION_TOKENS,
  DEFAULT_RETRIES,
  DEFAULT_TOOL_TIMEOUT_MS,
  type AgentExecutorOptions,
  type AgentRunOptions,
  type ToolCallContext,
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
export {
  AnthropicModelProvider,
  DEFAULT_ANTHROPIC_MAX_OUTPUT_TOKENS,
  DEFAULT_ANTHROPIC_MODEL,
  type AnthropicClient,
  type AnthropicModelProviderOptions,
} from './model-providers/anthropic.ts';
export {
  DEFAULT_OPENAI_MAX_OUTPUT_TOKENS,
  DEFAULT_OPENAI_MODEL,
  OpenAiModelProvider,
  type OpenAiClient,
  type OpenAiModelProviderOptions,
} from './model-providers/openai.ts';
export {
  addModelUsage,
  EMPTY_MODEL_USAGE,
  modelError,
  normalizeModelError,
  readUsage,
  requireApiKey,
  totalModelTokens,
  type AgentModelProvider,
  type GenerateCapableProvider,
  type ModelGenerateRequest,
  type ModelGenerateResult,
  type ModelMessage,
  type ModelMessageRole,
  type ModelProvider,
  type ModelResponseFormat,
  type ModelStreamEvent,
  type ModelToolDefinition,
  type ModelUsage,
} from './model-providers/provider.ts';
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
  EXECUTOR_SYSTEM_PROMPT,
  RESEARCH_PLANNER_SYSTEM_PROMPT,
  type PlannerPromptOptions,
} from './prompts/system.ts';
export {
  AgentRuntime,
  type AgentRunRequest,
  type AgentRuntimeOptions,
  type PlanExecutorPort,
} from './runtime.ts';
export {
  cancellationError,
  createAbortScope,
  isAborted,
  settleWithTimeout,
  sleepWithSignal,
  type AbortScope,
} from './utils/abort.ts';
