import {
  McpServerConfigSchema,
  type McpServerConfig,
  type McpTransport,
} from '@product-intelligence/contracts';

/** Non-secret defaults, applied when a field is absent from the file. */
export const DEFAULT_MCP_SERVER_CONFIG = {
  enabled: true,
  approvalMode: 'manual',
  maxExposedTools: 20,
  connectTimeoutMs: 5000,
  toolTimeoutMs: 30000,
  maxCallsPerRun: 20,
  requestsPerMinute: 40,
} as const;

const SENSITIVE_HEADER_PATTERN = /^(secret-key|authorization|x-api-key|token|api-key)$/i;

export interface RawMcpServerEntry {
  type?: string;
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  'x-productIntelligence'?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ParsedServerEntry {
  config: McpServerConfig | undefined;
  secrets: Record<string, string>;
  needsSecret: Array<{ serverId: string; header: string }>;
  warnings: string[];
}

export interface McpImportPayload {
  servers: McpServerConfig[];
  secrets: Record<string, Record<string, string>>;
  needsSecret: Array<{ serverId: string; header: string }>;
  skipped: Array<{ id: string; reason: string }>;
}

const ENV_PLACEHOLDER = /^\$\{([A-Z0-9_]+)\}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function headersOf(entry: Record<string, unknown>): Record<string, unknown> {
  const headers = entry['headers'];
  if (!isPlainObject(headers)) {
    return {};
  }

  const result: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== null && value !== undefined) {
      result[name] = value;
    }
  }
  return result;
}

function resolveTransport(raw: string | undefined): McpTransport | undefined {
  switch ((raw ?? 'http').toLowerCase()) {
    case 'http':
    case 'streamablehttp':
    case 'streamable-http':
      return 'http';
    case 'sse':
      return 'sse';
    default:
      return undefined;
  }
}

function withScheme(url: string): string {
  return /^[a-z]+:\/\//i.test(url) ? url : `https://${url}`;
}

/** Extracts `?secret-key=` style credentials and returns them separately. */
function splitUrlSecrets(url: string): { url: string; secrets: Record<string, string> } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { url, secrets: {} };
  }

  const secrets: Record<string, string> = {};
  for (const key of parsed.searchParams.keys()) {
    if (!SENSITIVE_HEADER_PATTERN.test(key)) {
      continue;
    }
    const value = parsed.searchParams.get(key);
    if (value !== null && value.length > 0) {
      secrets[key] = value;
      parsed.searchParams.delete(key);
    }
  }

  const search = parsed.searchParams.toString();
  return {
    url: `${parsed.origin}${parsed.pathname}${search.length === 0 ? '' : `?${search}`}`,
    secrets,
  };
}

export function normalizeServerEntry(
  slug: string,
  entry: RawMcpServerEntry,
  options: { env?: Record<string, string | undefined> } = {},
): ParsedServerEntry {
  const warnings: string[] = [];
  const secrets: Record<string, string> = {};
  const needsSecret: Array<{ serverId: string; header: string }> = [];

  if (!isPlainObject(entry)) {
    warnings.push('server entry is not an object');
    return { config: undefined, secrets, needsSecret, warnings };
  }

  if (typeof entry.command === 'string') {
    warnings.push('stdio servers are not supported; only remote http/sse servers can be added');
    return { config: undefined, secrets, needsSecret, warnings };
  }

  const transport = resolveTransport(entry.type);
  if (transport === undefined) {
    warnings.push(`unsupported transport "${String(entry.type)}"; use http or sse`);
    return { config: undefined, secrets, needsSecret, warnings };
  }

  if (typeof entry.url !== 'string' || entry.url.trim() === '') {
    warnings.push('server is missing a url');
    return { config: undefined, secrets, needsSecret, warnings };
  }

  const rawUrl = withScheme(entry.url.trim());
  if (!rawUrl.startsWith('https://')) {
    warnings.push('MCP endpoints must use https');
    return { config: undefined, secrets, needsSecret, warnings };
  }

  const split = splitUrlSecrets(rawUrl);
  Object.assign(secrets, split.secrets);

  const headers: Record<string, string> = {};
  const secretHeaders = new Set<string>(Object.keys(split.secrets));

  for (const [name, value] of Object.entries(headersOf(entry))) {
    const text = typeof value === 'string' ? value : String(value);
    const placeholder = ENV_PLACEHOLDER.exec(text);
    const resolved =
      placeholder === null ? text : (options.env ?? process.env)[placeholder[1] ?? ''];

    if (!SENSITIVE_HEADER_PATTERN.test(name)) {
      headers[name] = text;
      continue;
    }

    if (placeholder !== null && (resolved === undefined || resolved === '')) {
      needsSecret.push({ serverId: slug, header: name });
      secretHeaders.add(name);
      continue;
    }

    secrets[name] = resolved ?? text;
    secretHeaders.add(name);
  }

  const product = isPlainObject(entry['x-productIntelligence'])
    ? entry['x-productIntelligence']
    : {};
  const candidate = {
    ...DEFAULT_MCP_SERVER_CONFIG,
    ...(typeof product['approvalMode'] === 'string'
      ? { approvalMode: product['approvalMode'] }
      : {}),
    ...(typeof product['maxExposedTools'] === 'number'
      ? { maxExposedTools: product['maxExposedTools'] }
      : {}),
    id: slug,
    name:
      typeof product['name'] === 'string' && product['name'].length > 0 ? product['name'] : slug,
    enabled: typeof product['enabled'] === 'boolean' ? product['enabled'] : true,
    transport,
    url: split.url,
    headers,
    secretHeaders: [...secretHeaders],
    toolAllowlist: Array.isArray(product['toolAllowlist']) ? product['toolAllowlist'] : [],
    toolDenylist: Array.isArray(product['toolDenylist']) ? product['toolDenylist'] : [],
    toolPolicies:
      typeof product['toolPolicies'] === 'object' && product['toolPolicies'] !== null
        ? (product['toolPolicies'] as Record<string, 'auto' | 'approval'>)
        : {},
  };

  const parsed = McpServerConfigSchema.safeParse(candidate);
  if (!parsed.success) {
    warnings.push(`invalid server configuration: ${parsed.error.issues[0]?.message ?? 'unknown'}`);
    return { config: undefined, secrets: {}, needsSecret, warnings };
  }

  return { config: parsed.data, secrets, needsSecret, warnings };
}

export function parseImportDocument(
  input: unknown,
  options: { env?: Record<string, string | undefined> } = {},
): McpImportPayload {
  let document: unknown;
  if (typeof input === 'string') {
    try {
      document = JSON.parse(input);
    } catch {
      throw new Error('import document is not valid JSON');
    }
  } else {
    document = input;
  }

  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    throw new Error('import document must be an object');
  }

  const mcpServers = (document as { mcpServers?: unknown }).mcpServers;
  if (typeof mcpServers !== 'object' || mcpServers === null || Array.isArray(mcpServers)) {
    throw new Error('import document must contain an "mcpServers" object');
  }

  const payload: McpImportPayload = { servers: [], secrets: {}, needsSecret: [], skipped: [] };

  for (const [slug, entry] of Object.entries(mcpServers as Record<string, unknown>)) {
    if (!isPlainObject(entry)) {
      payload.skipped.push({ id: slug, reason: 'entry is not an object' });
      continue;
    }

    const parsed = normalizeServerEntry(slug, entry as RawMcpServerEntry, options);
    if (parsed.config === undefined) {
      const reason = parsed.warnings.join('; ');
      payload.skipped.push({ id: slug, reason: reason === '' ? 'invalid entry' : reason });
      continue;
    }

    payload.servers.push(parsed.config);
    if (Object.keys(parsed.secrets).length > 0) {
      payload.secrets[parsed.config.id] = parsed.secrets;
    }
    payload.needsSecret.push(...parsed.needsSecret);
  }

  return payload;
}

export interface ExportDocument {
  version: 1;
  mcpServers: Record<
    string,
    {
      type: string;
      url: string;
      headers: Record<string, string>;
      'x-productIntelligence': Record<string, unknown>;
    }
  >;
}

/** Export never contains secret values or the names of secret headers. */
export function toExportDocument(servers: readonly McpServerConfig[]): ExportDocument {
  const mcpServers: ExportDocument['mcpServers'] = {};

  for (const server of servers) {
    const secretHeaders = new Set(server.secretHeaders);
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(server.headers)) {
      if (!secretHeaders.has(name) && !SENSITIVE_HEADER_PATTERN.test(name)) {
        headers[name] = value;
      }
    }

    mcpServers[server.id] = {
      type: server.transport === 'http' ? 'streamableHttp' : 'sse',
      url: splitUrlSecrets(server.url).url,
      headers,
      'x-productIntelligence': {
        id: server.id,
        name: server.name,
        enabled: server.enabled,
        toolAllowlist: server.toolAllowlist,
        toolDenylist: server.toolDenylist,
        toolPolicies: server.toolPolicies,
        approvalMode: server.approvalMode,
        maxExposedTools: server.maxExposedTools,
        connectTimeoutMs: server.connectTimeoutMs,
        toolTimeoutMs: server.toolTimeoutMs,
        maxCallsPerRun: server.maxCallsPerRun,
        requestsPerMinute: server.requestsPerMinute,
      },
    };
  }

  return { version: 1, mcpServers };
}
