import type { LanguageModelUsage } from 'ai';

export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
}

export const EMPTY_MODEL_USAGE: ModelUsage = { inputTokens: 0, outputTokens: 0 };

export function toModelUsage(usage: LanguageModelUsage | undefined): ModelUsage {
  return {
    inputTokens: usage?.inputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? 0,
  };
}

export function addModelUsage(left: ModelUsage, right: ModelUsage): ModelUsage {
  return {
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
  };
}

export function totalModelTokens(usage: ModelUsage): number {
  return usage.inputTokens + usage.outputTokens;
}
