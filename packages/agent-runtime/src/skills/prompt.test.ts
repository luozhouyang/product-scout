import { describe, expect, it } from 'vitest';

import { buildSkillCatalogPrompt } from './prompt.ts';
import type { SkillCandidate } from './prompt.ts';

function candidate(overrides: Partial<SkillCandidate> = {}): SkillCandidate {
  return {
    name: 'product-discovery',
    description: 'Discover product opportunities.',
    content: '# Body that must never appear in the catalog',
    source: 'builtin',
    enabled: true,
    ...overrides,
  };
}

describe('buildSkillCatalogPrompt', () => {
  it('returns an empty string when no skill is enabled', () => {
    expect(buildSkillCatalogPrompt([])).toBe('');
    expect(buildSkillCatalogPrompt([candidate({ enabled: false })])).toBe('');
  });

  it('lists enabled skills with name and description but never the body', () => {
    const prompt = buildSkillCatalogPrompt([candidate()]);

    expect(prompt.startsWith('## Available skills')).toBe(true);
    expect(prompt).toContain('- product-discovery: Discover product opportunities.');
    expect(prompt).toContain('load_skill');
    expect(prompt).not.toContain('# Body that must never appear in the catalog');
  });

  it('marks global skills and skips disabled ones', () => {
    const prompt = buildSkillCatalogPrompt([
      candidate({ name: 'local-one', source: 'builtin' }),
      candidate({ name: 'user-one', description: 'User skill.', source: 'global' }),
      candidate({ name: 'off', enabled: false }),
    ]);

    expect(prompt).toContain('- local-one: Discover product opportunities.');
    expect(prompt).toContain('- user-one: User skill. (global)');
    expect(prompt).not.toContain('off');
    expect(prompt).not.toContain('local-one: Discover product opportunities. (global)');
  });

  it('strips control characters and collapses whitespace to one line per skill', () => {
    const prompt = buildSkillCatalogPrompt([
      candidate({ name: 'messy', description: 'Line\u0000one\u0007\n two\t\tthree\u007Ffour' }),
    ]);

    expect(prompt).toContain('- messy: Lineone twothreefour');
    const skillLines = prompt.split('\n').filter((line) => line.startsWith('- '));
    expect(skillLines).toHaveLength(1);
    const line = skillLines[0] ?? '';
    const controlChars = Array.from(line).filter((character) => {
      const code = character.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    });
    expect(controlChars).toEqual([]);
  });

  it('truncates long descriptions to 240 characters ending with an ellipsis', () => {
    const long = 'a'.repeat(1000);
    const prompt = buildSkillCatalogPrompt([candidate({ description: long })]);

    const line = prompt.split('\n').find((entry) => entry.startsWith('- product-discovery: '));
    const description = line?.replace('- product-discovery: ', '') ?? '';

    expect(description.endsWith('…')).toBe(true);
    expect(description.length).toBe(240);
    expect(prompt.length).toBeLessThan(2000);
  });
});
