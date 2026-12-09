import { z } from 'zod';

import type { AiProviderKind } from '../ipc/api.ts';

/**
 * Mirrors the AI SDK's portable reasoning levels. `provider-default` means the
 * caller sends no `reasoning` field at all.
 */
export const ReasoningEffortSchema = z.enum([
  'provider-default',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]);

export type ReasoningEffort = z.infer<typeof ReasoningEffortSchema>;

/** The picker starts here for providers that expose an effort control. */
export const DEFAULT_REASONING_EFFORT: ReasoningEffort = 'medium';

const PROVIDER_REASONING_LEVELS: Record<AiProviderKind, readonly ReasoningEffort[]> = {
  openai: ['low', 'medium', 'high'],
  anthropic: ['low', 'medium', 'high'],
  opencode: ['low', 'medium', 'high'],
  openai_compatible: [],
  ollama: [],
};

/** Levels the UI offers for a provider kind. Empty means "no control". */
export function reasoningLevelsForProvider(kind: AiProviderKind): readonly ReasoningEffort[] {
  return PROVIDER_REASONING_LEVELS[kind];
}

/**
 * The level to send: the requested one when the provider supports it,
 * otherwise `undefined` (omit the field and let the provider pick its default).
 * `provider-default` always resolves to `undefined`.
 */
export function resolveReasoningEffort(
  kind: AiProviderKind,
  requested: ReasoningEffort | undefined,
): ReasoningEffort | undefined {
  const levels = reasoningLevelsForProvider(kind);
  if (levels.length === 0 || requested === undefined || requested === 'provider-default') {
    return undefined;
  }
  return levels.includes(requested) ? requested : undefined;
}
