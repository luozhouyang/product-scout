import { fileURLToPath } from 'node:url';

import Database from 'better-sqlite3';
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import * as schema from './schema/index.ts';

export type DatabaseSchema = typeof schema;

export type DatabaseClient = BetterSQLite3Database<DatabaseSchema> & {
  $client: Database.Database;
};

export interface DatabaseOptions {
  /** SQLite file path or `:memory:`. */
  path: string;
  runMigrations?: boolean;
  /**
   * Defaults to the `migrations` folder beside the executing module (copied to
   * `dist/migrations` by the build). Electron may override this with
   * `process.resourcesPath/drizzle` once packaged.
   */
  migrationsFolder?: string;
}

export interface DatabaseHandle {
  db: DatabaseClient;
  sqlite: Database.Database;
  close(): void;
}

// Resolves to `src/migrations` in development and `dist/migrations` when bundled.
const DEFAULT_MIGRATIONS_FOLDER = fileURLToPath(new URL('./migrations', import.meta.url));

export function createDatabase(options: DatabaseOptions): DatabaseHandle {
  const sqlite = new Database(options.path);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');

  const db = drizzle(sqlite, { schema });

  if (options.runMigrations) {
    migrate(db, {
      migrationsFolder: options.migrationsFolder ?? DEFAULT_MIGRATIONS_FOLDER,
    });
  }

  return {
    db,
    sqlite,
    close: () => {
      sqlite.close();
    },
  };
}
