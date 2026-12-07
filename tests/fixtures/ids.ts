/**
 * Stable UUIDs for the shared marketplace fixture.
 *
 * Tests should import these instead of hard-coding ids so that fixture updates
 * stay in one place and snapshots remain readable.
 */
export const FIXTURE_IDS = {
  platformEtsy: '10000000-0000-4000-8000-000000000001',
  platformTemu: '10000000-0000-4000-8000-000000000002',

  sellerEtsyBotanical: '20000000-0000-4000-8000-000000000001',
  sellerTemuHome: '20000000-0000-4000-8000-000000000002',

  listingEtsyBotanicalPrint: '30000000-0000-4000-8000-000000000001',
  listingEtsyLineArtPoster: '30000000-0000-4000-8000-000000000002',
  listingTemuDeskOrganizer: '30000000-0000-4000-8000-000000000003',

  observationEtsyBotanicalPrintInitial: '40000000-0000-4000-8000-000000000001',
  observationEtsyBotanicalPrintLatest: '40000000-0000-4000-8000-000000000002',

  reviewEtsyBotanicalPrint: '50000000-0000-4000-8000-000000000001',
  reviewEtsyLineArtPoster: '50000000-0000-4000-8000-000000000002',

  keywordBotanicalWallArt: '60000000-0000-4000-8000-000000000001',

  evidenceListingEtsyBotanicalPrint: '70000000-0000-4000-8000-000000000001',
  evidenceReviewEtsyBotanicalPrint: '70000000-0000-4000-8000-000000000002',
  evidenceListingTemuDeskOrganizer: '70000000-0000-4000-8000-000000000003',
} as const;

export type FixtureId = (typeof FIXTURE_IDS)[keyof typeof FIXTURE_IDS];
