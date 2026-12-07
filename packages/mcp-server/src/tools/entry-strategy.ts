import { z } from 'zod';

import type { McpServices } from '../services.ts';
import { defineTool, type McpToolDefinition } from '../tool-registry.ts';
import {
  clampLimit,
  containsText,
  notFound,
  resultSchema,
  unsupported,
  uniqueStrings,
} from './helpers.ts';

const supplierSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  platform: z.string().optional(),
  url: z.string().optional(),
  country: z.string().optional(),
  contact: z.string().optional(),
  minimumOrderQuantity: z.number().optional(),
  leadTimeDays: z.number().optional(),
  verificationStatus: z.string(),
  verifiedAt: z.string().optional(),
});

const quoteSchema = z.object({
  id: z.string().min(1),
  supplierId: z.string().min(1),
  productId: z.string().optional(),
  unitPrice: z.number(),
  currency: z.string(),
  minimumOrderQuantity: z.number(),
  leadTimeDays: z.number().optional(),
  sourceUrl: z.string().optional(),
  verifiedAt: z.string().optional(),
  evidenceId: z.string().optional(),
});

export function entryStrategyTools(services: McpServices): McpToolDefinition[] {
  return [
    defineTool({
      name: 'search_suppliers',
      description:
        'Search the persisted supplier catalogue by name, platform, country or URL. Returns verified and unverified suppliers without inventing contact data.',
      mutates: false,
      input: z.object({
        query: z.string().min(1).optional(),
        country: z.string().min(1).optional(),
        platform: z.string().min(1).optional(),
        limit: z.number().int().positive().max(200).optional(),
      }),
      output: resultSchema({
        suppliers: z.array(supplierSchema),
        total: z.number(),
      }),
      handler: (input) => {
        const limit = clampLimit(input.limit, 20, 200);
        const query = input.query?.trim();
        const country = input.country?.trim();
        const platform = input.platform?.trim();
        const matches = services.profits.listSuppliers().filter((supplier) => {
          if (country !== undefined && !containsText(supplier.country, country)) {
            return false;
          }
          if (platform !== undefined && !containsText(supplier.platform, platform)) {
            return false;
          }
          if (query === undefined) {
            return true;
          }
          return (
            containsText(supplier.name, query) ||
            containsText(supplier.platform, query) ||
            containsText(supplier.country, query) ||
            containsText(supplier.url, query)
          );
        });
        const suppliers = matches.slice(0, limit).map((supplier) => ({
          id: supplier.id,
          name: supplier.name,
          verificationStatus: supplier.verificationStatus,
          ...(supplier.platform === undefined ? {} : { platform: supplier.platform }),
          ...(supplier.url === undefined ? {} : { url: supplier.url }),
          ...(supplier.country === undefined ? {} : { country: supplier.country }),
          ...(supplier.contact === undefined ? {} : { contact: supplier.contact }),
          ...(supplier.minimumOrderQuantity === undefined
            ? {}
            : { minimumOrderQuantity: supplier.minimumOrderQuantity }),
          ...(supplier.leadTimeDays === undefined ? {} : { leadTimeDays: supplier.leadTimeDays }),
          ...(supplier.verifiedAt === undefined ? {} : { verifiedAt: supplier.verifiedAt }),
        }));
        return {
          status: suppliers.length > 0 ? ('ok' as const) : ('not_found' as const),
          warnings: suppliers.length === 0 ? ['no suppliers matched the filter'] : [],
          evidenceIds: [],
          suppliers,
          total: matches.length,
        };
      },
    }),

    defineTool({
      name: 'compare_supplier_quotes',
      description:
        'Compare persisted supplier quotes. Quotes in different currencies are listed separately rather than converted; evidence ids come from the quote rows.',
      mutates: false,
      input: z.object({
        supplierIds: z.array(z.string().min(1)).min(1).max(50),
        productId: z.string().min(1).optional(),
      }),
      output: resultSchema({
        quotes: z.array(quoteSchema),
        comparisons: z.array(
          z.object({
            supplierId: z.string().min(1),
            supplierName: z.string().optional(),
            quoteId: z.string().min(1),
            unitPrice: z.number(),
            currency: z.string(),
            minimumOrderQuantity: z.number(),
            leadTimeDays: z.number().optional(),
          }),
        ),
      }),
      handler: (input) => {
        const warnings: string[] = [];
        const quotes = input.supplierIds.flatMap((supplierId) => {
          const supplier = services.profits.findSupplier(supplierId);
          if (supplier === undefined) {
            warnings.push(`supplier not found: ${supplierId}`);
            return [];
          }
          return services.profits
            .listQuotes(supplierId)
            .filter(
              (quote) => input.productId === undefined || quote.productId === input.productId,
            );
        });
        if (quotes.length === 0) {
          return notFound('no quotes found for the requested suppliers');
        }
        const currencies = uniqueStrings(quotes.map((quote) => quote.currency));
        if (currencies.length > 1) {
          warnings.push(
            `quotes span multiple currencies (${currencies.join(', ')}); no FX conversion is applied`,
          );
        }
        const comparisons = [...quotes]
          .sort((left, right) => {
            const currencyOrder = left.currency.localeCompare(right.currency);
            return currencyOrder === 0 ? left.unitPrice - right.unitPrice : currencyOrder;
          })
          .map((quote) => {
            const supplier = services.profits.findSupplier(quote.supplierId);
            return {
              supplierId: quote.supplierId,
              ...(supplier?.name === undefined ? {} : { supplierName: supplier.name }),
              quoteId: quote.id,
              unitPrice: quote.unitPrice,
              currency: quote.currency,
              minimumOrderQuantity: quote.minimumOrderQuantity,
              ...(quote.leadTimeDays === undefined ? {} : { leadTimeDays: quote.leadTimeDays }),
            };
          });
        return {
          status: 'ok' as const,
          warnings,
          evidenceIds: uniqueStrings(quotes.map((quote) => quote.evidenceId)),
          quotes: quotes.map((quote) => ({
            id: quote.id,
            supplierId: quote.supplierId,
            unitPrice: quote.unitPrice,
            currency: quote.currency,
            minimumOrderQuantity: quote.minimumOrderQuantity,
            ...(quote.productId === undefined ? {} : { productId: quote.productId }),
            ...(quote.leadTimeDays === undefined ? {} : { leadTimeDays: quote.leadTimeDays }),
            ...(quote.sourceUrl === undefined ? {} : { sourceUrl: quote.sourceUrl }),
            ...(quote.verifiedAt === undefined ? {} : { verifiedAt: quote.verifiedAt }),
            ...(quote.evidenceId === undefined ? {} : { evidenceId: quote.evidenceId }),
          })),
          comparisons,
        };
      },
    }),

    defineTool({
      name: 'generate_product_concepts',
      description:
        'Generate product concepts from evidence. Requires a model-backed concept service; the deterministic engine only projects verified inputs.',
      mutates: false,
      input: z.object({
        opportunityId: z.string().min(1).optional(),
        query: z.string().min(1).optional(),
        count: z.number().int().positive().max(10).optional(),
      }),
      output: resultSchema({}),
      handler: () =>
        unsupported([
          'product concept generation requires a model-backed entry service',
          'no concepts were generated or invented',
        ]),
    }),

    defineTool({
      name: 'recommend_differentiation',
      description:
        'Recommend differentiation strategies. Deterministic competition gaps are available through discover_product_gaps; no generative recommendation service is wired.',
      mutates: false,
      input: z.object({
        opportunityId: z.string().min(1).optional(),
        query: z.string().min(1).optional(),
      }),
      output: resultSchema({}),
      handler: () =>
        unsupported([
          'differentiation recommendations require a model-backed entry service',
          'no recommendation was generated or invented',
        ]),
    }),

    defineTool({
      name: 'generate_market_entry_plan',
      description:
        'Assemble a market-entry plan from verified pricing, sourcing and strategy inputs. No entry application service is wired.',
      mutates: false,
      input: z.object({
        opportunityId: z.string().min(1),
        platform: z.string().min(1).optional(),
        market: z.string().min(1).optional(),
      }),
      output: resultSchema({}),
      handler: () =>
        unsupported([
          'market entry plan needs verified pricing, sourcing and strategy inputs',
          'no entry plan was generated or invented',
        ]),
    }),
  ];
}
