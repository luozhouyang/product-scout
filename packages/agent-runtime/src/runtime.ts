/**
 * Agent runtime (spec §13.1–13.2, §13.5).
 *
 * One research run: create a resumable session, plan with the injected planner,
 * execute the plan through the injected tool port, and mirror every event into
 * session memory. The runtime never talks to a database or a vendor SDK
 * directly; both are ports supplied by the composition root.
 *
 * Failure policy: every run ends with exactly one of `completed`, `failed` or
 * `cancelled`. If the executor ends without a terminal event the runtime emits
 * `failed` rather than pretending the run succeeded.
 */

import type { AgentEvent, AgentPlan, JsonObject } from '@product-intelligence/contracts';
import { isAppError } from '@product-intelligence/shared';

import type { AgentRunOptions, ToolProvider } from './executor/task-executor.ts';
import { SessionMemory, type SessionSnapshot } from './memory/session-memory.ts';
import { totalModelTokens } from './model-providers/provider.ts';
import type { ResearchPlannerPort } from './planner/research-planner.ts';

export interface PlanExecutorPort {
  run(plan: AgentPlan, tools: ToolProvider, options?: AgentRunOptions): AsyncIterable<AgentEvent>;
}

export interface AgentRuntimeOptions {
  planner: ResearchPlannerPort;
  executor: PlanExecutorPort;
  memory: SessionMemory;
  tools: ToolProvider;
  maxSteps?: number;
  maxToolCalls?: number;
  maxTokens?: number;
}

export interface AgentRunRequest {
  signal?: AbortSignal;
  context?: Record<string, unknown>;
  metadata?: JsonObject;
}

export class AgentRuntime {
  private readonly planner: ResearchPlannerPort;
  private readonly executor: PlanExecutorPort;
  private readonly memory: SessionMemory;
  private readonly tools: ToolProvider;
  private readonly maxSteps: number | undefined;
  private readonly maxToolCalls: number | undefined;
  private readonly maxTokens: number | undefined;

  constructor(options: AgentRuntimeOptions) {
    this.planner = options.planner;
    this.executor = options.executor;
    this.memory = options.memory;
    this.tools = options.tools;
    this.maxSteps = options.maxSteps;
    this.maxToolCalls = options.maxToolCalls;
    this.maxTokens = options.maxTokens;
  }

  async *run(goal: string, request: AgentRunRequest = {}): AsyncGenerator<AgentEvent> {
    if (goal.trim().length === 0) {
      yield {
        type: 'failed',
        sessionId: globalThis.crypto.randomUUID(),
        error: 'AGENT_ERROR: research goal must not be empty',
      };
      return;
    }

    const metadata = request.metadata ?? {};
    const session = await this.memory.createSession(goal, metadata);
    await this.memory.appendMessage(session.id, 'user', goal);
    const signal = request.signal;

    if (signal?.aborted === true) {
      await this.memory.markSessionStatus(session.id, 'cancelled');
      yield { type: 'cancelled', sessionId: session.id };
      return;
    }

    let plan: AgentPlan;
    try {
      plan = await this.planner.createPlan(goal, request.context ?? {});
    } catch (error) {
      const message = describeError(error);
      await this.memory.appendMessage(session.id, 'system', `Planning failed: ${message}`);
      await this.memory.markSessionStatus(session.id, 'failed');
      yield { type: 'failed', sessionId: session.id, error: message };
      return;
    }

    await this.memory.attachPlan(session.id, plan.id);
    await this.memory.appendMessage(session.id, 'system', JSON.stringify(plan));

    const initialTokens =
      this.planner.lastUsage === undefined ? 0 : totalModelTokens(this.planner.lastUsage);
    const executorOptions: AgentRunOptions = {
      sessionId: session.id,
      ...(signal === undefined ? {} : { signal }),
      ...(this.maxSteps === undefined ? {} : { maxSteps: this.maxSteps }),
      ...(this.maxToolCalls === undefined ? {} : { maxToolCalls: this.maxToolCalls }),
      ...(this.maxTokens === undefined ? {} : { maxTokens: this.maxTokens }),
      ...(initialTokens === 0 ? {} : { initialTokens }),
    };

    const narration = new Map<string, string>();
    let terminal = false;

    try {
      for await (const event of this.executor.run(plan, this.tools, executorOptions)) {
        await this.persistEvent(session.id, event, narration);
        yield event;
        if (event.type === 'completed' || event.type === 'failed' || event.type === 'cancelled') {
          terminal = true;
          return;
        }
      }
    } catch (error) {
      const message = describeError(error);
      await this.flushNarration(session.id, narration);
      await this.memory.appendMessage(session.id, 'system', `Execution failed: ${message}`);
      await this.memory.markSessionStatus(session.id, 'failed');
      yield { type: 'failed', sessionId: session.id, error: message };
      return;
    }

    if (!terminal) {
      await this.flushNarration(session.id, narration);
      const message = 'AGENT_ERROR: agent executor ended without a terminal event';
      await this.memory.appendMessage(session.id, 'system', message);
      await this.memory.markSessionStatus(session.id, 'failed');
      yield { type: 'failed', sessionId: session.id, error: message };
    }
  }

  resumeSession(sessionId: string): Promise<SessionSnapshot> {
    return this.memory.resume(sessionId);
  }

  private async persistEvent(
    sessionId: string,
    event: AgentEvent,
    narration: Map<string, string>,
  ): Promise<void> {
    switch (event.type) {
      case 'plan.created':
      case 'tool.called':
        if (event.type === 'tool.called') {
          await this.memory.recordToolCall({
            id: event.toolCallId,
            sessionId,
            tool: event.tool,
            input: event.input,
          });
        }
        return;
      case 'tool.result': {
        const status = event.error === undefined ? 'succeeded' : 'failed';
        await this.memory.finishToolCall(event.toolCallId, {
          status,
          ...(event.output === undefined ? {} : { output: event.output }),
          ...(event.error === undefined ? {} : { error: event.error }),
        });
        await this.memory.appendMessage(sessionId, 'tool', event.error ?? safeJson(event.output), {
          toolCallId: event.toolCallId,
        });
        return;
      }
      case 'message.delta': {
        narration.set(event.messageId, (narration.get(event.messageId) ?? '') + event.delta);
        return;
      }
      case 'completed':
        await this.flushNarration(sessionId, narration);
        await this.memory.markSessionStatus(sessionId, 'completed');
        return;
      case 'failed':
        await this.flushNarration(sessionId, narration);
        await this.memory.appendMessage(sessionId, 'system', `Run failed: ${event.error}`);
        await this.memory.markSessionStatus(sessionId, 'failed');
        return;
      case 'cancelled':
        await this.flushNarration(sessionId, narration);
        await this.memory.markSessionStatus(sessionId, 'cancelled');
        return;
      default:
        return;
    }
  }

  private async flushNarration(sessionId: string, narration: Map<string, string>): Promise<void> {
    for (const [messageId, content] of narration) {
      await this.memory.appendMessage(sessionId, 'assistant', content, { id: messageId });
    }
    narration.clear();
  }
}

function describeError(error: unknown): string {
  if (isAppError(error)) {
    return `${error.code}: ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? 'null';
  } catch {
    return '"[unserializable]"';
  }
}
