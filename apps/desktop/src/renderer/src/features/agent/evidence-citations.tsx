import { Badge } from '@product-intelligence/ui/components/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@product-intelligence/ui/components/card';

import type { AgentDataParts } from './types';

/** Evidence data part payload emitted by the research runtime. */
export type AgentEvidence = AgentDataParts['evidence'];

/**
 * Renders the evidence ids a research answer cites. The ids are opaque runtime
 * handles; the summary is the human-readable context when the runtime provides
 * one. An empty evidence part is reported honestly instead of rendering an
 * empty card.
 */
export function EvidenceCitations({ evidence }: { evidence: AgentEvidence }) {
  // Persisted/streamed JSON can be malformed; treat a missing list as empty.
  const ids = Array.isArray(evidence?.ids) ? evidence.ids : [];

  if (ids.length === 0) {
    return <p className="text-sm text-muted-foreground">No evidence collected yet.</p>;
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Evidence</CardTitle>
        {evidence.summary === undefined ? null : (
          <CardDescription>{evidence.summary}</CardDescription>
        )}
      </CardHeader>
      <CardContent>
        <ul className="flex flex-wrap gap-2" aria-label="Evidence ids">
          {ids.map((id) => (
            <li key={id}>
              <Badge variant="outline" className="font-mono">
                {id}
              </Badge>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
