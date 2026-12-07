import type { CheckpointRecord } from '../storage/db';
import type { CheckpointStore } from '../storage/checkpoint-store';

/** Prefix used by the built-in page cursor: `page:3`. */
export const PAGE_CHECKPOINT_PREFIX = 'page:';

/** Structured view of a task's resume point. */
export interface TaskCheckpoint {
  taskId: string;
  /** Index of the next page to collect. Committed pages are strictly below it. */
  pageIndex: number;
  /** Opaque cursor handed back to the adapter on the next page. */
  cursor?: string | undefined;
  url?: string | undefined;
  updatedAt: string;
}

export interface CommitPageOptions {
  /** Cursor for the committed page. Defaults to `page:<pageIndex>`. */
  cursor?: string | undefined;
  url?: string | undefined;
  data?: unknown;
  updatedAt?: string | undefined;
}

/** Builds the canonical cursor for a page index. */
export function encodePageCheckpoint(pageIndex: number): string {
  const normalized = Number.isFinite(pageIndex) ? Math.max(0, Math.trunc(pageIndex)) : 0;
  return `${PAGE_CHECKPOINT_PREFIX}${normalized}`;
}

/**
 * Reads a page index from a checkpoint cursor.
 *
 * Adapters may return an opaque cursor (for example an API token); those keep
 * their `pageIndex` field from the checkpoint record. Only the canonical
 * `page:<n>` / `page-<n>` forms are parsed here.
 */
export function parsePageCheckpoint(cursor: string | undefined): number | undefined {
  if (cursor === undefined) {
    return undefined;
  }

  const match = /^(?:page[:/-])?(\d+)$/i.exec(cursor.trim());
  if (match === null) {
    return undefined;
  }
  const value = Number.parseInt(match[1] ?? '', 10);
  return Number.isFinite(value) ? value : undefined;
}

function pageIndexOf(record: CheckpointRecord | undefined): number | undefined {
  if (record === undefined) {
    return undefined;
  }
  return record.pageIndex ?? parsePageCheckpoint(record.cursor);
}

/**
 * Monotonic checkpoint writer.
 *
 * A checkpoint points at the next page to collect. Commits only move forward,
 * so replays, retries and out-of-order page completions can never make the
 * task collect a page twice. Concurrent writers are unnecessary: one scheduler
 * task owns a checkpoint at a time.
 */
export class CheckpointManager {
  constructor(
    private readonly store: CheckpointStore,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  /** Resolves the furthest known resume point between the DB and the task row. */
  async read(taskId: string, fallbackCursor?: string): Promise<TaskCheckpoint> {
    const record = await this.store.get(taskId);
    const recordPage = pageIndexOf(record);
    const fallbackPage = parsePageCheckpoint(fallbackCursor);

    let pageIndex = 0;
    let cursor = fallbackCursor;
    if (recordPage !== undefined && (fallbackPage === undefined || recordPage >= fallbackPage)) {
      pageIndex = recordPage;
      cursor = record?.cursor ?? fallbackCursor;
    } else if (fallbackPage !== undefined) {
      pageIndex = fallbackPage;
      cursor = fallbackCursor;
    }

    return {
      taskId,
      pageIndex,
      updatedAt: record?.updatedAt ?? this.now(),
      ...(cursor === undefined ? {} : { cursor }),
      ...(record?.url === undefined ? {} : { url: record.url }),
    };
  }

  /** Records that a page is about to be collected without moving backwards. */
  async beginPage(
    taskId: string,
    pageIndex: number,
    options: CommitPageOptions = {},
  ): Promise<TaskCheckpoint> {
    return this.commitPage(taskId, pageIndex, options);
  }

  /**
   * Commits a completed page and advances the resume cursor.
   *
   * `pageIndex` is the next page to collect. A stale or equal commit is
   * ignored, which is what makes checkpoint replay idempotent.
   */
  async commitPage(
    taskId: string,
    pageIndex: number,
    options: CommitPageOptions = {},
  ): Promise<TaskCheckpoint> {
    const current = await this.read(taskId);
    if (current.pageIndex > pageIndex) {
      return current;
    }

    const updatedAt = options.updatedAt ?? this.now();
    const cursor = options.cursor ?? encodePageCheckpoint(pageIndex);
    const record: CheckpointRecord = {
      taskId,
      updatedAt,
      pageIndex,
      cursor,
      ...(options.url === undefined ? {} : { url: options.url }),
      ...(options.data === undefined ? {} : { data: options.data }),
    };
    await this.store.save(record);

    return {
      taskId,
      pageIndex,
      cursor,
      updatedAt,
      ...(options.url === undefined ? {} : { url: options.url }),
    };
  }

  async latestPage(taskId: string): Promise<number> {
    return (await this.read(taskId)).pageIndex;
  }
}
