/**
 * The `load_skill` tool (spec §13.4).
 *
 * The catalog prompt lists skills by name only; this tool returns the body of
 * the skill the model picked. It deliberately exposes no filesystem details:
 * the model sees the skill name, its description and its instructions, never a
 * path it could use to read other files.
 */

import { tool } from 'ai';
import { z } from 'zod';

import type { SkillCandidate } from './prompt.ts';

/** Upper bound on a skill body handed back to the model. */
export const MAX_SKILL_BODY_BYTES = 128 * 1024;

const TRUNCATION_SUFFIX = '\n\n[truncated]';

export interface LoadSkillResult {
  name: string;
  description: string;
  content: string;
}

const loadSkillInputSchema = z.object({ name: z.string().min(1) });

/**
 * Creates a `load_skill` tool over the given skills.
 *
 * Lookup is case-insensitive so the model can echo a name in any casing. An
 * unknown name and a disabled skill both fail loudly, which lets the model
 * correct itself on the next step instead of silently receiving nothing.
 */
export function createLoadSkillTool(options: { skills: readonly SkillCandidate[] }) {
  const byName = new Map<string, SkillCandidate>();
  for (const skill of options.skills) {
    const key = skill.name.toLowerCase();
    if (!byName.has(key)) {
      byName.set(key, skill);
    }
  }

  return tool({
    description:
      'Load the full instructions for one available skill. Call this with the exact skill name before following the skill.',
    inputSchema: loadSkillInputSchema,
    execute: async ({ name }: z.infer<typeof loadSkillInputSchema>): Promise<LoadSkillResult> => {
      const skill = byName.get(name.toLowerCase());
      if (skill === undefined) {
        throw new Error(`unknown skill "${name}"`);
      }
      if (!skill.enabled) {
        throw new Error(`skill "${name}" is not enabled`);
      }
      return {
        name: skill.name,
        description: skill.description,
        content: truncateBody(skill.content),
      };
    },
  });
}

function truncateBody(content: string): string {
  const encoded = new TextEncoder().encode(content);
  if (encoded.byteLength <= MAX_SKILL_BODY_BYTES) {
    return content;
  }
  // Decode with a lenient decoder so a multi-byte character split at the limit
  // becomes a replacement character instead of throwing.
  const sliced = new TextDecoder('utf-8', { fatal: false }).decode(
    encoded.slice(0, MAX_SKILL_BODY_BYTES),
  );
  return `${sliced}${TRUNCATION_SUFFIX}`;
}
