import { ConnectorRegistry, type SourcingConnector } from '@product-intelligence/connector-sdk';
import { describe, expect, it } from 'vitest';

import { registerSourcingConnectors } from './register.ts';
import {
  ALI1688_SOURCING_CAPABILITIES,
  ALIBABA_SOURCING_CAPABILITIES,
} from './sourcing/capabilities.ts';

const NOW = '2026-12-07T00:00:00.000Z';

interface CapabilityConnector {
  capabilities: {
    searchSuppliers: boolean;
    getSupplierQuote: boolean;
  };
}

describe('registerSourcingConnectors', () => {
  it('registers Alibaba and 1688 by source without a marketplace side effect', () => {
    const registry = registerSourcingConnectors(new ConnectorRegistry());

    expect(registry.listSourcing()).toEqual(['alibaba', '1688']);
    expect(registry.listMarketplaces()).toEqual([]);
    expect(registry.getSourcing('alibaba')).toMatchObject({ id: 'alibaba', source: 'alibaba' });
    expect(registry.getSourcing('1688')).toMatchObject({ id: '1688', source: '1688' });
  });

  it('exposes the documented sourcing capabilities', () => {
    const registry = registerSourcingConnectors(new ConnectorRegistry());

    const alibaba = registry.getSourcing('alibaba') as SourcingConnector & CapabilityConnector;
    const ali1688 = registry.getSourcing('1688') as SourcingConnector & CapabilityConnector;

    expect(alibaba.capabilities).toEqual(ALIBABA_SOURCING_CAPABILITIES);
    expect(ali1688.capabilities).toEqual(ALI1688_SOURCING_CAPABILITIES);
  });

  it('returns unavailable instead of fabricating suppliers and quotes when unconfigured', async () => {
    const registry = registerSourcingConnectors(new ConnectorRegistry(), {
      now: () => new Date(NOW),
    });

    const alibaba = registry.getSourcing('alibaba');
    const ali1688 = registry.getSourcing('1688');

    const suppliers = await alibaba?.searchSuppliers({ query: 'ceramic mug' });
    const quotes = await alibaba?.getSupplierQuote({ supplierExternalId: 'supplier-1' });
    const cnyQuotes = await ali1688?.getSupplierQuote({
      supplierExternalId: 'supplier-1',
      currency: 'CNY',
    });

    expect(suppliers).toMatchObject({ status: 'unavailable', source: { retrievedAt: NOW } });
    expect(suppliers?.data).toBeUndefined();
    expect(quotes?.status).toBe('unavailable');
    expect(quotes?.data).toBeUndefined();
    expect(cnyQuotes?.status).toBe('unavailable');
  });

  it('rejects duplicate sourcing registration instead of replacing a connector', () => {
    const registry = registerSourcingConnectors(new ConnectorRegistry());

    expect(() => registerSourcingConnectors(registry)).toThrow(/already registered/);
    expect(registry.listSourcing()).toEqual(['alibaba', '1688']);
  });
});
