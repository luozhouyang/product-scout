/**
 * Builds the model-facing skill catalog (spec §13.4).
 *
 * Only a skill's name and description reach the prompt: the body stays behind
 * the `load_skill` tool so a run pays for instructions only when it follows a
 * skill. Descriptions come from frontmatter and may be user-authored, so they
 * are flattened to a single line before they are embedded in the catalog.
 */

export type SkillSource = 'builtin' | 'global';

export interface SkillCandidate {
  name: string;
  description: string;
  content: string;
  source: SkillSource;
  enabled: boolean;
}

const CATALOG_HEADER = '## Available skills';
const CATALOG_INSTRUCTIONS =
  'Call `load_skill` with a skill name before following its instructions.';
const MAX_DESCRIPTION_CHARS = 240;
const ELLIPSIS = '…';

/**
 * Renders the enabled skills as a markdown section.
 *
 * Returns an empty string when no skill is enabled, so a caller can append the
 * result without checking. Each enabled skill contributes exactly one line; a
 * global skill is marked with `(global)` so the model knows it is user data.
 */
export function buildSkillCatalogPrompt(skills: readonly SkillCandidate[]): string {
  const lines = skills
    .filter((skill) => skill.enabled)
    .map((skill) => {
      const name = sanitizeInline(skill.name);
      const description = truncateDescription(sanitizeInline(skill.description));
      const suffix = skill.source === 'global' ? ' (global)' : '';
      return `- ${name}: ${description}${suffix}`;
    });

  if (lines.length === 0) {
    return '';
  }

  return [CATALOG_HEADER, '', CATALOG_INSTRUCTIONS, '', ...lines].join('\n');
}

/** Strips control characters and collapses whitespace onto a single line. */
function sanitizeInline(value: string): string {
  let stripped = '';
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code > 0x1f && code !== 0x7f) {
      stripped += value[index];
    }
  }
  return stripped.replace(/\s+/g, ' ').trim();
}

function truncateDescription(description: string): string {
  if (description.length <= MAX_DESCRIPTION_CHARS) {
    return description;
  }
  return `${description.slice(0, MAX_DESCRIPTION_CHARS - ELLIPSIS.length)}${ELLIPSIS}`;
}
