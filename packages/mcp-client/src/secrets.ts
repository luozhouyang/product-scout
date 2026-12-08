/**
 * Secret-store key convention.
 *
 * Values live in the existing `SecretStore` (safeStorage ciphertext). The key
 * is stable per (server, header) so renaming a display name never orphans a
 * credential, while changing the server id does (the caller migrates).
 *
 * Sanitizing a header is lossy ('X.Foo' and 'X_Foo' both become 'x_foo'), so
 * headers that change during sanitization get a short hash of the lowercased
 * original appended. Keys stay distinct without touching the plain headers.
 */

const HEADER_HASH_LENGTH = 4;

/** djb2: tiny, dependency-free, stable across runs and platforms. */
function stableHash(value: string): string {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36).padStart(HEADER_HASH_LENGTH, '0').slice(-HEADER_HASH_LENGTH);
}

export function secretKeyFor(serverId: string, header: string): string {
  const id = serverId.trim();
  if (id.length === 0) {
    throw new Error('server id must not be empty');
  }
  const lowered = header.trim().toLowerCase();
  const sanitized = lowered.replace(/[^a-z0-9_-]/g, '_');
  if (sanitized.length === 0) {
    throw new Error('secret header name must not be empty');
  }
  const normalizedHeader =
    sanitized === lowered ? sanitized : `${sanitized}_${stableHash(lowered)}`;
  return `mcp.${id}.${normalizedHeader}`;
}

export function secretKeysFor(server: { id: string; secretHeaders: readonly string[] }): string[] {
  return server.secretHeaders.map((header) => secretKeyFor(server.id, header));
}
