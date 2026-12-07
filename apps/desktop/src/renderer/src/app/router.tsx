import { Layout } from './layout';

function Dashboard() {
  return (
    <section className="flex flex-1 items-center justify-center p-8">
      <div className="w-full max-w-xl rounded-xl border border-border bg-card p-10 text-center shadow-sm">
        <p className="text-sm font-medium text-muted-foreground">Workspace ready</p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">No research tasks yet</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Product opportunities, research runs and reports will appear here once the discovery
          pipeline is connected.
        </p>
      </div>
    </section>
  );
}

export function Router() {
  return (
    <Layout>
      <Dashboard />
    </Layout>
  );
}
