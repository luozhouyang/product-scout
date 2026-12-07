import type { Session } from 'electron';

export interface ContentSecurityPolicyOptions {
  devServerUrl?: string | undefined;
}

/**
 * Builds the CSP applied to renderer responses. Development keeps the Vite
 * HMR websocket and eval-based transforms working; production stays strict.
 */
export function buildContentSecurityPolicy({
  devServerUrl,
}: ContentSecurityPolicyOptions = {}): string {
  const isDevelopment = Boolean(devServerUrl);
  const connectSources = ["'self'"];
  if (isDevelopment) {
    const origin = new URL(devServerUrl as string).origin;
    connectSources.push(origin, origin.replace(/^http/, 'ws'));
  }

  const scriptSources = ["'self'"];
  if (isDevelopment) {
    // Vite injects the React Refresh preamble inline during development.
    scriptSources.push("'unsafe-inline'", "'unsafe-eval'");
  }

  return [
    "default-src 'self'",
    `script-src ${scriptSources.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${connectSources.join(' ')}`,
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function installCsp(session: Session, policy: string): void {
  session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [policy],
      },
    });
  });
}
