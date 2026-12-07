import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Static fixture server for the marketplace HTML captured under
 * `tests/fixtures/marketplace`.
 *
 * The Playwright collection spec routes `www.etsy.com` / `www.temu.com`
 * requests to this local origin, so the extension never reaches the real
 * marketplaces. Every response is injected with `data-fixture-version` when the
 * captured page does not already declare it, which lets the E2E assert it read
 * the fixture rather than a live page.
 */

export const FIXTURE_ROOT = fileURLToPath(new URL('../fixtures/marketplace/', import.meta.url));

const MANIFEST_PATH = join(FIXTURE_ROOT, 'manifest.json');

export type FixturePlatform = 'etsy' | 'temu';

export interface FixtureManifest {
  version: string;
  platforms: Record<FixturePlatform, { origin: string; pages: Record<string, string> }>;
}

export interface FixturePage {
  platform: FixturePlatform;
  name: string;
  file: string;
  path: string;
  url: string;
  html: string;
}

export interface FixtureServer {
  /** Local origin, e.g. `http://127.0.0.1:54321`. */
  readonly url: string;
  /** Explicit origin alias for routing assertions. */
  readonly origin: string;
  readonly version: string;
  /** Read a fixture and inject the version marker. */
  page(platform: FixturePlatform, name: string): Promise<FixturePage>;
  /** Absolute local URL for a fixture page. */
  pageUrl(platform: FixturePlatform, name: string): string;
  close(): Promise<void>;
  stop(): Promise<void>;
}

export function loadFixtureManifest(path = MANIFEST_PATH): FixtureManifest {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof (parsed as { version?: unknown }).version !== 'string'
  ) {
    throw new Error(`Invalid marketplace fixture manifest: ${path}`);
  }

  const manifest = parsed as FixtureManifest;
  for (const platform of ['etsy', 'temu'] as const) {
    const entry = manifest.platforms?.[platform];
    if (entry === undefined || typeof entry.origin !== 'string') {
      throw new Error(`Fixture manifest is missing platform "${platform}": ${path}`);
    }
  }
  return manifest;
}

/** Adds `data-fixture-version` to the root element unless the fixture has one. */
export function injectFixtureVersion(html: string, version: string): string {
  const rootTag = /<html\b([^>]*)>/i.exec(html);
  if (rootTag === null) {
    return html;
  }
  if (/\bdata-fixture-version\s*=/i.test(rootTag[1] ?? '')) {
    return html;
  }

  const [tag, attributes = ''] = rootTag;
  return html.replace(tag, `<html${attributes} data-fixture-version="${version}">`);
}

function fixturePath(manifest: FixtureManifest, platform: FixturePlatform, name: string): string {
  const file = manifest.platforms[platform].pages[name];
  if (file === undefined) {
    throw new Error(`No fixture page "${name}" for platform "${platform}"`);
  }
  // The manifest is trusted, but keep path traversal impossible if it is
  // edited by hand later.
  if (basename(file) !== file || !/\.html$/i.test(file)) {
    throw new Error(`Invalid fixture file name: ${file}`);
  }
  return join(FIXTURE_ROOT, platform, file);
}

function contentType(file: string): string {
  return file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream';
}

function writeHtmlResponse(
  response: import('node:http').ServerResponse,
  status: number,
  body: string,
  headers: Record<string, string> = {},
): void {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  response.end(body);
}

async function handleRequest(
  request: import('node:http').IncomingMessage,
  response: import('node:http').ServerResponse,
  manifest: FixtureManifest,
): Promise<void> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    writeHtmlResponse(response, 405, 'Method Not Allowed');
    return;
  }

  const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (requestUrl.pathname === '/manifest.json') {
    response.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    });
    response.end(JSON.stringify(manifest));
    return;
  }

  const match = /^\/fixtures\/(etsy|temu)\/([a-z0-9-]+\.html)$/i.exec(requestUrl.pathname);
  if (match === null) {
    writeHtmlResponse(response, 404, 'Not Found');
    return;
  }

  const [, platformValue, file] = match;
  if (platformValue === undefined || file === undefined) {
    writeHtmlResponse(response, 404, 'Not Found');
    return;
  }
  const platform = platformValue.toLowerCase() as FixturePlatform;

  // Only manifest-declared pages are exposed. This keeps the server static and
  // prevents an arbitrary file read even if the fixture directory gains files.
  const files = Object.values(manifest.platforms[platform].pages);
  if (!files.includes(file)) {
    writeHtmlResponse(response, 404, 'Not Found');
    return;
  }

  const html = injectFixtureVersion(
    await readFile(join(FIXTURE_ROOT, platform, file), 'utf8'),
    manifest.version,
  );

  if (request.method === 'HEAD') {
    response.writeHead(200, {
      'content-type': contentType(file),
      'cache-control': 'no-store',
      'x-fixture-version': manifest.version,
    });
    response.end();
    return;
  }

  writeHtmlResponse(response, 200, html, { 'x-fixture-version': manifest.version });
}

/** Start the fixture server on an ephemeral loopback port. */
export async function startFixtureServer(
  manifest: FixtureManifest = loadFixtureManifest(),
): Promise<FixtureServer> {
  const server: Server = createServer((request, response) => {
    void handleRequest(request, response, manifest).catch(() => {
      if (!response.headersSent) {
        writeHtmlResponse(response, 500, 'Fixture server error');
      } else {
        response.destroy();
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const address = server.address();
  if (address === null || typeof address === 'string') {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    throw new Error('Fixture server did not bind a TCP port');
  }

  const origin = `http://127.0.0.1:${(address as AddressInfo).port}`;
  const close = async (): Promise<void> => {
    if (!server.listening) {
      return;
    }
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error === undefined ? resolve() : reject(error)));
    });
  };

  return {
    url: origin,
    origin,
    version: manifest.version,
    async page(platform, name) {
      const path = fixturePath(manifest, platform, name);
      const html = injectFixtureVersion(await readFile(path, 'utf8'), manifest.version);
      return {
        platform,
        name,
        file: basename(path),
        path,
        url: `${origin}/fixtures/${platform}/${basename(path)}`,
        html,
      };
    },
    pageUrl(platform, name) {
      return `${origin}/fixtures/${platform}/${basename(fixturePath(manifest, platform, name))}`;
    },
    close,
    stop: close,
  };
}
