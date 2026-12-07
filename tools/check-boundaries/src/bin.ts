#!/usr/bin/env vpx
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkBoundaries, type WorkspacePackage } from './index.ts';

const WORKSPACE_PREFIX = '@product-intelligence/';

/** Directories that never contain workspace packages worth checking. */
const IGNORED_DIRECTORIES = new Set([
  '.git',
  '.superpowers',
  '.vite',
  '.worktrees',
  'coverage',
  'dist',
  'dist-ssr',
  'docs',
  'node_modules',
  'out',
  'release',
]);

async function findPackageJsonFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRECTORIES.has(entry.name)) {
        continue;
      }
      files.push(...(await findPackageJsonFiles(join(directory, entry.name))));
    } else if (entry.isFile() && entry.name === 'package.json') {
      files.push(join(directory, entry.name));
    }
  }

  return files;
}

function toWorkspacePackage(manifest: unknown): WorkspacePackage | null {
  if (typeof manifest !== 'object' || manifest === null) {
    return null;
  }

  const record = manifest as Record<string, unknown>;
  const name = record['name'];
  if (typeof name !== 'string' || !name.startsWith(WORKSPACE_PREFIX)) {
    return null;
  }

  const dependencies: Record<string, string> = {};
  const rawDependencies = record['dependencies'];
  if (typeof rawDependencies === 'object' && rawDependencies !== null) {
    for (const [dependency, specifier] of Object.entries(rawDependencies)) {
      if (typeof specifier === 'string') {
        dependencies[dependency] = specifier;
      }
    }
  }

  return { name, dependencies };
}

async function readWorkspacePackages(root: string): Promise<WorkspacePackage[]> {
  const files = await findPackageJsonFiles(root);
  const packages: WorkspacePackage[] = [];

  for (const file of files) {
    const parsed = toWorkspacePackage(JSON.parse(await readFile(file, 'utf8')));
    if (parsed) {
      packages.push(parsed);
    }
  }

  return packages.sort((a, b) => a.name.localeCompare(b.name));
}

const root = fileURLToPath(new URL('../../..', import.meta.url));
const packages = await readWorkspacePackages(root);
const result = checkBoundaries(packages);

if (result.ok) {
  console.log(`check-boundaries: ${packages.length} workspace packages OK`);
} else {
  for (const error of result.errors) {
    console.error(`check-boundaries: ${error}`);
  }
  process.exitCode = 1;
}
