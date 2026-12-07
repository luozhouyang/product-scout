/**
 * A packaged build must never be redirected to a remote renderer through the
 * environment. Only an unpackaged process (dev or the Playwright build) may
 * opt into the Vite dev server.
 */
export function resolveDevServerUrl(
  isPackaged: boolean,
  rendererUrl: string | undefined,
): string | undefined {
  if (isPackaged) {
    return undefined;
  }

  const trimmed = rendererUrl?.trim();
  return trimmed ? trimmed : undefined;
}
