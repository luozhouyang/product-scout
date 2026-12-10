import type { McpServices } from '../services.ts';
import { ToolRegistry } from '../tool-registry.ts';
import { entryStrategyTools } from './entry-strategy.ts';
import { marketIntelligenceTools } from './market-intelligence.ts';
import { marketplaceTools } from './marketplace.ts';
import { profitTools } from './profit.ts';
import { researchManagementTools } from './research-management.ts';
import { researchRunTools } from './research-run.ts';
import { trendTools } from './trends.ts';

/** The 33 §13.3 tools, in their canonical group order. */
export function registerResearchTools(registry: ToolRegistry, services: McpServices): ToolRegistry {
  for (const definition of [
    ...marketplaceTools(services),
    ...trendTools(services),
    ...marketIntelligenceTools(services),
    ...profitTools(services),
    ...entryStrategyTools(services),
    ...researchManagementTools(services),
    ...researchRunTools(services),
  ]) {
    registry.register(definition);
  }
  return registry;
}

export function createToolRegistry(services: McpServices): ToolRegistry {
  return registerResearchTools(new ToolRegistry(), services);
}

export {
  entryStrategyTools,
  marketIntelligenceTools,
  marketplaceTools,
  profitTools,
  researchManagementTools,
  researchRunTools,
  trendTools,
};
export { ToolRegistry } from '../tool-registry.ts';
