import type { ExternalToolPolicy, McpServerConfig } from '@product-intelligence/contracts';

export type ToolClassification = 'mutating' | 'read-only' | 'read-only-candidate' | 'unknown';

/**
 * Mutating verbs are checked first. They are generic English verbs; no vendor
 * vocabulary lives here. SellerSprite-style names such as `asin_detail` fall
 * into `read-only-candidate`, which the user must still accept explicitly.
 */
const MUTATING_VERBS = [
  'create',
  'update',
  'delete',
  'remove',
  'set',
  'save',
  'export',
  'purchase',
  'buy',
  'order',
  'pay',
  'charge',
  'upload',
  'import',
  'write',
  'submit',
  'send',
  'publish',
  'archive',
];

/** Unambiguously read-only verbs. */
const READ_ONLY_VERBS = [
  'get',
  'list',
  'search',
  'query',
  'describe',
  'read',
  'find',
  'stats',
  'stat',
  'analyze',
  'predict',
  'count',
  'check',
  'verify',
  'estimate',
];

/**
 * Opaque execution verbs. A name like `run_query` contains `query`, but the
 * call may still write or execute arbitrary SQL, so opaque verbs are never
 * trusted as read-only.
 */
const OPAQUE_VERBS = ['run', 'execute', 'start', 'stop'];

/** Read-only in practice but worth a human glance when first enabled. */
const READ_ONLY_CANDIDATE_VERBS = [
  'asin',
  'category',
  'keyword',
  'bsr',
  'keepa',
  'review',
  'traffic',
];

function tokens(toolName: string): string[] {
  return toolName
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

function containsVerb(tokensInName: readonly string[], verbs: readonly string[]): boolean {
  return tokensInName.some((token) => verbs.includes(token));
}

export function classifyToolName(toolName: string): ToolClassification {
  const parts = tokens(toolName);

  if (containsVerb(parts, MUTATING_VERBS)) {
    return 'mutating';
  }
  if (containsVerb(parts, OPAQUE_VERBS)) {
    return 'unknown';
  }
  if (containsVerb(parts, READ_ONLY_VERBS)) {
    return 'read-only';
  }
  if (containsVerb(parts, READ_ONLY_CANDIDATE_VERBS)) {
    return 'read-only-candidate';
  }
  return 'unknown';
}

/**
 * Resolves the effective policy for one tool.
 *
 * `manual` is the default and always asks. `read-only-auto` trusts the
 * classifier; `auto` trusts the server, which the user must have confirmed in
 * the add/edit dialog.
 *
 * Deliberately ignores MCP `readOnlyHint` annotations: they come from the
 * remote server, which is untrusted, and must never authorize automatic
 * execution on their own. Only a user's explicit server mode or per-tool
 * override can do that.
 */
export function resolveToolPolicy(
  server: McpServerConfig,
  toolName: string,
): ExternalToolPolicy {
  const override = server.toolPolicies[toolName];
  if (override !== undefined) {
    return override;
  }

  switch (server.approvalMode) {
    case 'auto':
      return 'auto';
    case 'read-only-auto': {
      const classification = classifyToolName(toolName);
      return classification === 'read-only' || classification === 'read-only-candidate'
        ? 'auto'
        : 'approval';
    }
    case 'manual':
    default:
      return 'approval';
  }
}

export function buildToolPolicies(
  server: McpServerConfig,
  toolNames: readonly string[],
): Array<{ originalName: string; policy: ExternalToolPolicy }> {
  return toolNames.map((originalName) => ({
    originalName,
    policy: resolveToolPolicy(server, originalName),
  }));
}

/**
 * Builds the AI SDK `toolApproval` object for namespaced external tools.
 *
 * External tools have no `mutates` metadata, so the resolved policy is the only
 * input. Internal tools keep their existing approval policy and are merged by
 * the caller. An unknown `serverId` fails closed: the tool is never trusted.
 */
export function approvalMapFor(
  servers: readonly McpServerConfig[],
  tools: ReadonlyArray<{ name: string; serverId: string; originalName: string }>,
): Record<string, 'user-approval' | undefined> {
  const byId = new Map(servers.map((server) => [server.id, server]));
  const result: Record<string, 'user-approval' | undefined> = {};

  for (const tool of tools) {
    const server = byId.get(tool.serverId);
    if (server === undefined) {
      result[tool.name] = 'user-approval';
      continue;
    }
    result[tool.name] =
      resolveToolPolicy(server, tool.originalName) === 'auto' ? undefined : 'user-approval';
  }

  return result;
}
