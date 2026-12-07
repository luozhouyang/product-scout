import type { Session } from 'electron';

export {
  buildContentSecurityPolicy,
  type ContentSecurityPolicyOptions,
  productionContentSecurityPolicy,
} from './csp-policy';

/**
 * Applies CSP to HTTP(S)/dev-server responses. Production `file://` responses
 * are not dispatched through webRequest, so the renderer build also injects the
 * production policy as a meta tag (see electron.vite.config.ts).
 */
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
