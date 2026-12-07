import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import { Button } from '@product-intelligence/ui/components/button';
import { CircleAlert } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Changing this value remounts the boundary, e.g. on navigation. */
  resetKey?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
  copied: boolean;
  copyFailed: boolean;
}

const FALLBACK_ERROR_CODE = 'RENDER_ERROR';

/** Returns a stable, non-sensitive code for any thrown value. */
export function errorCodeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && code.length > 0 ? code : FALLBACK_ERROR_CODE;
}

/**
 * Builds a user-shareable diagnostic string.
 *
 * It intentionally contains only the error code/name, the route that failed
 * and a timestamp: never the error message, stack, component stack or any
 * captured renderer state.
 */
export function buildErrorDiagnostics(
  error: unknown,
  options: { route?: string | undefined; now?: Date } = {},
): string {
  return JSON.stringify({
    code: errorCodeOf(error),
    name: error instanceof Error ? error.name : 'Error',
    route: options.route ?? null,
    timestamp: (options.now ?? new Date()).toISOString(),
  });
}

/**
 * Catches render failures in a route so a single broken screen cannot blank
 * the whole window. The fallback shows a stable error code and only exposes
 * redacted diagnostics; it never renders the raw error message or stack.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = {
    error: null,
    copied: false,
    copyFailed: false,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error, copied: false, copyFailed: false };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Local console only; the UI never renders the stack or component tree.
    console.error('Route render failed', {
      code: errorCodeOf(error),
      name: error.name,
      componentStack: info.componentStack,
    });
  }

  override componentDidUpdate(previous: ErrorBoundaryProps): void {
    if (previous.resetKey !== this.props.resetKey && this.state.error !== null) {
      this.setState({ error: null, copied: false, copyFailed: false });
    }
  }

  private readonly reset = (): void => {
    this.setState({ error: null, copied: false, copyFailed: false });
  };

  private readonly copyDiagnostics = async (): Promise<void> => {
    const diagnostics = buildErrorDiagnostics(this.state.error, {
      route: this.props.resetKey,
    });
    try {
      if (typeof navigator === 'undefined' || navigator.clipboard?.writeText === undefined) {
        throw new Error('Clipboard is unavailable');
      }
      await navigator.clipboard.writeText(diagnostics);
      this.setState({ copied: true, copyFailed: false });
    } catch {
      this.setState({ copied: false, copyFailed: true });
    }
  };

  override render(): ReactNode {
    const { error, copied, copyFailed } = this.state;
    if (error === null) {
      return this.props.children;
    }

    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <Alert variant="destructive" className="max-w-xl">
          <CircleAlert />
          <AlertTitle>Something went wrong on this page</AlertTitle>
          <AlertDescription>
            <p>
              Error code: <code className="font-mono">{errorCodeOf(error)}</code>
            </p>
            <p className="text-muted-foreground">
              The page could not be rendered. Copy the diagnostics when reporting this issue; no
              page content or credentials are included.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => void this.copyDiagnostics()}>
                Copy diagnostics
              </Button>
              <Button variant="outline" size="sm" onClick={this.reset}>
                Try again
              </Button>
              {copied ? <span role="status">Diagnostics copied.</span> : null}
              {copyFailed ? (
                <span role="status" className="text-destructive">
                  Could not copy diagnostics.
                </span>
              ) : null}
            </div>
          </AlertDescription>
        </Alert>
      </div>
    );
  }
}
