import type { EtsyFeeRule } from '../fee-rule.ts';

/**
 * Etsy fees are published at https://www.etsy.com/legal/fees/. The rates below
 * are the example defaults from architecture §11.5 (6.5% transaction, 3% +
 * US$0.25 payment processing, US$0.20 listing), not a verified snapshot of
 * every market. Payment-processing rates differ by seller country, so each
 * rule is labelled `default-estimate` and should be replaced with a verified
 * configured rule before production use.
 */
const ETSY_FEES_URL = 'https://www.etsy.com/legal/fees/';

const ETSY_MARKETS = ['US', 'GB', 'DE', 'FR', 'CA', 'AU'] as const;

const DEFAULT_ETSY_RATES = {
  transactionFeeRate: 0.065,
  paymentFeeRate: 0.03,
  fixedPaymentFee: 0.25,
  listingFee: 0.2,
} as const;

const DEFAULT_ETSY_NOTES =
  'Default estimate from the architecture example, not an independently verified ' +
  'Etsy rate card for this market. `verifiedAt` records when the estimate was ' +
  'recorded, not independent verification. Replace with a verified rule from the ' +
  'fee_profiles table.';

interface EtsyRuleDates {
  effectiveFrom: string;
  effectiveTo?: string;
  verifiedAt: string;
}

function makeEtsyRule(market: string, dates: EtsyRuleDates): EtsyFeeRule {
  return {
    platform: 'etsy',
    market,
    effectiveFrom: dates.effectiveFrom,
    ...(dates.effectiveTo === undefined ? {} : { effectiveTo: dates.effectiveTo }),
    ...DEFAULT_ETSY_RATES,
    sourceUrl: ETSY_FEES_URL,
    verifiedAt: dates.verifiedAt,
    confidence: 'default-estimate',
    notes: DEFAULT_ETSY_NOTES,
  };
}

/**
 * Versioned Etsy defaults. The interval boundary is half-open, so the legacy
 * rule stops applying exactly when the current rule starts.
 */
export const ETSY_FEE_RULES: readonly EtsyFeeRule[] = ETSY_MARKETS.flatMap((market) => [
  makeEtsyRule(market, {
    effectiveFrom: '2024-01-01T00:00:00.000Z',
    effectiveTo: '2026-01-01T00:00:00.000Z',
    verifiedAt: '2025-01-01T00:00:00.000Z',
  }),
  makeEtsyRule(market, {
    effectiveFrom: '2026-01-01T00:00:00.000Z',
    verifiedAt: '2026-01-01T00:00:00.000Z',
  }),
]);
