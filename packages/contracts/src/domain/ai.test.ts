import { describe, expect, it } from 'vitest';

import {
  DEFAULT_REASONING_EFFORT,
  ReasoningEffortSchema,
  reasoningLevelsForProvider,
  resolveReasoningEffort,
} from './ai.ts';

describe('reasoning vocabulary', () => {
  it('accepts every level the AI SDK exposes', () => {
    expect(ReasoningEffortSchema.options).toEqual([
      'provider-default',
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ]);
  });

  it('offers low/medium/high for providers with an effort control', () => {
    expect(reasoningLevelsForProvider('openai')).toEqual(['low', 'medium', 'high']);
    expect(reasoningLevelsForProvider('anthropic')).toEqual(['low', 'medium', 'high']);
    expect(reasoningLevelsForProvider('opencode')).toEqual(['low', 'medium', 'high']);
  });

  it('offers no effort control for pass-through and local providers', () => {
    expect(reasoningLevelsForProvider('openai_compatible')).toEqual([]);
    expect(reasoningLevelsForProvider('ollama')).toEqual([]);
  });

  it('keeps a supported level', () => {
    expect(resolveReasoningEffort('openai', 'high')).toBe('high');
  });

  it('omits an unsupported level instead of resetting it', () => {
    expect(resolveReasoningEffort('openai', 'max')).toBeUndefined();
    expect(resolveReasoningEffort('ollama', 'high')).toBeUndefined();
  });

  it('omits provider-default', () => {
    expect(resolveReasoningEffort('openai', 'provider-default')).toBeUndefined();
  });

  it('exposes a default for the picker', () => {
    expect(DEFAULT_REASONING_EFFORT).toBe('medium');
  });
});
