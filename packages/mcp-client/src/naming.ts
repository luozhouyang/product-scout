/**
 * External tool naming, matching the Claude Code convention
 * `mcp__<server>__<tool>` so users can reason about names across clients.
 *
 * Provider limits cap the whole tool name at 128 characters. Long names keep a
 * prefix of the tool segment plus a short stable hash, so a collision between
 * two long names is negligibly unlikely rather than guaranteed.
 *
 * Server slugs are capped at 16 characters too, for the same reason: two long
 * server ids that share a prefix must not both resolve to the same slug.
 */
export const MAX_TOOL_NAME_LENGTH = 128;

const SLUG_FALLBACK = 'mcp';
const SLUG_MAX_LENGTH = 16;
const SLUG_HASH_LENGTH = 4;
const HASH_LENGTH = 6;

export function toServerSlug(value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '');

  if (normalized.length === 0) {
    return SLUG_FALLBACK;
  }

  if (normalized.length <= SLUG_MAX_LENGTH) {
    return normalized;
  }

  // Keep a prefix of the full value plus a hash of all of it, so:
  // - no trailing underscore is reintroduced by the slice (idempotent), and
  // - 'brave-search-api-2' does not silently become 'brave-search-api'.
  const hashSuffix = `_${stableHash(normalized, SLUG_HASH_LENGTH)}`;
  const head = normalized.slice(0, SLUG_MAX_LENGTH - hashSuffix.length).replace(/_+$/, '');
  return `${head}${hashSuffix}`;
}

/** djb2: tiny, dependency-free, stable across runs and platforms. */
function stableHash(value: string, length = HASH_LENGTH): string {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36).padStart(length, '0').slice(-length);
}

function sanitizeToolSegment(toolName: string): string {
  return toolName
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .replace(/^_+/, '');
}

/**
 * The segment that follows the prefix. A tool name with no usable characters
 * would otherwise collapse to the bare prefix, so fall back to its hash.
 */
function toolSegmentFor(toolName: string): string {
  const sanitized = sanitizeToolSegment(toolName);
  return sanitized.length === 0 ? stableHash(toolName) : sanitized;
}

function toolPrefix(serverSlug: string): string {
  return `mcp__${toServerSlug(serverSlug)}__`;
}

export function namespaceToolName(serverSlug: string, toolName: string): string {
  const prefix = toolPrefix(serverSlug);
  // Hash the raw name so distinct long names keep distinct suffixes even when
  // sanitization maps them to the same character sequence.
  const segment = toolSegmentFor(toolName);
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
  return `${toolPrefix(serverSlug)}${toolSegmentFor(toolName)}`.length > MAX_TOOL_NAME_LENGTH;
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
