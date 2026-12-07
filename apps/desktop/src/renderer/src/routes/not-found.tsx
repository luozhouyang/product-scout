import { EmptyState } from '../components/empty-state';
import { PageHeader } from '../components/page-header';
import { PageShell } from '../components/page-shell';

export function NotFoundPage() {
  return (
    <PageShell>
      <PageHeader
        title="Page not found"
        description="The requested workspace route does not exist."
      />
      <EmptyState
        title="Nothing is routed here"
        description="Use the sidebar to open a workspace. The address is kept in the URL hash, so it can be shared within this app."
        action={
          <a
            href="#/dashboard"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Go to Dashboard
          </a>
        }
      />
    </PageShell>
  );
}
