import type { DashboardSummary } from '@product-intelligence/contracts';

/**
 * Dashboard aggregation. Until the analysis pipeline exists the IPC contract
 * must still answer: the honest response is `available: false` with empty
 * collections and a warning, never invented counts.
 */
export interface DashboardService {
  getSummary(): DashboardSummary | Promise<DashboardSummary>;
}

export const EMPTY_DASHBOARD_SUMMARY: DashboardSummary = {
  available: false,
  counts: {
    platforms: 0,
    listings: 0,
    sellers: 0,
    reviews: 0,
    opportunities: 0,
    researchTasks: 0,
  },
  recentTasks: [],
  topOpportunities: [],
  warnings: ['Dashboard aggregation is not available yet.'],
};

export async function getDashboardSummary(
  service: DashboardService | undefined,
): Promise<DashboardSummary> {
  if (service === undefined) {
    return EMPTY_DASHBOARD_SUMMARY;
  }
  return service.getSummary();
}
