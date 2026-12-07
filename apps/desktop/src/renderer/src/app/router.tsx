import { Badge } from '@product-intelligence/ui/components/badge';
import { Button } from '@product-intelligence/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@product-intelligence/ui/components/card';

import { Layout } from './layout';

function Dashboard() {
  return (
    <section className="flex flex-1 items-center justify-center p-8">
      <Card className="w-full max-w-xl shadow-sm">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Badge variant="secondary">M1 shell</Badge>
            <span className="text-sm font-medium text-muted-foreground">Workspace ready</span>
          </div>
          <CardTitle className="mt-2 text-2xl font-semibold tracking-tight">
            No research tasks yet
          </CardTitle>
          <CardDescription className="leading-6">
            Product opportunities, research runs and reports will appear here once the discovery
            pipeline is connected.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border border-dashed border-border p-4 text-left text-xs leading-5 text-muted-foreground">
            The desktop shell is running with a sandboxed renderer, strict navigation and a
            restrictive content security policy.
          </div>
        </CardContent>
        <CardFooter className="gap-2">
          <Button disabled>Connect data source</Button>
          <Button variant="ghost" disabled>
            Open settings
          </Button>
        </CardFooter>
      </Card>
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
