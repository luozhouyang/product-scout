import { describe, expect, it } from 'vitest';

import { MAX_SKILL_BODY_BYTES, createLoadSkillTool } from './load-tool.ts';
import type { LoadSkillResult } from './load-tool.ts';
import type { SkillCandidate } from './prompt.ts';

type LoadSkillTool = ReturnType<typeof createLoadSkillTool>;

function candidate(overrides: Partial<SkillCandidate> = {}): SkillCandidate {
  return {
    name: 'product-discovery',
    description: 'Discover product opportunities.',
    content: '# Product Discovery\n\nFollow these steps.',
    source: 'builtin',
    enabled: true,
    ...overrides,
  };
}

function run(tool: LoadSkillTool, name: string): Promise<LoadSkillResult> {
  const execute = tool.execute as unknown as
    | ((input: { name: string }) => Promise<LoadSkillResult>)
    | undefined;
  if (execute === undefined) throw new Error('load_skill has no execute');
  return execute({ name });
}

describe('createLoadSkillTool', () => {
  it('returns name, description and body for a known skill', async () => {
    const tool = createLoadSkillTool({ skills: [candidate()] });

    const result = await run(tool, 'product-discovery');

    expect(result).toEqual({
      name: 'product-discovery',
      description: 'Discover product opportunities.',
      content: '# Product Discovery\n\nFollow these steps.',
    });
  });

  it('looks up names case-insensitively and preserves the canonical name', async () => {
    const tool = createLoadSkillTool({ skills: [candidate()] });

    const result = await run(tool, 'PRODUCT-DISCOVERY');

    expect(result.name).toBe('product-discovery');
  });

  it('rejects an unknown skill', async () => {
    const tool = createLoadSkillTool({ skills: [candidate()] });

    await expect(run(tool, 'missing')).rejects.toThrow('unknown skill "missing"');
  });

  it('rejects a disabled skill', async () => {
    const tool = createLoadSkillTool({ skills: [candidate({ enabled: false })] });

    await expect(run(tool, 'product-discovery')).rejects.toThrow(
      'skill "product-discovery" is not enabled',
    );
  });

  it('truncates an oversized body and marks it', async () => {
    const tool = createLoadSkillTool({
      skills: [candidate({ content: 'x'.repeat(MAX_SKILL_BODY_BYTES + 512) })],
    });

    const result = await run(tool, 'product-discovery');
    const bytes = new TextEncoder().encode(result.content).byteLength;

    expect(result.content.endsWith('\n\n[truncated]')).toBe(true);
    expect(bytes).toBeLessThanOrEqual(MAX_SKILL_BODY_BYTES + '\n\n[truncated]'.length);
    expect(result.content.length).toBeLessThan(MAX_SKILL_BODY_BYTES + 512);
  });

  it('never leaks a filesystem path', async () => {
    const tool = createLoadSkillTool({ skills: [candidate({ source: 'global' })] });

    const result = await run(tool, 'product-discovery');

    expect(Object.keys(result).sort()).toEqual(['content', 'description', 'name']);
    expect(JSON.stringify(result)).not.toMatch(/\/Users\/|\/home\/|[A-Za-z]:\\/);
  });
});
