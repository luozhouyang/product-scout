/**
 * Research planner (spec §13.1–13.2).
 *
 * The planner asks an injected model provider for a JSON plan, validates every
 * step with Zod, rejects unknown tools and cycles, and returns a typed
 * `AgentPlan`. It never executes tools and never reads configuration itself.
 */

import type { AgentPlan } from '@product-intelligence/contracts';
import { isAppError, nowIso } from '@product-intelligence/shared';

import {
  EMPTY_MODEL_USAGE,
  normalizeModelError,
  readUsage,
  type GenerateCapableProvider,
  type ModelUsage,
} from '../model-providers/provider.ts';
import { buildPlannerSystemPrompt } from '../prompts/system.ts';
import { effectiveStepLimit, normalizePlan, planError, type PlanInput } from './plan.ts';

export interface ResearchPlannerOptions {
  provider: GenerateCapableProvider;
  /** Registered tool names. Any tool outside this list is rejected. */
  allowedTools: readonly string[];
  /** Effective step limit, clamped to 12. */
  maxSteps?: number;
  maxOutputTokens?: number;
  temperature?: number;
  /** Overrides the built-in strict-JSON system prompt. */
  systemPrompt?: string;
  generateId?: () => string;
  now?: () => string;
}

export interface ResearchPlannerPort {
  createPlan(goal: string, context?: Record<string, unknown>): Promise<AgentPlan>;
  readonly lastUsage?: ModelUsage | undefined;
}

export class ResearchPlanner implements ResearchPlannerPort {
  private readonly provider: GenerateCapableProvider;
  private readonly allowedTools: readonly string[];
  private readonly maxSteps: number;
  private readonly maxOutputTokens: number;
  private readonly temperature: number | undefined;
  private readonly systemPrompt: string | undefined;
  private readonly generateId: () => string;
  private readonly now: () => string;
  private lastUsageValue: ModelUsage | undefined;

  constructor(options: ResearchPlannerOptions) {
    this.provider = options.provider;
    this.allowedTools = [...options.allowedTools];
    this.maxSteps = effectiveStepLimit(options.maxSteps);
    this.maxOutputTokens = options.maxOutputTokens ?? 1024;
    this.temperature = options.temperature;
    this.systemPrompt = options.systemPrompt;
    this.generateId = options.generateId ?? (() => globalThis.crypto.randomUUID());
    this.now = options.now ?? nowIso;
  }

  /** Token usage of the most recent planning call, if the provider reported it. */
  get lastUsage(): ModelUsage | undefined {
    return this.lastUsageValue;
  }

  async createPlan(goal: string, context: Record<string, unknown> = {}): Promise<AgentPlan> {
    if (goal.trim().length === 0) {
      throw planError('research goal must not be empty');
    }
    if (this.allowedTools.length === 0) {
      throw planError('research planner requires at least one allowed tool');
    }

    const system =
      this.systemPrompt ??
      buildPlannerSystemPrompt({ allowedTools: this.allowedTools, maxSteps: this.maxSteps });

    let response: unknown;
    try {
      response = await this.provider.generate({
        system,
        messages: [{ role: 'user', content: buildUserPrompt(goal, context) }],
        responseFormat: 'json',
        maxOutputTokens: this.maxOutputTokens,
        ...(this.temperature === undefined ? {} : { temperature: this.temperature }),
      });
    } catch (error) {
      if (isAppError(error)) {
        throw error;
      }
      throw normalizeModelError(error, 'research planner');
    }

    this.lastUsageValue = readUsage(response) ?? EMPTY_MODEL_USAGE;

    const payload = extractPlanPayload(response);
    const rawPlan = extractRawPlan(payload);

    const planInput: PlanInput = {
      steps: rawPlan.steps,
      goal,
      ...(rawPlan.planId === undefined ? {} : { id: rawPlan.planId }),
    };
    return normalizePlan(planInput, {
      allowedTools: this.allowedTools,
      maxSteps: this.maxSteps,
      planId: this.generateId(),
      generateId: this.generateId,
      now: this.now,
    });
  }
}

function buildUserPrompt(goal: string, context: Record<string, unknown>): string {
  return [
    `Research goal: ${goal}`,
    '',
    'Context (JSON):',
    safeJson(context),
    '',
    'Return the JSON plan now.',
  ].join('\n');
}

interface RawPlan {
  steps: PlanInput['steps'];
  planId?: string;
}

/**
 * Accepts both real provider results (`{ text }`) and pre-parsed objects. A
 * couple of tests and tools pass the JSON payload directly, which keeps the
 * planner usable as a pure function.
 */
function extractPlanPayload(response: unknown): unknown {
  if (typeof response === 'string') {
    return parseJson(response);
  }
  if (typeof response === 'object' && response !== null) {
    const text = (response as { text?: unknown }).text;
    if (typeof text === 'string') {
      return parseJson(text);
    }
    if ('steps' in response) {
      return response;
    }
  }
  throw planError('model returned an invalid research plan response');
}

function extractRawPlan(payload: unknown): RawPlan {
  if (typeof payload !== 'object' || payload === null) {
    throw planError('model returned a non-object research plan');
  }
  const record = payload as Record<string, unknown>;
  const steps = record['steps'];
  if (!Array.isArray(steps)) {
    throw planError('model plan is missing a steps array');
  }
  const planId = record['id'];
  return {
    steps: steps as PlanInput['steps'],
    ...(typeof planId === 'string' && planId.length > 0 ? { planId } : {}),
  };
}

function parseJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const candidate = fenced?.[1] ?? trimmed;
  try {
    return JSON.parse(candidate);
  } catch (error) {
    throw planError('model returned invalid JSON for the research plan', {
      cause: error instanceof Error ? error.message : String(error),
    });
  }
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return '{}';
  }
}
