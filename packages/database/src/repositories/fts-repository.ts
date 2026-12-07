import type { DatabaseClient } from '../client.ts';
import { escapeFtsQuery, type FtsTableName, ftsTables } from '../schema/index.ts';

export interface FtsSearchResult {
  table: FtsTableName;
  id: string;
  snippet: string;
}

interface RawFtsRow {
  id: string;
  snippet: string;
}

export class FtsRepository {
  constructor(private readonly db: DatabaseClient) {}

  /** Search one FTS index with an escaped MATCH query. */
  search(table: FtsTableName, query: string, limit = 20): FtsSearchResult[] {
    const escaped = escapeFtsQuery(query);
    if (escaped.length === 0) {
      return [];
    }

    const config = ftsTables[table];
    const sql = `SELECT source.${config.idColumn} AS id,
                        snippet(${config.index}, 0, '[', ']', '…', 16) AS snippet
                   FROM ${config.index}
                   JOIN ${config.sourceTable} AS source
                     ON source.rowid = ${config.index}.rowid
                  WHERE ${config.index} MATCH ?
                  ORDER BY bm25(${config.index})
                  LIMIT ?`;

    const rows = this.db.$client.prepare(sql).all(escaped, limit) as RawFtsRow[];
    return rows.map((row) => ({ table, id: row.id, snippet: row.snippet }));
  }

  searchListings(query: string, limit = 20): FtsSearchResult[] {
    return this.search('listing', query, limit);
  }

  searchReviews(query: string, limit = 20): FtsSearchResult[] {
    return this.search('review', query, limit);
  }

  searchSellers(query: string, limit = 20): FtsSearchResult[] {
    return this.search('seller', query, limit);
  }

  searchNiches(query: string, limit = 20): FtsSearchResult[] {
    return this.search('niche', query, limit);
  }

  searchKeywords(query: string, limit = 20): FtsSearchResult[] {
    return this.search('keyword', query, limit);
  }
}
