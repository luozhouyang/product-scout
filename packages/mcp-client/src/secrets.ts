/**
 * Secret-store key convention.
 *
 * Values live in the existing `SecretStore` (safeStorage ciphertext). The key
 * is stable per (server, header) so renaming a display name never orphans a
 * credential, while changing the server id does (the caller migrates).
 */
export function secretKeyFor(serverId: string, header: string): string {
  const id = serverId.trim();
  if (id.length === 0) {
    throw new Error('server id must not be empty');
  }
  const normalizedHeader = header
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
  if (normalizedHeader.length === 0) {
    throw new Error('secret header name must not be empty');
  }
  return `mcp.${id}.${normalizedHeader}`;
}

export function secretKeysFor(server: { id: string; secretHeaders: readonly string[] }): string[] {
  return server.secretHeaders.map((header) => secretKeyFor(server.id, header));
}
