import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { BUILTIN_SKILLS, DEFAULT_KNOWN_TOOLS, SkillLoader, parseSkill } from './loader.ts';

const temporaryDirectories: string[] = [];

async function createSkillDirectory(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'product-scout-skills-'));
  temporaryDirectories.push(root);
  for (const [relativePath, contents] of Object.entries(files)) {
    const absolutePath = join(root, relativePath);
    await mkdir(join(absolutePath, '..'), { recursive: true });
    await writeFile(absolutePath, contents, 'utf8');
  }
  return root;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('parseSkill', () => {
  it('parses frontmatter and content', () => {
    const skill = parseSkill(
      `---\nname: product-discovery\ndescription: test\nversion: 1\ntools:\n  - search_marketplace_products\n---\n\n# Body`,
    );
    expect(skill.name).toBe('product-discovery');
    expect(skill.description).toBe('test');
    expect(skill.version).toBe('1');
    expect(skill.tools).toEqual(['search_marketplace_products']);
    expect(skill.content).toContain('# Body');
    expect(skill.warnings).toEqual([]);
  });

  it('rejects a skill without a name', () => {
    expect(() => parseSkill(`---\ndescription: test\n---\nBody`)).toThrow('name');
  });

  it('parses a minimal skill with defaults for version and tools', () => {
    const skill = parseSkill(`---\nname: one\ndescription: test\n---\nBody`);
    expect(skill.name).toBe('one');
    expect(skill.description).toBe('test');
    expect(skill.version).toBe('1');
    expect(skill.tools).toEqual([]);
  });

  it('rejects a skill without a description or name', () => {
    expect(() => parseSkill(`---\nname: one\n---\nBody`)).toThrow('description');
    expect(() => parseSkill(`---\ndescription: test\n---\nBody`)).toThrow('name');
  });

  it('reads space-separated allowed-tools as the tool list', () => {
    const skill = parseSkill(
      `---\nname: one\ndescription: test\nallowed-tools: get_listing list_products\n---\nBody`,
      { knownTools: ['get_listing', 'list_products'] },
    );
    expect(skill.tools).toEqual(['get_listing', 'list_products']);
    expect(skill.warnings).toEqual([]);
  });

  it('rejects malformed frontmatter instead of guessing', () => {
    expect(() => parseSkill(`# no frontmatter`)).toThrow('frontmatter');
    expect(() => parseSkill(`---\nname: [unterminated\n---\nBody`)).toThrow();
    expect(() =>
      parseSkill(`---\nname:\n  - broken\ndescription: test\nversion: 1\n---\n`),
    ).toThrow('name');
  });

  it('warns about unknown tools without blocking the skill', () => {
    const skill = parseSkill(
      `---\nname: custom\ndescription: test\nversion: 2\ntools:\n  - search_marketplace_products\n  - invented_tool\n---\nBody`,
    );
    expect(skill.tools).toEqual(['search_marketplace_products', 'invented_tool']);
    expect(skill.warnings).toHaveLength(1);
    expect(skill.warnings[0]).toContain('invented_tool');
    expect(DEFAULT_KNOWN_TOOLS).toContain('search_marketplace_products');
  });

  it('warns about legacy SOP skills and knows the run tools', () => {
    const skill = parseSkill(`---
name: legacy
description: old
---
## Workflow
1. do a thing
`);
    expect(skill.warnings.join(' ')).toContain('## Workflow');
    expect(DEFAULT_KNOWN_TOOLS).toContain('finalize_research');
  });

  it('accepts an explicit known-tool list', () => {
    const skill = parseSkill(
      `---\nname: custom\ndescription: test\nversion: 1\ntools:\n  - my_tool\n---\nBody`,
      { knownTools: ['my_tool'] },
    );
    expect(skill.warnings).toEqual([]);
  });
});

describe('SkillLoader', () => {
  it('loads every SKILL.md below a directory in stable order', async () => {
    const root = await createSkillDirectory({
      'product-discovery/SKILL.md': `---\nname: product-discovery\ndescription: discovery\nversion: 1\ntools: []\n---\n# Discovery`,
      'platform-skills/etsy-marketplace-research/SKILL.md': `---\nname: etsy-marketplace-research\ndescription: etsy\nversion: 1\ntools: []\n---\n# Etsy`,
      'notes/readme.md': 'ignored',
    });

    const loader = new SkillLoader({ fallbackSkills: [] });
    const skills = await loader.loadDirectory(root);

    expect(skills.map((skill) => skill.name)).toEqual([
      'product-discovery',
      'etsy-marketplace-research',
    ]);
    expect(skills[0]?.content).toContain('# Discovery');
  });

  it('falls back to built-in skills when the directory is missing', async () => {
    const loader = new SkillLoader();
    const skills = await loader.loadDirectory(join(tmpdir(), 'definitely-missing-skills-dir'));

    expect(skills.map((skill) => skill.name).sort()).toEqual(
      BUILTIN_SKILLS.map((skill) => skill.name).sort(),
    );
  });

  it('keeps built-in skills when individual files fail, and never throws', async () => {
    const root = await createSkillDirectory({
      'broken/SKILL.md': `---\nname: broken\n---\nBody`,
      'custom/SKILL.md': `---\nname: product-discovery\ndescription: user override\nversion: 9\ntools: []\n---\n# Override`,
    });

    const loader = new SkillLoader();
    const skills = await loader.loadDirectory(root);
    const discovery = skills.find((skill) => skill.name === 'product-discovery');

    expect(discovery?.description).toBe('user override');
    expect(discovery?.version).toBe('9');
    expect(skills.some((skill) => skill.name === 'broken')).toBe(false);
    expect(skills).toHaveLength(BUILTIN_SKILLS.length);
  });

  it('shapes built-in skills as judgment policies', () => {
    for (const skill of BUILTIN_SKILLS) {
      expect(skill.content).toContain('## Default plan');
      expect(skill.content).toContain('## Decision policies');
      expect(skill.content).toContain('## Stop conditions');
      expect(skill.content).toContain('## Reading run state');
      expect(skill.content).not.toContain('## Workflow');
      expect(skill.warnings).toEqual([]);
    }
  });

  it('includes the two platform built-ins', () => {
    expect(BUILTIN_SKILLS.map((skill) => skill.name)).toEqual(
      expect.arrayContaining([
        'product-discovery',
        'customer-market-analysis',
        'market-validation',
        'competition-analysis',
        'product-profitability',
        'market-entry-strategy',
        'etsy-marketplace-research',
        'temu-marketplace-research',
      ]),
    );
  });

  it('loads the checked-in skills without unknown-tool warnings', async () => {
    const root = fileURLToPath(new URL('../../../../skills', import.meta.url));
    const skills = await new SkillLoader({ fallbackSkills: [] }).loadDirectory(root);

    expect(skills.map((skill) => skill.name)).toEqual([
      'product-discovery',
      'customer-market-analysis',
      'market-validation',
      'competition-analysis',
      'product-profitability',
      'market-entry-strategy',
      'etsy-marketplace-research',
      'temu-marketplace-research',
    ]);
    expect(skills.flatMap((skill) => skill.warnings)).toEqual([]);

    for (const skill of skills) {
      expect(skill.content).toContain('## Default plan');
      expect(skill.content).toContain('## Decision policies');
      expect(skill.content).toContain('## Stop conditions');
      expect(skill.content).toContain('## Reading run state');
      expect(skill.content).not.toContain('## Workflow');
    }

    const platform = skills.find((skill) => skill.name === 'etsy-marketplace-research');
    expect(platform?.content).toContain('## Stop Rules');
    expect(platform?.content).toContain('## Selector Calibration');
    expect(platform?.content).toContain('2026-12-08');
  });
});
