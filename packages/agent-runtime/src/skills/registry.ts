/**
 * Skill selection for a research task (spec §13.4).
 *
 * The registry maps a task type plus an optional marketplace to the skills the
 * agent should load. Market-entry work deliberately combines three core
 * skills: profitability and competition findings feed the entry plan, so the
 * planner cannot produce a plan from the strategy skill alone.
 */

import type { Skill } from './loader.ts';

export const CORE_SKILL_NAMES: readonly string[] = [
  'product-discovery',
  'customer-market-analysis',
  'market-validation',
  'competition-analysis',
  'product-profitability',
  'market-entry-strategy',
];

export const PLATFORM_SKILL_NAMES: readonly string[] = [
  'etsy-marketplace-research',
  'temu-marketplace-research',
];

const TASK_ALIASES: Readonly<Record<string, string>> = {
  discovery: 'product-discovery',
  'product-discovery': 'product-discovery',
  product: 'product-discovery',
  customer: 'customer-market-analysis',
  'customer-analysis': 'customer-market-analysis',
  'customer-market-analysis': 'customer-market-analysis',
  persona: 'customer-market-analysis',
  validation: 'market-validation',
  'market-validation': 'market-validation',
  demand: 'market-validation',
  competition: 'competition-analysis',
  competitor: 'competition-analysis',
  'competition-analysis': 'competition-analysis',
  profit: 'product-profitability',
  profitability: 'product-profitability',
  'product-profitability': 'product-profitability',
  'unit-economics': 'product-profitability',
  entry: 'market-entry-strategy',
  'market-entry': 'market-entry-strategy',
  strategy: 'market-entry-strategy',
  'market-entry-strategy': 'market-entry-strategy',
};

const PLATFORM_ALIASES: Readonly<Record<string, string>> = {
  etsy: 'etsy-marketplace-research',
  'etsy.com': 'etsy-marketplace-research',
  etsy_marketplace: 'etsy-marketplace-research',
  temu: 'temu-marketplace-research',
  'temu.com': 'temu-marketplace-research',
  temu_marketplace: 'temu-marketplace-research',
};

/**
 * Selects skills by task type and platform.
 *
 * Unknown task types resolve to an empty list; unknown platforms resolve to the
 * core skill only. Missing skill files are skipped rather than throwing, so a
 * partially installed `skills/` directory never blocks a run.
 */
export class SkillRegistry {
  private readonly byName: ReadonlyMap<string, Skill>;

  constructor(skills: readonly Skill[]) {
    this.byName = new Map(skills.map((skill) => [skill.name, skill]));
  }

  list(): Skill[] {
    return [...this.byName.values()];
  }

  get(name: string): Skill | undefined {
    return this.byName.get(name);
  }

  resolve(taskType: string, platform?: string): Skill[] {
    const task = normalize(taskType);
    const canonicalTask = TASK_ALIASES[task];
    if (canonicalTask === undefined) {
      return [];
    }

    const names =
      canonicalTask === 'market-entry-strategy'
        ? ['product-profitability', 'competition-analysis', 'market-entry-strategy']
        : [canonicalTask];

    const platformSkill = PLATFORM_ALIASES[normalize(platform)];
    if (platformSkill !== undefined) {
      names.push(platformSkill);
    }

    const resolved: Skill[] = [];
    const seen = new Set<string>();
    for (const name of names) {
      if (seen.has(name)) {
        continue;
      }
      const skill = this.byName.get(name);
      if (skill !== undefined) {
        resolved.push(skill);
        seen.add(name);
      }
    }
    return resolved;
  }
}

function normalize(value: string | undefined): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}
