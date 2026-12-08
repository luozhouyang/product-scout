/**
 * External tool naming, matching the Claude Code convention
 * `mcp__<server>__<tool>` so users can reason about names across clients.
 *
 * Provider limits cap the whole tool name at 128 characters. Long names keep a
 * prefix of the tool segment plus a short stable hash, so two long names cannot
 * collapse into one.
 */
export const MAX_TOOL_NAME_LENGTH = 128;

const SLUG_FALLBACK = 'mcp';
const SLUG_MAX_LENGTH = 16;
const HASH_LENGTH = 6;

export function toServerSlug(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, SLUG_MAX_LENGTH);
  return slug.length === 0 ? SLUG_FALLBACK : slug;
}

/** djb2: tiny, dependency-free, stable across runs and platforms. */
function stableHash(value: string): string {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36).padStart(HASH_LENGTH, '0').slice(-HASH_LENGTH);
}

function sanitizeToolSegment(toolName: string): string {
  return toolName
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .replace(/^_+/, '');
}

function toolPrefix(serverSlug: string): string {
  return `mcp__${toServerSlug(serverSlug)}__`;
}

export function namespaceToolName(serverSlug: string, toolName: string): string {
  const prefix = toolPrefix(serverSlug);
  // Hash the raw name so distinct long names keep distinct suffixes even when
  // sanitization maps them to the same character sequence.
  const segment = sanitizeToolSegment(toolName);
  const direct = `${prefix}${segment}`;

  if (direct.length <= MAX_TOOL_NAME_LENGTH) {
    return direct;
  }

  const suffix = `_${stableHash(toolName)}`;
  const available = MAX_TOOL_NAME_LENGTH - prefix.length - suffix.length;
  return `${prefix}${segment.slice(0, Math.max(1, available))}${suffix}`;
}

/** True when the untruncated name would exceed the provider limit. */
export function wasToolNameTruncated(serverSlug: string, toolName: string): boolean {
  return `${toolPrefix(serverSlug)}${sanitizeToolSegment(toolName)}`.length > MAX_TOOL_NAME_LENGTH;
}

export interface ToolNameMapping {
  serverId: string;
  originalName: string;
}

/**
 * Assigns namespaced names and keeps the reverse mapping, so persistence,
 * diagnostics and the UI never have to parse a string.
 */
export class ToolNameRegistry {
  readonly mapping = new Map<string, ToolNameMapping>();
  readonly duplicates: Array<{ serverId: string; toolName: string }> = [];

  register(serverSlug: string, toolName: string, serverId = serverSlug): string | undefined {
    const name = namespaceToolName(serverSlug, toolName);
    if (this.mapping.has(name)) {
      this.duplicates.push({ serverId, toolName });
      return undefined;
    }
    this.mapping.set(name, { serverId, originalName: toolName });
    return name;
  }
}
