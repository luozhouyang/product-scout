import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { app } from 'electron';

export interface AppPaths {
  userData: string;
  database: string;
  files: string;
  images: string;
  exports: string;
  reports: string;
  attachments: string;
  logs: string;
  cache: string;
  skills: string;
  nativeHostConfig: string;
}

/**
 * Creates the local data layout described by the architecture spec (§16.1).
 * Every directory is created recursively so callers can rely on its existence.
 */
export function createAppPaths(userData: string = app.getPath('userData')): AppPaths {
  const database = join(userData, 'database');
  const files = join(userData, 'files');
  const paths: AppPaths = {
    userData,
    database,
    files,
    images: join(files, 'product-images'),
    exports: join(files, 'exports'),
    reports: join(files, 'reports'),
    attachments: join(files, 'attachments'),
    logs: join(userData, 'logs'),
    cache: join(userData, 'cache'),
    skills: join(userData, 'skills'),
    nativeHostConfig: join(userData, 'native-host', 'config.json'),
  };

  for (const directory of [
    paths.database,
    join(paths.database, 'backups'),
    paths.files,
    paths.images,
    paths.exports,
    paths.reports,
    paths.attachments,
    paths.logs,
    paths.cache,
    paths.skills,
  ]) {
    mkdirSync(directory, { recursive: true });
  }
  mkdirSync(dirname(paths.nativeHostConfig), { recursive: true });

  return paths;
}
