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
}

/**
 * Catches render failures in a route so a single broken screen cannot blank
 * the whole window. The fallback stays local and offers a retry.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Keep the diagnostic in the console; the UI never fabricates a recovery.
    console.error('Route render failed', error, info.componentStack);
  }

  private readonly reset = (): void => {
    this.setState({ error: null });
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (error === null) {
      return this.props.children;
    }

    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <Alert variant="destructive" className="max-w-xl">
          <CircleAlert />
          <AlertTitle>Something went wrong on this page</AlertTitle>
          <AlertDescription>
            <p>{error.message === '' ? 'An unexpected render error occurred.' : error.message}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={this.reset}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }
}
