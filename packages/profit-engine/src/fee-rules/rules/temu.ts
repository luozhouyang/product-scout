import type { TemuFeeProfile, TemuFeeRule } from '../fee-rule.ts';

/**
 * Temu does not publish a single percentage-of-listing-price fee card like
 * Etsy. Settlement, fulfilment and commission depend on the seller cooperation
 * model, so each profile is represented explicitly and deliberately starts at
 * zero instead of inventing an official rate. Supply verified values through
 * the fee_profiles table, or set per-unit `platformFees` / `paymentFees` on the
 * cost profile.
 */
const TEMU_SELLER_URL = 'https://seller.temu.com/';

const TEMU_MARKETS = ['US', 'GB', 'DE', 'FR', 'CA', 'AU'] as const;

const TEMU_PROFILES: readonly {
  profile: TemuFeeProfile;
  settlementModel: TemuFeeRule['settlementModel'];
  fulfillmentModel: TemuFeeRule['fulfillmentModel'];
}[] = [
  {
    profile: 'fully-managed',
    settlementModel: 'platform-settled',
    fulfillmentModel: 'platform-fulfilled',
  },
  {
    profile: 'semi-managed',
    settlementModel: 'seller-settled',
    fulfillmentModel: 'seller-fulfilled',
  },
  {
    profile: 'local-seller',
    settlementModel: 'seller-settled',
    fulfillmentModel: 'seller-fulfilled',
  },
];

const DEFAULT_TEMU_NOTES =
  'Temu economics are settlement-based rather than a simple percentage of the listing ' +
  'price. Defaults are intentionally zero to avoid fabricating official rates; replace ' +
  'this rule or use explicit per-unit platformFees/paymentFees before relying on results.';

interface TemuRuleDates {
  effectiveFrom: string;
  effectiveTo?: string;
  verifiedAt: string;
}

function makeTemuRule(
  market: string,
  profileConfig: (typeof TEMU_PROFILES)[number],
  dates: TemuRuleDates,
): TemuFeeRule {
  return {
    platform: 'temu',
    market,
    profile: profileConfig.profile,
    settlementModel: profileConfig.settlementModel,
    fulfillmentModel: profileConfig.fulfillmentModel,
    requiresConfiguration: true,
    effectiveFrom: dates.effectiveFrom,
    ...(dates.effectiveTo === undefined ? {} : { effectiveTo: dates.effectiveTo }),
    transactionFeeRate: 0,
    paymentFeeRate: 0,
    fixedPaymentFee: 0,
    listingFee: 0,
    referralFeeRate: 0,
    sourceUrl: TEMU_SELLER_URL,
    verifiedAt: dates.verifiedAt,
    confidence: 'default-estimate',
    notes: DEFAULT_TEMU_NOTES,
  };
}

export const TEMU_FEE_PROFILES: readonly TemuFeeProfile[] = TEMU_PROFILES.map(
  (profile) => profile.profile,
);

/** Versioned, per-profile Temu defaults. Resolve one profile at a time. */
export const TEMU_FEE_RULES: readonly TemuFeeRule[] = TEMU_MARKETS.flatMap((market) =>
  TEMU_PROFILES.flatMap((profileConfig) => [
    makeTemuRule(market, profileConfig, {
      effectiveFrom: '2024-01-01T00:00:00.000Z',
      effectiveTo: '2026-01-01T00:00:00.000Z',
      verifiedAt: '2025-01-01T00:00:00.000Z',
    }),
    makeTemuRule(market, profileConfig, {
      effectiveFrom: '2026-01-01T00:00:00.000Z',
      verifiedAt: '2026-01-01T00:00:00.000Z',
    }),
  ]),
);
