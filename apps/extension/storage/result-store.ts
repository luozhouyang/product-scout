import { newId } from '@product-intelligence/shared';
import type { IDBPDatabase } from 'idb';

import { DATABASE_NAME, getDatabase, type ExtensionDatabase, type ResultRecord } from './db';

export type { ResultRecord } from './db';

export interface ResultInput {
  resultId?: string;
  taskId: string;
  platform: string;
  pageUrl: string;
  records: unknown[];
  extractedAt: string;
  pageIndex?: number;
  chunkIndex?: number;
  totalChunks?: number;
  warnings?: string[];
}

/**
 * Persists extracted record batches. Results are keyed by `resultId`, so a
 * replayed native message overwrites rather than duplicates its batch.
 */
export class ResultStore {
  private constructor(private readonly db: IDBPDatabase<ExtensionDatabase>) {}

  static async open(name: string = DATABASE_NAME): Promise<ResultStore> {
    return new ResultStore(await getDatabase(name));
  }

  async append(
    input: ResultInput,
    receivedAt: string = new Date().toISOString(),
  ): Promise<ResultRecord> {
    const record: ResultRecord = {
      resultId: input.resultId ?? newId(),
      taskId: input.taskId,
      platform: input.platform,
      pageUrl: input.pageUrl,
      records: input.records,
      extractedAt: input.extractedAt,
      warnings: input.warnings ?? [],
      receivedAt,
      ...(input.pageIndex === undefined ? {} : { pageIndex: input.pageIndex }),
      ...(input.chunkIndex === undefined ? {} : { chunkIndex: input.chunkIndex }),
      ...(input.totalChunks === undefined ? {} : { totalChunks: input.totalChunks }),
    };
    await this.db.put('results', record);
    return record;
  }

  async put(record: ResultRecord): Promise<void> {
    await this.db.put('results', record);
  }

  async get(resultId: string): Promise<ResultRecord | undefined> {
    return this.db.get('results', resultId);
  }

  async listByTask(taskId: string): Promise<ResultRecord[]> {
    const results = await this.db.getAllFromIndex('results', 'by-task', taskId);
    return results.sort((left, right) => {
      const chunkOrder = (left.chunkIndex ?? 0) - (right.chunkIndex ?? 0);
      return chunkOrder === 0 ? left.resultId.localeCompare(right.resultId) : chunkOrder;
    });
  }

  async count(): Promise<number> {
    return this.db.count('results');
  }

  async countByTask(taskId: string): Promise<number> {
    return this.db.countFromIndex('results', 'by-task', taskId);
  }

  async deleteByTask(taskId: string): Promise<void> {
    const transaction = this.db.transaction('results', 'readwrite');
    const index = transaction.store.index('by-task');
    let cursor = await index.openCursor(taskId);
    while (cursor !== null) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
    await transaction.done;
  }

  async clear(): Promise<void> {
    await this.db.clear('results');
  }
}
