import { tool } from 'ai';
import type { ToolSet } from 'ai';
import { z } from 'zod';

import { DEFAULT_TOOL_TIMEOUT_MS } from '../executor/task-executor.ts';
import type { ToolDefinition, ToolProvider } from '../executor/task-executor.ts';
import { wrapUntrustedContent } from '../safety/untrusted-content.ts';

type GuardedModelOutputOptions = {
  toolCallId: string;
  input: unknown;
  output: unknown;
};
type GuardedModelOutput = { type: 'text'; value: string };
type ExistingModelOutputHook = (
  options: GuardedModelOutputOptions,
) => unknown | PromiseLike<unknown>;

const NO_OUTPUT_PLACEHOLDER = '[no output]';
const UNSERIALIZABLE_PLACEHOLDER = '[unserializable tool output]';

/**
 * Adapts the executor's `ToolProvider` port into an AI SDK `ToolSet` so the
 * same registry can drive both the plan executor and the native tool loop.
 *
 * Definitions supply the description, input schema and timeout; providers that
 * only expose `names` still work (the name doubles as the description and the
 * input is unvalidated `unknown`). Every tool result also passes through
 * `guardToolSet`, so the model sees external output as fenced data.
 */
export function createAgentTools(provider: ToolProvider): ToolSet {
  const definitions = provider.definitions ?? new Map<string, ToolDefinition>();
  const names = provider.names ?? [...definitions.keys()];
  const entries = names.map((name) => {
    const definition = definitions.get(name);
    return [
      name,
      tool({
        description: definition?.description ?? name,
        inputSchema: definition?.inputSchema ?? z.unknown(),
        execute: async (input, { abortSignal, toolCallId }) =>
          provider.call(name, input, {
            toolCallId,
            ...(abortSignal === undefined ? {} : { signal: abortSignal }),
            timeoutMs: definition?.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS,
            // The model drives calls, so there is no plan step id here. `stepId`
            // keeps its historic name/type for the port contract but now carries
            // the tool name that made the call.
            stepId: name,
          }),
      }),
    ] as const;
  });
  return guardToolSet(Object.fromEntries(entries));
}

/**
 * Wraps every tool's model-facing output in an `<untrusted-data>` fence.
 *
 * The execution result handed to events and the UI is untouched: only
 * `toModelOutput` is replaced, so a hostile tool result cannot inject
 * instructions into the next model turn. An existing hook is composed by
 * running it first and fencing its serialized result.
 */
export function guardToolSet(tools: ToolSet): ToolSet {
  const guarded: ToolSet = {};
  for (const [name, current] of Object.entries(tools)) {
    const existing = current.toModelOutput as ExistingModelOutputHook | undefined;
    const toModelOutput = async (
      options: GuardedModelOutputOptions,
    ): Promise<GuardedModelOutput> => {
      const raw: unknown = existing === undefined ? options.output : await existing(options);
      return {
        type: 'text',
        value: wrapUntrustedContent(`tool-result:${name}`, serializeToolOutput(raw)),
      };
    };
    guarded[name] = { ...current, toModelOutput };
  }
  return guarded;
}

function serializeToolOutput(value: unknown): string {
  if (value === undefined) {
    return NO_OUTPUT_PLACEHOLDER;
  }
  try {
    return JSON.stringify(value) ?? 'null';
  } catch {
    return UNSERIALIZABLE_PLACEHOLDER;
  }
}
