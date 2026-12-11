import type { McpToolDefinition } from './tool-registry.ts';

/** The two advertised tool-surface budgets (§5.4). */
export type ToolsetName = 'core' | 'full';

/**
 * The 15-tool "core" budget from the CLI design (§4.2).
 *
 * The core set is the smallest surface that can run one evidence-first
 * research loop end to end: open a run, inspect its blackboard, collect the
 * evidence types the loop depends on, analyse competition and unit economics,
 * keep notes and publish. Everything else stays behind the full surface.
 */
export const CORE_TOOL_NAMES = [
  'start_research',
  'get_research_task',
  'get_research_context',
  'check_research',
  'note_finding',
  'finalize_research',
  'cancel_research',
  'search_marketplace_products',
  'get_listing_detail',
  'get_listing_observations',
  'search_trend_keywords',
  'get_keyword_trends',
  'discover_emerging_niches',
  'analyze_competition',
  'calculate_unit_economics',
] as const;

export type CoreToolName = (typeof CORE_TOOL_NAMES)[number];

const CORE_TOOL_NAME_SET: ReadonlySet<string> = new Set(CORE_TOOL_NAMES);

/**
 * Filters a definition list to the requested budget.
 *
 * Definition order is preserved: `core` is the full list minus the tools the
 * core budget does not expose, and `full` returns the list unchanged. Keeping
 * one ordered source avoids a second inventory drifting from the registry.
 */
export function resolveToolset(
  toolset: ToolsetName,
  definitions: readonly McpToolDefinition[],
): McpToolDefinition[] {
  if (toolset === 'full') {
    return [...definitions];
  }
  return definitions.filter((definition) => CORE_TOOL_NAME_SET.has(definition.name));
}
