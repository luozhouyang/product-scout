import type {
  Evidence,
  ListingObservation,
  Opportunity,
  ResearchReport,
  ResearchTask,
  ResearchTaskStep,
  SellerObservation,
} from '@product-intelligence/contracts';
import type {
  ListingRecord,
  OpportunityScoreRecord,
  SellerRecord,
} from '@product-intelligence/core';
import {
  analyzeCompetition,
  analyzeCustomerSegments,
  calculateBreakEvenPrice,
  calculateProfit,
  discoverProductOpportunities,
  generateCsvReport,
  generateHtmlReport,
  generateMarkdownReport,
  resolveFeeRule,
  simulateProfit,
  validateMarket,
} from '@product-intelligence/core';

import type { McpServices } from './services.ts';

export const NOW = '2026-12-08T00:00:00.000Z';

export const testListing: ListingRecord = {
  id: 'l1',
  platformId: 'etsy',
  externalId: 'e1',
  url: 'https://example.com/l1',
  title: 'Botanical Wall Art Print',
  description: 'A framed botanical print',
  price: 24,
  currency: 'USD',
  sellerId: 's1',
  category: 'wall art',
  imageUrls: [],
  attributes: { material: 'paper' },
  firstSeenAt: '2026-11-01T00:00:00.000Z',
  lastSeenAt: '2026-12-01T00:00:00.000Z',
};

export const testObservation: ListingObservation = {
  id: 'o1',
  listingId: 'l1',
  observedAt: '2026-12-01T00:00:00.000Z',
  price: 24,
  currency: 'USD',
  reviewCount: 120,
  rating: 4.7,
  sourceId: 'etsy',
  evidenceId: 'ev-1',
};

export const testSeller: SellerRecord = {
  id: 's1',
  platform: 'etsy',
  externalId: 'seller-1',
  name: 'Botanical Studio',
  country: 'US',
  shopUrl: 'https://example.com/shop',
  metadata: {},
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

export const testSellerObservation: SellerObservation = {
  id: 'so1',
  sellerId: 's1',
  observedAt: '2026-12-01T00:00:00.000Z',
  listingCount: 1,
  totalReviewCount: 120,
  averageRating: 4.7,
  sourceId: 'etsy',
  evidenceId: 'ev-2',
};

export const testOpportunity: Opportunity = {
  id: 'op-1',
  name: 'Botanical wall art',
  description: 'Evidence-backed wall art niche',
  targetMarkets: ['US'],
  platforms: ['etsy'],
  status: 'candidate',
  score: 87,
  confidence: 0.8,
  createdAt: '2026-12-01T00:00:00.000Z',
};

export const testScore: OpportunityScoreRecord = {
  id: 'sc-1',
  opportunityId: 'op-1',
  dimension: 'demand',
  score: 90,
  weight: 1,
  evidenceIds: ['ev-score'],
  createdAt: '2026-12-01T00:00:00.000Z',
};

export const testTask: ResearchTask = {
  id: 'rt-1',
  name: 'Wall art research',
  status: 'completed',
  input: { goal: 'find wall art opportunities', platforms: ['etsy'] },
  platforms: ['etsy'],
  progress: 1,
  startedAt: '2026-12-01T00:00:00.000Z',
  completedAt: '2026-12-02T00:00:00.000Z',
  createdAt: '2026-12-01T00:00:00.000Z',
};

export const testStep: ResearchTaskStep = {
  id: 'st-1',
  taskId: 'rt-1',
  name: 'collect listings',
  status: 'completed',
  retryCount: 0,
};

export const testReport: ResearchReport = {
  id: 'rp-1',
  taskId: 'rt-1',
  opportunityIds: ['op-1'],
  format: 'markdown',
  filePath: '/tmp/rp-1.md',
  generatedAt: '2026-12-02T00:00:00.000Z',
  evidenceIds: ['ev-1'],
};

export const testEvidence: Evidence = {
  id: 'ev-1',
  sourceType: 'marketplace',
  sourceId: 'l1',
  sourceUrl: 'https://example.com/l1',
  observedAt: '2026-12-01T00:00:00.000Z',
  collectedAt: '2026-12-01T00:00:00.000Z',
  fieldPath: 'price',
  rawValue: '24',
  normalizedValue: '24',
  methodology: 'observed listing price',
  confidence: 0.9,
  metadata: {},
};

/**
 * Network- and database-free services for tests.
 *
 * Repositories return one deterministic listing/seller/task; the intelligence
 * and profit engines are the real deterministic implementations.
 */
export function createFakeServices(overrides: Partial<McpServices> = {}): McpServices {
  const base: McpServices = {
    listings: {
      findById: (id) => (id === testListing.id ? testListing : undefined),
      search: (_query, limit = 20) => [testListing].slice(0, limit),
    },
    observations: {
      listByListing: (listingId) =>
        listingId === testObservation.listingId ? [testObservation] : [],
      latestForListing: (listingId) =>
        listingId === testObservation.listingId ? testObservation : undefined,
    },
    opportunities: {
      findById: (id) => (id === testOpportunity.id ? testOpportunity : undefined),
      listByStatus: () => [testOpportunity],
      listByNiche: () => [testOpportunity],
      listScores: () => [testScore],
      listEvidence: () => [
        { opportunityId: 'op-1', evidenceId: 'ev-score', dimension: 'demand', weight: 1 },
      ],
    },
    profits: {
      findSupplier: () => undefined,
      listSuppliers: () => [],
      listQuotes: () => [],
    },
    evidence: {
      findById: (id) => (id === testEvidence.id ? testEvidence : undefined),
      findByIds: (ids) => (ids.includes(testEvidence.id) ? [testEvidence] : []),
      listBySource: () => [],
    },
    research: {
      create: async () => testTask,
      get: (id) => (id === testTask.id ? testTask : undefined),
      steps: () => [testStep],
      list: () => [testTask],
    },
    reports: {
      findReport: (id) => (id === testReport.id ? testReport : undefined),
      listReports: () => [testReport],
    },
    sellers: {
      findById: (id) => (id === testSeller.id ? testSeller : undefined),
      findByPlatformExternalId: (platform, externalId) =>
        platform === testSeller.platform && externalId === testSeller.externalId
          ? testSeller
          : undefined,
      statsForSeller: () => ({
        listingCount: 1,
        totalReviewCount: 120,
        averageRating: 4.7,
      }),
      listObservations: () => [testSellerObservation],
    },
    intelligence: {
      validateMarket,
      analyzeCompetition,
      analyzeCustomerSegments,
      discoverProductOpportunities,
    },
    profitEngine: {
      calculateProfit,
      calculateBreakEvenPrice,
      resolveFeeRule,
      simulateProfit,
    },
    reportEngine: {
      generateMarkdownReport,
      generateHtmlReport,
      generateCsvReport,
    },
    now: () => new Date(NOW),
    createId: () => 'generated-id',
  };

  return { ...base, ...overrides };
}

export const EXPECTED_TOOL_NAMES = [
  'search_marketplace_products',
  'get_listing_detail',
  'get_seller_detail',
  'get_listing_reviews',
  'get_listing_observations',
  'search_trend_keywords',
  'get_keyword_trends',
  'analyze_seasonality',
  'discover_emerging_niches',
  'estimate_market_demand',
  'analyze_market_growth',
  'analyze_competition',
  'analyze_seller_concentration',
  'discover_product_gaps',
  'calculate_unit_economics',
  'calculate_platform_fees',
  'simulate_pricing',
  'compare_market_profitability',
  'search_suppliers',
  'compare_supplier_quotes',
  'generate_product_concepts',
  'recommend_differentiation',
  'generate_market_entry_plan',
  'create_research_task',
  'get_research_task',
  'get_research_results',
  'generate_research_report',
] as const;
