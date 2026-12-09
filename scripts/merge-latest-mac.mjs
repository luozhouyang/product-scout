#!/usr/bin/env node
/**
 * Merge the per-architecture macOS channel files into one latest-mac.yml.
 *
 * The release matrix builds arm64 and x64 in separate jobs, so electron-builder
 * writes one latest-mac.yml per job. A plain artifact merge would let one job
 * overwrite the other's file list, and the x64 users would be served an arm64
 * zip. This script reads every latest-mac-<arch>.yml, concatenates the `files`
 * arrays (deduplicated by url), and writes a single latest-mac.yml whose `path`
 * / top-level `sha512` point at the arm64 zip.
 *
 * electron-updater@6 selects a zip two ways:
 *   - MacUpdater.filterFilesForArch keeps arm64 entries on arm64/Rosetta hosts
 *     and drops them on x64 hosts (matching the "arm64" token in the file name).
 *   - Provider.findFile prefers a file whose url contains process.arch, then
 *     falls back to the first matching entry.
 * Because the x64 zip has no arch token issue on x64 hosts (arm64 entries are
 * filtered out first), the arm64 entry can stay first. Both machines end up
 * with a zip that matches their own architecture.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import yaml from 'js-yaml';

const [, , artifactsDir = 'artifacts', distDir = 'dist'] = process.argv;

const channelFiles = readdirSync(artifactsDir)
  .filter((name) => /^latest-mac-.+\.yml$/u.test(name))
  .sort();

if (channelFiles.length === 0) {
  throw new Error(`no latest-mac-<arch>.yml files found in ${artifactsDir}`);
}

const merged = { files: [], seen: new Set() };
let primary;

for (const name of channelFiles) {
  const raw = readFileSync(join(artifactsDir, name), 'utf8');
  const doc = yaml.load(raw);
  if (doc === null || typeof doc !== 'object') {
    throw new Error(`${name} is not a valid channel file`);
  }
  const files = Array.isArray(doc.files) ? doc.files : [];
  for (const file of files) {
    if (file === null || typeof file !== 'object' || typeof file.url !== 'string') {
      continue;
    }
    if (merged.seen.has(file.url)) {
      continue;
    }
    merged.seen.add(file.url);
    merged.files.push(file);
  }
  const arch = name.replace(/^latest-mac-/u, '').replace(/\.yml$/u, '');
  if (primary === undefined || arch === 'arm64') {
    primary = { arch, doc };
  }
}

const zip = merged.files.find((file) => file.url.toLowerCase().endsWith('.zip'));
if (zip === undefined) {
  throw new Error('merged latest-mac.yml has no zip entry; auto-update requires a zip');
}

const output = {
  version: primary.doc.version,
  files: merged.files,
  path: zip.url,
  sha512: zip.sha512,
  releaseDate: primary.doc.releaseDate,
};

writeFileSync(join(distDir, 'latest-mac.yml'), yaml.dump(output), 'utf8');
console.log(
  `wrote latest-mac.yml with ${merged.files.length} file entries from ${channelFiles.join(', ')}`,
);
