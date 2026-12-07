import type { DatabaseHandle } from './client.ts';

/**
 * Create a consistent SQLite backup using better-sqlite3's online backup API.
 * Unlike copying the database file, this is safe while WAL writes are in flight.
 */
export async function backupDatabase(handle: DatabaseHandle, destination: string): Promise<void> {
  await handle.sqlite.backup(destination);
}
