/**
 * Capabilities declared by the sourcing connectors. Both Alibaba and 1688
 * support supplier search and quote retrieval only; ordering, negotiation and
 * platform-limit bypasses are deliberately not represented.
 */
export interface SourcingConnectorCapabilities {
  searchSuppliers: boolean;
  getSupplierQuote: boolean;
}

export const ALIBABA_SOURCING_CAPABILITIES: SourcingConnectorCapabilities = {
  searchSuppliers: true,
  getSupplierQuote: true,
};

export const ALI1688_SOURCING_CAPABILITIES: SourcingConnectorCapabilities = {
  searchSuppliers: true,
  getSupplierQuote: true,
};
