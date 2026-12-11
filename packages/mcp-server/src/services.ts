import type {
  Evidence,
  ListingObservation,
  Opportunity,
  ResearchListInput,
  ResearchReport,
  ResearchTask,
  ResearchTaskInput,
  ResearchTaskStep,
  SellerObservation,
  Supplier,
  SupplierQuote,
} from '@product-scout/contracts';
import type {
  AddOpportunityEvidenceInput,
  AppendOpportunityScoreInput,
  CoreContainer,
  ListingRecord,
  OpportunityScoreRecord,
  ResearchRunServicePort,
  SellerRecord,
  SellerStats,
  UpsertOpportunityInput,
} from '@product-scout/core';

/**
 * Narrow application-service ports used by the research tools.
 *
 * Tools never hold a database handle. The desktop composition root builds this
 * object from `CoreContainer`, while tests inject deterministic fakes. Every
 * interface declares only the methods the tools actually call.
 */

export interface ListingRepositoryPort {
  findById(id: string): ListingRecord | undefined;
  search(query: string, limit?: number): ListingRecord[];
}

export interface SellerRepositoryPort {
  findById(id: string): SellerRecord | undefined;
  findByPlatformExternalId(platform: string, externalId: string): SellerRecord | undefined;
  statsForSeller(sellerId: string): SellerStats;
  listObservations(sellerId: string): SellerObservation[];
}

export interface ObservationRepositoryPort {
  listByListing(
    listingId: string,
    range?: { from?: string | undefined; to?: string | undefined },
  ): ListingObservation[];
  latestForListing(listingId: string): ListingObservation | undefined;
}

export interface OpportunityRepositoryPort {
  findById(id: string): Opportunity | undefined;
  listByStatus(status: string, limit?: number): Opportunity[];
  listByNiche(nicheId: string): Opportunity[];
  listScores(opportunityId: string): OpportunityScoreRecord[];
  listEvidence(
    opportunityId: string,
  ): Array<{ opportunityId: string; evidenceId: string; dimension: string; weight: number }>;
  upsert(input: UpsertOpportunityInput): Opportunity;
  saveScore(input: AppendOpportunityScoreInput): OpportunityScoreRecord;
  addEvidence(input: AddOpportunityEvidenceInput): void;
}

export interface ProfitRepositoryPort {
  findSupplier(id: string): Supplier | undefined;
  listSuppliers(): Supplier[];
  listQuotes(supplierId: string): SupplierQuote[];
}

export interface EvidenceRepositoryPort {
  findById(id: string): Evidence | undefined;
  findByIds(ids: string[]): Evidence[];
  listBySource(sourceType: string, sourceId: string): Evidence[];
}

export interface ResearchServicePort {
  create(input: ResearchTaskInput): Promise<ResearchTask>;
  start(taskId: string): Promise<ResearchTask>;
  cancel(taskId: string): Promise<ResearchTask>;
  get(taskId: string): ResearchTask | undefined;
  steps(taskId: string): ResearchTaskStep[];
  list(input?: ResearchListInput): ResearchTask[];
}

export interface ReportRepositoryPort {
  findReport(id: string): ResearchReport | undefined;
  listReports(taskId: string): ResearchReport[];
}

export type IntelligencePort = CoreContainer['intelligence'];

export type ProfitEnginePort = CoreContainer['profitEngine'];

export type ReportEnginePort = CoreContainer['reportEngine'];

export interface McpServices {
  listings: ListingRepositoryPort;
  observations: ObservationRepositoryPort;
  opportunities: OpportunityRepositoryPort;
  profits: ProfitRepositoryPort;
  evidence: EvidenceRepositoryPort;
  research: ResearchServicePort;
  /** Research-run blackboard used by the six research-run tools. */
  runs: ResearchRunServicePort;
  reports: ReportRepositoryPort;
  /** Seller repository is optional so a trimmed deployment can still expose all other tools. */
  sellers?: SellerRepositoryPort;
  intelligence: IntelligencePort;
  profitEngine: ProfitEnginePort;
  reportEngine: ReportEnginePort;
  now?: () => Date;
  createId?: () => string;
}
