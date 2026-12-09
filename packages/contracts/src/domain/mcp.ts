import { z } from 'zod';

import { IdSchema, NonNegativeIntSchema } from '../schemas/primitives.ts';

export const McpTransportSchema = z.enum(['http', 'sse']);
export type McpTransport = z.infer<typeof McpTransportSchema>;

export const McpApprovalModeSchema = z.enum(['manual', 'read-only-auto', 'auto']);
export type McpApprovalMode = z.infer<typeof McpApprovalModeSchema>;

export const ExternalToolPolicySchema = z.enum(['auto', 'approval']);
export type ExternalToolPolicy = z.infer<typeof ExternalToolPolicySchema>;

/**
 * `z.string().url()` is regex-based and can accept inputs `new URL()` rejects,
 * so parse defensively and let the refinements fail cleanly instead of throwing.
 */
function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/**
 * Accepts only `https:` URLs, matched case-insensitively, and rejects URLs with
 * embedded credentials (`https://user:pass@host`) so secrets never ride in the
 * endpoint string.
 */
const HttpsUrlSchema = z
  .string()
  .url()
  .refine((value) => parseUrl(value)?.protocol === 'https:', {
    message: 'MCP endpoints must use https',
  })
  .refine(
    (value) => {
      const parsed = parseUrl(value);
      return parsed !== null && parsed.username === '' && parsed.password === '';
    },
    { message: 'MCP endpoints must not embed credentials' },
  );

export const McpServerConfigSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  enabled: z.boolean().default(true),
  transport: McpTransportSchema,
  url: HttpsUrlSchema,
  headers: z.record(z.string(), z.string()).default({}),
  secretHeaders: z.array(z.string().min(1)).default([]),
  toolAllowlist: z.array(z.string().min(1)).default([]),
  toolDenylist: z.array(z.string().min(1)).default([]),
  toolPolicies: z.record(z.string(), ExternalToolPolicySchema).default({}),
  approvalMode: McpApprovalModeSchema.default('manual'),
  maxExposedTools: NonNegativeIntSchema.default(20),
  connectTimeoutMs: NonNegativeIntSchema.default(5000),
  toolTimeoutMs: NonNegativeIntSchema.default(30000),
  maxCallsPerRun: NonNegativeIntSchema.default(20),
  requestsPerMinute: NonNegativeIntSchema.default(40),
});

export type McpServerConfig = z.infer<typeof McpServerConfigSchema>;

/**
 * Partial upsert: the settings store enforces required fields on create and
 * merges on update, so `name`, `transport` and `url` are optional here. `url`
 * is still validated as https whenever it is present.
 */
export const McpServerUpsertSchema = McpServerConfigSchema.partial()
  .extend({
    url: HttpsUrlSchema.optional(),
  })
  .extend({
    /** Write-only; values are stored in SecretStore and never echoed back. */
    secrets: z.record(z.string(), z.string()).optional(),
  });

export type McpServerUpsert = z.infer<typeof McpServerUpsertSchema>;

/**
 * Safe-to-serialize view of a server. `headers` must already be secret-free and
 * `lastError` must already be redacted before this crosses IPC.
 */
export const McpServerSummarySchema = McpServerConfigSchema.extend({
  hasSecret: z.record(z.string(), z.boolean()).default({}),
  toolCount: NonNegativeIntSchema.default(0),
  exposedCount: NonNegativeIntSchema.default(0),
  status: z.enum(['unknown', 'connected', 'error']).default('unknown'),
  lastError: z.string().optional(),
});

export type McpServerSummary = z.infer<typeof McpServerSummarySchema>;

export const McpToolSchema = z.object({
  name: z.string().min(1),
  originalName: z.string().min(1),
  serverId: IdSchema,
  description: z.string(),
  approval: ExternalToolPolicySchema,
  exposed: z.boolean(),
  readOnlyHint: z.boolean().optional(),
});

export type McpTool = z.infer<typeof McpToolSchema>;

export const McpTestResultSchema = z.object({
  ok: z.boolean(),
  latencyMs: NonNegativeIntSchema,
  toolCount: NonNegativeIntSchema,
  tools: z.array(z.string()),
  error: z.string().optional(),
});

export type McpTestResult = z.infer<typeof McpTestResultSchema>;

export const McpImportResultSchema = z.object({
  imported: z.array(IdSchema),
  skipped: z.array(z.object({ id: z.string(), reason: z.string() })),
  needsSecret: z.array(z.object({ serverId: IdSchema, header: z.string().min(1) })),
});

export type McpImportResult = z.infer<typeof McpImportResultSchema>;
