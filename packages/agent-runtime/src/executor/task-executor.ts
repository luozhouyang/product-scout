/**
 * Bounded plan executor (spec §13.1–13.2).
 *
 * The executor walks a validated plan in dependency order and exposes every
 * transition as an `AgentEvent`. Every loop is bounded: step count, tool calls,
 * per-call timeout, retries and the optional token budget. A tool failure is
 * reported as a structured error and fails the run — the executor never emits a
 * fake success.
 *
 * Tools are reached through the injected `ToolProvider` port (implemented by
 * the MCP in-process client in Task 4.2), not by importing the MCP server.
 */

import type { AgentEvent, AgentPlan } from '@product-intelligence/contracts';
import { AppError, isAppError, nowIso } from '@product-intelligence/shared';

import {
  addModelUsage,
  normalizeModelError,
  totalModelTokens,
  type AgentModelProvider,
  type ModelUsage,
} from '../model-providers/provider.ts';
import { EXECUTOR_SYSTEM_PROMPT } from '../prompts/system.ts';
import {
  effectiveStepLimit,
  normalizePlan,
  planError,
  topologicalOrder,
  type PlanInput,
} from '../planner/plan.ts';

export const DEFAULT_MAX_TOOL_CALLS = 24;
export const DEFAULT_TOOL_TIMEOUT_MS = 60_000;
export const DEFAULT_RETRIES = 1;
export const DEFAULT_BACKOFF_MS = 500;
export const DEFAULT_NARRATION_TOKENS = 1024;

export interface ToolCallContext {
  sessionId?: string;
  stepId: string;
  signal?: AbortSignal;
  timeoutMs: number;
}

/**
 * Port implemented by the MCP tool registry (Task 4.2). `names` is optional but
 * strongly recommended: when present the executor rejects unknown tools before
 * calling them.
 */
export interface ToolProvider {
  readonly names?: readonly string[];
  call(tool: string, input: unknown, context?: ToolCallContext): Promise<unknown>;
}

export interface AgentRunOptions {
  sessionId?: string;
  signal?: AbortSignal;
  maxSteps?: number;
  maxToolCalls?: number;
  maxTokens?: number;
  /** Tokens already spent before this run (for example by planning). */
  initialTokens?: number;
}

export interface AgentExecutorOptions {
  provider: AgentModelProvider;
  maxSteps?: number;
  maxToolCalls?: number;
  maxTokens?: number;
  toolTimeoutMs?: number;
  /** Additional attempts after the first failure. Defaults to 1. */
  retries?: number;
  backoffMs?: number;
  /** Stream a natural-language summary from the provider after the tools run. */
  narrate?: boolean;
  systemPrompt?: string;
  maxNarrationTokens?: number;
  generateId?: () => string;
  now?: () => string;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

interface StepResult {
  stepId: string;
  tool: string;
  output?: unknown;
  error?: string;
}

export class AgentExecutor {
  private readonly provider: AgentModelProvider;
  private readonly maxSteps: number;
  private readonly maxToolCalls: number;
  private readonly maxTokens: number | undefined;
  private readonly toolTimeoutMs: number;
  private readonly retries: number;
  private readonly backoffMs: number;
  private readonly narrate: boolean;
  private readonly systemPrompt: string;
  private readonly maxNarrationTokens: number;
  private readonly generateId: () => string;
  private readonly now: () => string;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;

  constructor(options: AgentExecutorOptions) {
    this.provider = options.provider;
    this.maxSteps = effectiveStepLimit(options.maxSteps);
    this.maxToolCalls = Math.max(1, Math.trunc(options.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS));
    this.maxTokens = options.maxTokens;
    this.toolTimeoutMs = Math.max(1, options.toolTimeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS);
    this.retries = Math.max(0, Math.trunc(options.retries ?? DEFAULT_RETRIES));
    this.backoffMs = Math.max(0, options.backoffMs ?? DEFAULT_BACKOFF_MS);
    this.narrate = options.narrate ?? false;
    this.systemPrompt = options.systemPrompt ?? EXECUTOR_SYSTEM_PROMPT;
    this.maxNarrationTokens = options.maxNarrationTokens ?? DEFAULT_NARRATION_TOKENS;
    this.generateId = options.generateId ?? (() => globalThis.crypto.randomUUID());
    this.now = options.now ?? nowIso;
    this.sleep = options.sleep ?? defaultSleep;
  }

  async *run(
    plan: AgentPlan | PlanInput,
    tools: ToolProvider,
    options: AgentRunOptions = {},
  ): AsyncGenerator<AgentEvent> {
    const sessionId = options.sessionId ?? this.generateId();
    const signal = options.signal;

    if (isAborted(signal)) {
      yield { type: 'cancelled', sessionId };
      return;
    }

    let normalized: AgentPlan;
    try {
      normalized = normalizePlan(plan, {
        maxSteps: options.maxSteps ?? this.maxSteps,
        generateId: this.generateId,
        now: this.now,
      });
    } catch (error) {
      yield { type: 'failed', sessionId, error: describeError(error) };
      return;
    }

    yield { type: 'plan.created', sessionId, plan: normalized };

    const maxSteps = effectiveStepLimit(options.maxSteps ?? this.maxSteps);
    const maxToolCalls = Math.max(1, options.maxToolCalls ?? this.maxToolCalls);
    const maxTokens = options.maxTokens ?? this.maxTokens;
    let usage: ModelUsage = {
      inputTokens: options.initialTokens ?? 0,
      outputTokens: 0,
    };
    let toolCalls = 0;

    if (maxTokens !== undefined && totalModelTokens(usage) > maxTokens) {
      yield {
        type: 'failed',
        sessionId,
        error: describeError(planError(`token budget of ${maxTokens} exhausted before execution`)),
      };
      return;
    }

    const ordered = topologicalOrder(normalized.steps);
    if (ordered.length > maxSteps) {
      yield {
        type: 'failed',
        sessionId,
        error: describeError(planError(`plan exceeds the maximum of ${maxSteps} steps`)),
      };
      return;
    }

    const results: StepResult[] = [];

    for (const step of ordered) {
      if (isAborted(signal)) {
        yield { type: 'cancelled', sessionId };
        return;
      }
      if (maxTokens !== undefined && totalModelTokens(usage) > maxTokens) {
        yield {
          type: 'failed',
          sessionId,
          error: describeError(planError(`token budget of ${maxTokens} exhausted`)),
        };
        return;
      }

      const toolCallId = this.generateId();
      yield { type: 'tool.called', sessionId, toolCallId, tool: step.tool, input: step.input };

      if (tools.names !== undefined && !tools.names.includes(step.tool)) {
        const error = describeError(
          planError(`unknown tool: ${step.tool}`, {
            tool: step.tool,
            allowedTools: [...tools.names],
          }),
        );
        yield { type: 'tool.result', sessionId, toolCallId, error };
        yield { type: 'failed', sessionId, error };
        return;
      }

      let output: unknown;
      let failure: AppError | undefined;
      let attempts = 0;

      while (true) {
        if (isAborted(signal)) {
          yield { type: 'cancelled', sessionId };
          return;
        }
        if (toolCalls >= maxToolCalls) {
          failure = planError(`tool call budget of ${maxToolCalls} exhausted`, {
            tool: step.tool,
            maxToolCalls,
          });
          break;
        }
        toolCalls += 1;
        attempts += 1;

        try {
          output = await this.callTool(tools, step.id, step.tool, step.input, sessionId, signal);
          failure = undefined;
          break;
        } catch (error) {
          failure = normalizeToolError(error, step.tool);
        }

        if (isAborted(signal)) {
          yield { type: 'cancelled', sessionId };
          return;
        }

        if (!failure.retryable || attempts > this.retries) {
          break;
        }
        try {
          await this.sleep(this.backoffMs * attempts, signal);
        } catch {
          yield { type: 'cancelled', sessionId };
          return;
        }
      }

      if (failure !== undefined) {
        const error = describeError(failure);
        yield { type: 'tool.result', sessionId, toolCallId, error };
        yield { type: 'failed', sessionId, error };
        return;
      }

      results.push({ stepId: step.id, tool: step.tool, output });
      yield {
        type: 'tool.result',
        sessionId,
        toolCallId,
        ...(output === undefined ? {} : { output }),
      };
    }

    if (this.narrate) {
      const narration = this.narrateRun(normalized, results, sessionId, usage, maxTokens, signal);
      for await (const event of narration) {
        if (event.type === 'usage') {
          usage = addModelUsage(usage, event.usage);
          continue;
        }
        if (event.type === 'failed' || event.type === 'cancelled') {
          yield event;
          return;
        }
        yield event;
        if (event.type === 'message.delta' && maxTokens !== undefined) {
          if (totalModelTokens(usage) > maxTokens) {
            yield {
              type: 'failed',
              sessionId,
              error: describeError(planError(`token budget of ${maxTokens} exhausted`)),
            };
            return;
          }
        }
      }
    }

    yield { type: 'completed', sessionId };
  }

  private async callTool(
    tools: ToolProvider,
    stepId: string,
    tool: string,
    input: unknown,
    sessionId: string,
    signal: AbortSignal | undefined,
  ): Promise<unknown> {
    const context: ToolCallContext = {
      stepId,
      sessionId,
      timeoutMs: this.toolTimeoutMs,
      ...(signal === undefined ? {} : { signal }),
    };
    try {
      const pending = Promise.resolve(tools.call(tool, input, context));
      return await withTimeout(pending, this.toolTimeoutMs, tool, signal);
    } catch (error) {
      throw normalizeToolError(error, tool);
    }
  }

  private async *narrateRun(
    plan: AgentPlan,
    results: readonly StepResult[],
    sessionId: string,
    usage: ModelUsage,
    maxTokens: number | undefined,
    signal: AbortSignal | undefined,
  ): AsyncGenerator<AgentEvent | { type: 'usage'; usage: ModelUsage }> {
    const messageId = this.generateId();
    if (this.provider.stream === undefined) {
      yield {
        type: 'failed',
        sessionId,
        error: describeError(planError('narrate requested but the provider cannot stream')),
      };
      return;
    }

    try {
      const events = this.provider.stream({
        system: this.systemPrompt,
        messages: [{ role: 'user', content: buildNarrationPrompt(plan.goal, results) }],
        maxOutputTokens: this.maxNarrationTokens,
        ...(signal === undefined ? {} : { signal }),
      });
      for await (const event of events) {
        if (isAborted(signal)) {
          yield { type: 'cancelled', sessionId };
          return;
        }
        if (event.type === 'text.delta') {
          if (event.delta.length > 0) {
            yield { type: 'message.delta', sessionId, messageId, delta: event.delta };
          }
          continue;
        }
        if (event.type === 'usage') {
          yield { type: 'usage', usage: event.usage };
          continue;
        }
        yield { type: 'usage', usage: event.usage };
        if (
          maxTokens !== undefined &&
          totalModelTokens(addModelUsage(usage, event.usage)) > maxTokens
        ) {
          yield {
            type: 'failed',
            sessionId,
            error: describeError(planError(`token budget of ${maxTokens} exhausted`)),
          };
          return;
        }
      }
    } catch (error) {
      if (isAborted(signal)) {
        yield { type: 'cancelled', sessionId };
        return;
      }
      yield {
        type: 'failed',
        sessionId,
        error: describeError(normalizeModelError(error, 'research narrator')),
      };
    }
  }
}

function normalizeToolError(error: unknown, tool: string): AppError {
  if (isAppError(error)) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return new AppError('AGENT_ERROR', `tool ${tool} failed: ${message}`, {
    retryable: true,
    context: { tool },
    cause: error,
  });
}

function describeError(error: unknown): string {
  if (isAppError(error)) {
    return `${error.code}: ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

function buildNarrationPrompt(goal: string, results: readonly StepResult[]): string {
  const serialized = results.map((result) => ({
    stepId: result.stepId,
    tool: result.tool,
    ...(result.error === undefined
      ? { output: previewValue(result.output) }
      : { error: result.error }),
  }));
  return [
    `Research goal: ${goal}`,
    '',
    'Tool results (JSON):',
    safeJson(serialized),
    '',
    'Summarize what was found, citing the tools that produced it. Mention missing data explicitly.',
  ].join('\n');
}

function previewValue(value: unknown): unknown {
  const text = safeJson(value);
  if (text.length <= 4000) {
    return value;
  }
  return `${text.slice(0, 4000)}… [truncated]`;
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? 'null';
  } catch {
    return '"[unserializable]"';
  }
}

function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  tool: string,
  signal: AbortSignal | undefined,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (action: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      action();
    };
    const onAbort = (): void => {
      finish(() => reject(new AppError('TASK_CANCELLED', 'tool call cancelled')));
    };
    const timer = setTimeout(() => {
      finish(() =>
        reject(
          new AppError('AGENT_ERROR', `tool ${tool} timed out after ${timeoutMs}ms`, {
            retryable: true,
            context: { tool, timeoutMs },
          }),
        ),
      );
    }, timeoutMs);
    (timer as unknown as { unref?: () => void }).unref?.();

    if (isAborted(signal)) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (value) => finish(() => resolve(value)),
      (error: unknown) => finish(() => reject(error)),
    );
  });
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (isAborted(signal)) {
      reject(new AppError('TASK_CANCELLED', 'sleep cancelled'));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new AppError('TASK_CANCELLED', 'sleep cancelled'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    (timer as unknown as { unref?: () => void }).unref?.();
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
