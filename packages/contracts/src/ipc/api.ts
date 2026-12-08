import { z } from 'zod';

import { AgentMessageSchema, AgentPlanSchema, AgentSessionSchema } from '../domain/agent.ts';
import { EvidenceSchema } from '../domain/evidence.ts';
import { MarketSchema, TrendObservationSchema } from '../domain/market.ts';
import {
  OpportunityEvidenceSchema,
  OpportunitySchema,
  OpportunityScoreSchema,
} from '../domain/opportunity.ts';
import {
  McpImportResultSchema,
  McpServerSummarySchema,
  McpServerUpsertSchema,
  McpTestResultSchema,
  McpToolSchema,
} from '../domain/mcp.ts';
import { DataSourceSchema, PlatformSchema } from '../domain/platform.ts';
import {
  ProfitCalculationInputSchema,
  ProfitCalculationResultSchema,
  ProfitScenarioSchema,
} from '../domain/profit.ts';
import {
  ResearchTaskInputSchema,
  ResearchTaskSchema,
  ResearchTaskStepSchema,
  TaskStatusSchema,
} from '../domain/research.ts';
import { ReportFormatSchema, ResearchReportSchema } from '../domain/report.ts';
import { PricingStrategySchema, SupplierQuoteSchema, SupplierSchema } from '../domain/supplier.ts';
import {
  ConfidenceSchema,
  CurrencySchema,
  IdSchema,
  IsoDateSchema,
  JsonObjectSchema,
  NonNegativeIntSchema,
  NonNegativeNumberSchema,
  PositiveIntSchema,
  ScoreSchema,
  UrlSchema,
} from '../schemas/primitives.ts';

const PaginationSchema = z.object({
  limit: PositiveIntSchema.optional(),
  offset: NonNegativeIntSchema.optional(),
});

export const AppInfoSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
  isPackaged: z.boolean(),
  platform: z.enum(['darwin', 'win32', 'linux']),
  userDataPath: z.string().min(1),
});

export type AppInfo = z.infer<typeof AppInfoSchema>;

export const AppSettingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']),
  locale: z.string().min(1),
  defaultCurrency: CurrencySchema,
  dataRetentionDays: NonNegativeIntSchema,
});

export type AppSettings = z.infer<typeof AppSettingsSchema>;

export const AppSettingsUpdateSchema = AppSettingsSchema.partial();

export type AppSettingsUpdate = z.infer<typeof AppSettingsUpdateSchema>;

export const BrowserSchema = z.enum(['chrome', 'chromium', 'edge', 'brave']);

export type Browser = z.infer<typeof BrowserSchema>;

export const ExtensionBrowserStatusSchema = z.object({
  browser: BrowserSchema,
  detected: z.boolean(),
  installed: z.boolean(),
});

export type ExtensionBrowserStatus = z.infer<typeof ExtensionBrowserStatusSchema>;

export const ExtensionStatusSchema = z.object({
  installed: z.boolean(),
  connected: z.boolean(),
  browser: BrowserSchema.optional(),
  /** Per-browser detection/installation state; `browser` stays for old callers. */
  browsers: z.array(ExtensionBrowserStatusSchema).optional(),
  /** Persisted extension id (userData) or the configured build-time id. */
  extensionId: z.string().optional(),
  extensionVersion: z.string().optional(),
  nativeHostVersion: z.string().optional(),
  lastSeenAt: IsoDateSchema.optional(),
});

export type ExtensionStatus = z.infer<typeof ExtensionStatusSchema>;

export const InstallNativeHostInputSchema = z.object({
  browser: BrowserSchema,
  force: z.boolean().optional(),
});

export type InstallNativeHostInput = z.infer<typeof InstallNativeHostInputSchema>;

export const InstallNativeHostResultSchema = z.object({
  installed: z.boolean(),
  manifestPath: z.string().min(1),
  socketPath: z.string().optional(),
});

export type InstallNativeHostResult = z.infer<typeof InstallNativeHostResultSchema>;

export const UninstallNativeHostInputSchema = z.object({
  browser: BrowserSchema,
});

export type UninstallNativeHostInput = z.infer<typeof UninstallNativeHostInputSchema>;

export const UninstallNativeHostResultSchema = z.object({
  removed: z.boolean(),
  manifestPath: z.string().min(1),
  configRemoved: z.boolean(),
});

export type UninstallNativeHostResult = z.infer<typeof UninstallNativeHostResultSchema>;

export const SetExtensionIdInputSchema = z.object({
  extensionId: z.string().regex(/^[a-p]{32}$/u, 'Extension id must be 32 characters in a-p'),
});

export type SetExtensionIdInput = z.infer<typeof SetExtensionIdInputSchema>;

export const SetExtensionIdResultSchema = z.object({
  extensionId: z.string().min(1),
});

export type SetExtensionIdResult = z.infer<typeof SetExtensionIdResultSchema>;

export const DatabaseInfoSchema = z.object({
  path: z.string().min(1),
  sizeBytes: NonNegativeIntSchema,
  schemaVersion: z.string().min(1),
  walMode: z.boolean(),
});

export type DatabaseInfo = z.infer<typeof DatabaseInfoSchema>;

export const DatabaseBackupInputSchema = z.object({
  destinationPath: z.string().optional(),
});

export type DatabaseBackupInput = z.infer<typeof DatabaseBackupInputSchema>;

export const DatabaseBackupResultSchema = z.object({
  filePath: z.string().min(1),
  sizeBytes: NonNegativeIntSchema,
  createdAt: IsoDateSchema,
});

export type DatabaseBackupResult = z.infer<typeof DatabaseBackupResultSchema>;

export const PlatformUpdateInputSchema = z.object({
  id: IdSchema,
  displayName: z.string().min(1),
});

export type PlatformUpdateInput = z.infer<typeof PlatformUpdateInputSchema>;

/** Upsert payload for a data source; new rows may omit the id, enabled and config. */
export const DataSourceUpsertSchema = DataSourceSchema.extend({
  id: IdSchema.optional(),
  enabled: z.boolean().optional(),
  config: JsonObjectSchema.optional(),
});

export type DataSourceUpsert = z.infer<typeof DataSourceUpsertSchema>;

export const DashboardCountsSchema = z.object({
  platforms: NonNegativeIntSchema,
  listings: NonNegativeIntSchema,
  sellers: NonNegativeIntSchema,
  reviews: NonNegativeIntSchema,
  opportunities: NonNegativeIntSchema,
  researchTasks: NonNegativeIntSchema,
});

export type DashboardCounts = z.infer<typeof DashboardCountsSchema>;

export const DashboardSummarySchema = z.object({
  available: z.boolean(),
  counts: DashboardCountsSchema,
  recentTasks: z.array(ResearchTaskSchema),
  topOpportunities: z.array(OpportunitySchema),
  warnings: z.array(z.string()),
});

export type DashboardSummary = z.infer<typeof DashboardSummarySchema>;

export const ResearchListInputSchema = PaginationSchema.extend({
  status: TaskStatusSchema.optional(),
});

export type ResearchListInput = z.infer<typeof ResearchListInputSchema>;

export const ResearchIdInputSchema = z.object({
  id: IdSchema,
});

export type ResearchIdInput = z.infer<typeof ResearchIdInputSchema>;

export const ResearchUpdateInputSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
});

export type ResearchUpdateInput = z.infer<typeof ResearchUpdateInputSchema>;

export const ResearchRerunStepInputSchema = z.object({
  taskId: IdSchema,
  stepId: IdSchema,
});

export type ResearchRerunStepInput = z.infer<typeof ResearchRerunStepInputSchema>;

export const ResearchPlanInputSchema = z.object({
  goal: z.string().min(1),
  platforms: z.array(z.string().min(1)).optional(),
});

export type ResearchPlanInput = z.infer<typeof ResearchPlanInputSchema>;

export const OpportunityListInputSchema = PaginationSchema.extend({
  nicheId: IdSchema.optional(),
  status: z.string().min(1).optional(),
  minScore: ScoreSchema.optional(),
});

export type OpportunityListInput = z.infer<typeof OpportunityListInputSchema>;

export const OpportunityIdInputSchema = z.object({
  id: IdSchema,
});

export type OpportunityIdInput = z.infer<typeof OpportunityIdInputSchema>;

export const OpportunityDetailSchema = z.object({
  opportunity: OpportunitySchema,
  score: OpportunityScoreSchema.optional(),
  evidence: z.array(OpportunityEvidenceSchema),
});

export type OpportunityDetail = z.infer<typeof OpportunityDetailSchema>;

export const MarketIdInputSchema = z.object({
  marketId: IdSchema,
});

export type MarketIdInput = z.infer<typeof MarketIdInputSchema>;

export const MarketOverviewSchema = z.object({
  market: MarketSchema,
  available: z.boolean(),
  listingCount: NonNegativeIntSchema,
  sellerCount: NonNegativeIntSchema,
  keywordCount: NonNegativeIntSchema,
  averagePrice: NonNegativeNumberSchema.optional(),
  confidence: ConfidenceSchema,
  warnings: z.array(z.string()),
});

export type MarketOverview = z.infer<typeof MarketOverviewSchema>;

export const MarketTrendsInputSchema = z.object({
  marketId: IdSchema,
  keywordIds: z.array(IdSchema).optional(),
  limit: PositiveIntSchema.optional(),
});

export type MarketTrendsInput = z.infer<typeof MarketTrendsInputSchema>;

export const CompetitionAnalysisInputSchema = z.object({
  marketId: IdSchema,
  nicheId: IdSchema.optional(),
});

export type CompetitionAnalysisInput = z.infer<typeof CompetitionAnalysisInputSchema>;

export const PriceRangeSchema = z.object({
  minimum: NonNegativeNumberSchema,
  maximum: NonNegativeNumberSchema,
});

export type PriceRange = z.infer<typeof PriceRangeSchema>;

export const CompetitionAnalysisSchema = z.object({
  competitorCount: NonNegativeIntSchema,
  sellerConcentration: ConfidenceSchema,
  averagePrice: NonNegativeNumberSchema.optional(),
  priceRange: PriceRangeSchema.optional(),
  confidence: ConfidenceSchema,
  warnings: z.array(z.string()),
});

export type CompetitionAnalysis = z.infer<typeof CompetitionAnalysisSchema>;

export const CustomerAnalysisInputSchema = z.object({
  marketId: IdSchema,
  nicheId: IdSchema.optional(),
});

export type CustomerAnalysisInput = z.infer<typeof CustomerAnalysisInputSchema>;

/** Dashboard share summary; distinct from the §11.2 `CustomerSegment`. */
export const CustomerAnalysisSegmentSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  share: ConfidenceSchema.optional(),
});

export type CustomerAnalysisSegment = z.infer<typeof CustomerAnalysisSegmentSchema>;

export const CustomerAnalysisSchema = z.object({
  segments: z.array(CustomerAnalysisSegmentSchema),
  painPoints: z.array(z.string()),
  motivations: z.array(z.string()),
  confidence: ConfidenceSchema,
  warnings: z.array(z.string()),
});

export type CustomerAnalysis = z.infer<typeof CustomerAnalysisSchema>;

export const ProfitSimulationInputSchema = z.object({
  base: ProfitCalculationInputSchema,
  sellingPrices: z.array(NonNegativeNumberSchema).optional(),
  purchaseCosts: z.array(NonNegativeNumberSchema).optional(),
  advertisingCosts: z.array(NonNegativeNumberSchema).optional(),
  refundRates: z.array(ConfidenceSchema).optional(),
  exchangeRates: z.array(z.number().positive()).optional(),
});

export type ProfitSimulationInput = z.infer<typeof ProfitSimulationInputSchema>;

export const ProfitSimulationResultSchema = z.object({
  label: z.string().min(1),
  input: ProfitCalculationInputSchema,
  result: ProfitCalculationResultSchema,
});

export type ProfitSimulationResult = z.infer<typeof ProfitSimulationResultSchema>;

export const ProfitSaveScenarioInputSchema = z.object({
  name: z.string().min(1),
  input: ProfitCalculationInputSchema,
  pricingStrategy: PricingStrategySchema.optional(),
});

export type ProfitSaveScenarioInput = z.infer<typeof ProfitSaveScenarioInputSchema>;

export const ProfitScenarioIdInputSchema = z.object({
  id: IdSchema,
});

export type ProfitScenarioIdInput = z.infer<typeof ProfitScenarioIdInputSchema>;

export const SourcingListSuppliersInputSchema = PaginationSchema.extend({
  query: z.string().optional(),
  platform: z.string().min(1).optional(),
});

export type SourcingListSuppliersInput = z.infer<typeof SourcingListSuppliersInputSchema>;

export const SourcingGetQuotesInputSchema = z.object({
  supplierId: IdSchema.optional(),
  productId: IdSchema.optional(),
});

export type SourcingGetQuotesInput = z.infer<typeof SourcingGetQuotesInputSchema>;

/** Upsert payload for a supplier; `verificationStatus` stays required so callers pick it. */
export const SupplierUpsertSchema = SupplierSchema.extend({
  id: IdSchema.optional(),
  name: z.string().min(1),
  metadata: JsonObjectSchema.optional(),
});

export type SupplierUpsert = z.infer<typeof SupplierUpsertSchema>;

export const SupplierQuoteUpsertSchema = SupplierQuoteSchema.extend({
  id: IdSchema.optional(),
});

export type SupplierQuoteUpsert = z.infer<typeof SupplierQuoteUpsertSchema>;

export const ReportsListInputSchema = PaginationSchema.extend({
  taskId: IdSchema.optional(),
  opportunityId: IdSchema.optional(),
  format: ReportFormatSchema.optional(),
});

export type ReportsListInput = z.infer<typeof ReportsListInputSchema>;

export const ReportsExportInputSchema = z.object({
  reportId: IdSchema,
  format: ReportFormatSchema,
});

export type ReportsExportInput = z.infer<typeof ReportsExportInputSchema>;

export const ReportsIdInputSchema = z.object({
  reportId: IdSchema,
});

export type ReportsIdInput = z.infer<typeof ReportsIdInputSchema>;

export const AiProviderKindSchema = z.enum(['openai', 'anthropic', 'openai_compatible', 'ollama']);

export type AiProviderKind = z.infer<typeof AiProviderKindSchema>;

export const AiProviderSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  kind: AiProviderKindSchema,
  baseUrl: UrlSchema.optional(),
  model: z.string().min(1),
  enabled: z.boolean(),
  hasApiKey: z.boolean(),
});

export type AiProvider = z.infer<typeof AiProviderSchema>;

export const AiProviderUpsertSchema = z.object({
  id: IdSchema.optional(),
  name: z.string().min(1),
  kind: AiProviderKindSchema,
  baseUrl: UrlSchema.optional(),
  model: z.string().min(1),
  apiKey: z.string().optional(),
  enabled: z.boolean().optional(),
});

export type AiProviderUpsert = z.infer<typeof AiProviderUpsertSchema>;

export const AiProviderIdInputSchema = z.object({
  providerId: IdSchema,
});

export type AiProviderIdInput = z.infer<typeof AiProviderIdInputSchema>;

export const AiTestProviderInputSchema = z.object({
  providerId: IdSchema,
});

export type AiTestProviderInput = z.infer<typeof AiTestProviderInputSchema>;

export const AiTestProviderResultSchema = z.object({
  ok: z.boolean(),
  latencyMs: NonNegativeIntSchema.optional(),
  error: z.string().optional(),
});

export type AiTestProviderResult = z.infer<typeof AiTestProviderResultSchema>;

export const AiChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant', 'system']),
  content: z.string(),
});

export type AiChatMessage = z.infer<typeof AiChatMessageSchema>;

export const AiChatInputSchema = z.object({
  messages: z.array(AiChatMessageSchema).min(1),
  providerId: IdSchema.optional(),
  model: z.string().optional(),
});

export type AiChatInput = z.infer<typeof AiChatInputSchema>;

export const AiChatResultSchema = z.object({
  content: z.string(),
  model: z.string().min(1),
  usage: z
    .object({
      inputTokens: NonNegativeIntSchema,
      outputTokens: NonNegativeIntSchema,
    })
    .optional(),
});

export type AiChatResult = z.infer<typeof AiChatResultSchema>;

export const SkillSchema = z.object({
  /** Stable id used by `skills.setEnabled`; `<source>:<root>:<name>`. */
  id: z.string().min(1).optional(),
  name: z.string().min(1),
  description: z.string().min(1),
  /** Optional in the Agent Skills spec; the loader fills a default. */
  version: z.string().min(1).default('1'),
  tools: z.array(z.string().min(1)).default([]),
  content: z.string().optional(),
  source: z.enum(['builtin', 'global']).default('builtin'),
  enabled: z.boolean().default(true),
  path: z.string().optional(),
  warnings: z.array(z.string()).default([]),
  shadowedBy: z.string().optional(),
  editable: z.literal(false).default(false),
});

export type Skill = z.infer<typeof SkillSchema>;

export const AgentSessionIdInputSchema = z.object({
  sessionId: IdSchema,
});

export type AgentSessionIdInput = z.infer<typeof AgentSessionIdInputSchema>;

export const AgentSessionUpdateInputSchema = z.object({
  sessionId: IdSchema,
  goal: z.string().min(1),
});

export type AgentSessionUpdateInput = z.infer<typeof AgentSessionUpdateInputSchema>;

/** A single AI SDK `UIMessage`, kept loosely typed until the runtime validates it. */
export const AgentChatMessageSchema = z.record(z.string(), z.unknown());

export const AgentChatStartInputSchema = z.object({
  sessionId: IdSchema,
  runId: IdSchema.optional(),
  messages: z.array(AgentChatMessageSchema).min(1),
  trigger: z.enum(['submit-message', 'regenerate-message']),
  messageId: IdSchema.optional(),
  /** Force-enable these skills for this run (by name). */
  skillNames: z.array(z.string().min(1)).optional(),
  /** Force-disable these skills for this run (by name). */
  disabledSkillNames: z.array(z.string().min(1)).optional(),
});

export type AgentChatStartInput = z.infer<typeof AgentChatStartInputSchema>;

export const AgentChatCancelInputSchema = z.object({
  sessionId: IdSchema,
  runId: IdSchema,
});

export type AgentChatCancelInput = z.infer<typeof AgentChatCancelInputSchema>;

export const AgentChatReconnectInputSchema = z.object({ sessionId: IdSchema });

export type AgentChatReconnectInput = z.infer<typeof AgentChatReconnectInputSchema>;

export const AgentStreamEventSchema = z.object({
  runId: IdSchema,
  seq: NonNegativeIntSchema,
  chunk: z.record(z.string(), z.unknown()),
});

export type AgentStreamEvent = z.infer<typeof AgentStreamEventSchema>;

export const AgentGetSessionOutputSchema = z.object({
  session: AgentSessionSchema,
  messages: z.array(AgentMessageSchema),
});

export type AgentGetSessionOutput = z.infer<typeof AgentGetSessionOutputSchema>;

export const AgentChatReconnectOutputSchema = z.object({
  runId: IdSchema.optional(),
  chunks: z.array(AgentChatMessageSchema),
});

export type AgentChatReconnectOutput = z.infer<typeof AgentChatReconnectOutputSchema>;

export const IpcMap = {
  'app.getInfo': { input: z.undefined(), output: AppInfoSchema },
  'settings.get': { input: z.undefined(), output: AppSettingsSchema },
  'settings.update': { input: AppSettingsUpdateSchema, output: AppSettingsSchema },
  'extension.getStatus': { input: z.undefined(), output: ExtensionStatusSchema },
  'extension.installNativeHost': {
    input: InstallNativeHostInputSchema,
    output: InstallNativeHostResultSchema,
  },
  'extension.uninstallNativeHost': {
    input: UninstallNativeHostInputSchema,
    output: UninstallNativeHostResultSchema,
  },
  'extension.setExtensionId': {
    input: SetExtensionIdInputSchema,
    output: SetExtensionIdResultSchema,
  },
  'database.getInfo': { input: z.undefined(), output: DatabaseInfoSchema },
  'database.backup': { input: DatabaseBackupInputSchema, output: DatabaseBackupResultSchema },
  'platforms.list': { input: z.undefined(), output: z.array(PlatformSchema) },
  'platforms.setEnabled': {
    input: z.object({ id: IdSchema, enabled: z.boolean() }),
    output: PlatformSchema,
  },
  'platforms.update': {
    input: PlatformUpdateInputSchema,
    output: PlatformSchema,
  },
  'dataSources.list': { input: z.undefined(), output: z.array(DataSourceSchema) },
  'dataSources.save': { input: DataSourceUpsertSchema, output: DataSourceSchema },
  'dataSources.delete': {
    input: z.object({ id: IdSchema }),
    output: z.object({ deleted: z.boolean() }),
  },
  'dashboard.getSummary': { input: z.undefined(), output: DashboardSummarySchema },
  'evidence.get': {
    input: z.object({ evidenceId: IdSchema }),
    output: EvidenceSchema,
  },
  'research.create': { input: ResearchTaskInputSchema, output: ResearchTaskSchema },
  'research.list': { input: ResearchListInputSchema, output: z.array(ResearchTaskSchema) },
  'research.get': { input: ResearchIdInputSchema, output: ResearchTaskSchema },
  'research.start': { input: ResearchIdInputSchema, output: ResearchTaskSchema },
  'research.pause': { input: ResearchIdInputSchema, output: ResearchTaskSchema },
  'research.resume': { input: ResearchIdInputSchema, output: ResearchTaskSchema },
  'research.cancel': { input: ResearchIdInputSchema, output: ResearchTaskSchema },
  'research.rerunStep': {
    input: ResearchRerunStepInputSchema,
    output: ResearchTaskStepSchema,
  },
  'research.plan': { input: ResearchPlanInputSchema, output: AgentPlanSchema },
  'research.update': { input: ResearchUpdateInputSchema, output: ResearchTaskSchema },
  'research.delete': {
    input: ResearchIdInputSchema,
    output: z.object({ deleted: z.boolean() }),
  },
  'opportunities.list': {
    input: OpportunityListInputSchema,
    output: z.array(OpportunitySchema),
  },
  'opportunities.get': { input: OpportunityIdInputSchema, output: OpportunityDetailSchema },
  'market.getOverview': { input: MarketIdInputSchema, output: MarketOverviewSchema },
  'market.getTrends': {
    input: MarketTrendsInputSchema,
    output: z.array(TrendObservationSchema),
  },
  'market.getCompetition': {
    input: CompetitionAnalysisInputSchema,
    output: CompetitionAnalysisSchema,
  },
  'market.getCustomer': {
    input: CustomerAnalysisInputSchema,
    output: CustomerAnalysisSchema,
  },
  'profit.calculate': {
    input: ProfitCalculationInputSchema,
    output: ProfitCalculationResultSchema,
  },
  'profit.simulate': {
    input: ProfitSimulationInputSchema,
    output: z.array(ProfitSimulationResultSchema),
  },
  'profit.saveScenario': {
    input: ProfitSaveScenarioInputSchema,
    output: ProfitScenarioSchema,
  },
  'profit.listScenarios': {
    input: PaginationSchema,
    output: z.array(ProfitScenarioSchema),
  },
  'profit.deleteScenario': {
    input: ProfitScenarioIdInputSchema,
    output: z.object({ deleted: z.boolean() }),
  },
  'sourcing.listSuppliers': {
    input: SourcingListSuppliersInputSchema,
    output: z.array(SupplierSchema),
  },
  'sourcing.getQuotes': {
    input: SourcingGetQuotesInputSchema,
    output: z.array(SupplierQuoteSchema),
  },
  'sourcing.saveSupplier': { input: SupplierUpsertSchema, output: SupplierSchema },
  'sourcing.deleteSupplier': {
    input: z.object({ id: IdSchema }),
    output: z.object({ deleted: z.boolean() }),
  },
  'sourcing.saveQuote': { input: SupplierQuoteUpsertSchema, output: SupplierQuoteSchema },
  'sourcing.deleteQuote': {
    input: z.object({ id: IdSchema }),
    output: z.object({ deleted: z.boolean() }),
  },
  'reports.list': { input: ReportsListInputSchema, output: z.array(ResearchReportSchema) },
  'reports.export': { input: ReportsExportInputSchema, output: ResearchReportSchema },
  'reports.delete': {
    input: ReportsIdInputSchema,
    output: z.object({ deleted: z.boolean() }),
  },
  'reports.open': {
    input: ReportsIdInputSchema,
    output: z.object({ opened: z.boolean() }),
  },
  'ai.listProviders': { input: z.undefined(), output: z.array(AiProviderSchema) },
  'ai.saveProvider': { input: AiProviderUpsertSchema, output: AiProviderSchema },
  'ai.deleteProvider': {
    input: AiProviderIdInputSchema,
    output: z.object({ deleted: z.boolean() }),
  },
  'ai.testProvider': { input: AiTestProviderInputSchema, output: AiTestProviderResultSchema },
  'ai.chat': { input: AiChatInputSchema, output: AiChatResultSchema },
  'skills.list': { input: z.undefined(), output: z.array(SkillSchema) },
  'skills.refresh': { input: z.undefined(), output: z.array(SkillSchema) },
  'skills.get': { input: z.object({ id: z.string().min(1) }), output: SkillSchema },
  'skills.setEnabled': {
    input: z.object({ id: z.string().min(1), enabled: z.boolean() }),
    output: z.undefined(),
  },
  'skills.getSettings': {
    input: z.undefined(),
    output: z.object({ scanGlobal: z.boolean(), roots: z.array(z.string()) }),
  },
  'skills.setScanGlobal': {
    input: z.object({ enabled: z.boolean() }),
    output: z.undefined(),
  },
  'skills.setRoots': {
    input: z.object({ roots: z.array(z.string().min(1)) }),
    output: z.undefined(),
  },
  'mcp.listServers': { input: z.undefined(), output: z.array(McpServerSummarySchema) },
  'mcp.saveServer': { input: McpServerUpsertSchema, output: McpServerSummarySchema },
  'mcp.deleteServer': {
    input: z.object({ id: IdSchema }),
    output: z.object({ deleted: z.boolean() }),
  },
  'mcp.importServers': {
    input: z.object({ document: z.unknown() }),
    output: McpImportResultSchema,
  },
  'mcp.exportServers': { input: z.undefined(), output: z.unknown() },
  'mcp.testServer': { input: z.object({ id: IdSchema }), output: McpTestResultSchema },
  'mcp.listTools': { input: z.undefined(), output: z.array(McpToolSchema) },
  'mcp.setToolExposed': {
    input: z.object({ serverId: IdSchema, toolName: z.string().min(1), exposed: z.boolean() }),
    output: z.undefined(),
  },
  'agent.chat.start': {
    input: AgentChatStartInputSchema,
    output: z.object({ runId: IdSchema }),
  },
  'agent.chat.cancel': {
    input: AgentChatCancelInputSchema,
    output: z.object({ cancelled: z.boolean() }),
  },
  'agent.chat.reconnect': {
    input: AgentChatReconnectInputSchema,
    output: AgentChatReconnectOutputSchema,
  },
  'agent.listSessions': { input: z.undefined(), output: z.array(AgentSessionSchema) },
  'agent.getSession': {
    input: AgentSessionIdInputSchema,
    output: AgentGetSessionOutputSchema,
  },
  'agent.updateSession': {
    input: AgentSessionUpdateInputSchema,
    output: AgentSessionSchema,
  },
  'agent.deleteSession': {
    input: AgentSessionIdInputSchema,
    output: z.object({ deleted: z.boolean() }),
  },
} as const;

export type IpcMap = typeof IpcMap;

export type IpcChannel = keyof IpcMap;

export type IpcInput<K extends IpcChannel> = z.infer<IpcMap[K]['input']>;

export type IpcOutput<K extends IpcChannel> = z.infer<IpcMap[K]['output']>;

/** Channels that are contractually defined but may return `NOT_IMPLEMENTED`. */
export const M1_IPC_CHANNELS = [
  'app.getInfo',
  'settings.get',
  'settings.update',
  'extension.getStatus',
  'extension.installNativeHost',
  'extension.uninstallNativeHost',
  'extension.setExtensionId',
  'database.getInfo',
  'database.backup',
  'platforms.list',
  'platforms.setEnabled',
  'dashboard.getSummary',
] as const satisfies readonly IpcChannel[];

export type M1IpcChannel = (typeof M1_IPC_CHANNELS)[number];
