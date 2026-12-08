import { z } from 'zod';

import { IdSchema, NonNegativeIntSchema, UrlSchema } from '../schemas/primitives.ts';

export const McpTransportSchema = z.enum(['http', 'sse']);
export type McpTransport = z.infer<typeof McpTransportSchema>;

export const McpApprovalModeSchema = z.enum(['manual', 'read-only-auto', 'auto']);
export type McpApprovalMode = z.infer<typeof McpApprovalModeSchema>;

export const ExternalToolPolicySchema = z.enum(['auto', 'approval']);
export type ExternalToolPolicy = z.infer<typeof ExternalToolPolicySchema>;

const HttpsUrlSchema = UrlSchema.refine((value) => value.startsWith('https://'), {
  message: 'MCP endpoints must use https',
});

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

export const McpServerUpsertSchema = McpServerConfigSchema.partial()
  .extend({
    name: z.string().min(1),
    transport: McpTransportSchema,
    url: HttpsUrlSchema,
  })
  .extend({
    /** Write-only; values are stored in SecretStore and never echoed back. */
    secrets: z.record(z.string(), z.string()).optional(),
  });

export type McpServerUpsert = z.infer<typeof McpServerUpsertSchema>;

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
