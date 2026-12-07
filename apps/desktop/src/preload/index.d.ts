import type { ProductIntelligenceApi } from './api';

declare global {
  interface Window {
    productIntelligence: ProductIntelligenceApi;
  }
}

export {};
