import { PageHeader } from '../components/page-header';
import { PageShell } from '../components/page-shell';
import { ProfitCalculator } from '../features/profit/profit-calculator';

/**
 * Profit calculator route (§15.1).
 *
 * The page is a thin shell: all pricing, cost, fee-rule, simulation and
 * scenario-save behaviour lives in `ProfitCalculator` and every figure comes
 * from the profit IPC channels.
 */
export function ProfitCalculatorPage() {
  return (
    <PageShell>
      <PageHeader
        title="Profit Calculator"
        description="Model landed cost, fees, shipping and target margin before committing to a product."
      />
      <ProfitCalculator />
    </PageShell>
  );
}
