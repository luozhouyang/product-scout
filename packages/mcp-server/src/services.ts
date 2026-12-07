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
} from '@product-intelligence/contracts';
import type {
  ListingRecord,
  OpportunityScoreRecord,
  SellerRecord,
  SellerStats,
} from '@product-intelligence/database';
import type * as intelligence from '@product-intelligence/intelligence';
import type * as profitEngine from '@product-intelligence/profit-engine';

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
  get(taskId: string): ResearchTask | undefined;
  steps(taskId: string): ResearchTaskStep[];
  list(input?: ResearchListInput): ResearchTask[];
}

export interface ReportRepositoryPort {
  findReport(id: string): ResearchReport | undefined;
  listReports(taskId: string): ResearchReport[];
}

export interface IntelligencePort {
  validateMarket: typeof intelligence.validateMarket;
  analyzeCompetition: typeof intelligence.analyzeCompetition;
  analyzeCustomerSegments: typeof intelligence.analyzeCustomerSegments;
  discoverProductOpportunities: typeof intelligence.discoverProductOpportunities;
}

export interface ProfitEnginePort {
  calculateProfit: typeof profitEngine.calculateProfit;
  calculateBreakEvenPrice: typeof profitEngine.calculateBreakEvenPrice;
  resolveFeeRule: typeof profitEngine.resolveFeeRule;
  simulateProfit: typeof profitEngine.simulateProfit;
}

export interface McpServices {
  listings: ListingRepositoryPort;
  observations: ObservationRepositoryPort;
  opportunities: OpportunityRepositoryPort;
  profits: ProfitRepositoryPort;
  evidence: EvidenceRepositoryPort;
  research: ResearchServicePort;
  reports: ReportRepositoryPort;
  /** Seller repository is optional so a trimmed deployment can still expose all other tools. */
  sellers?: SellerRepositoryPort;
  intelligence: IntelligencePort;
  profitEngine: ProfitEnginePort;
  now?: () => Date;
  createId?: () => string;
}
