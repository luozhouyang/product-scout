import { Button } from '@product-intelligence/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@product-intelligence/ui/components/card';
import { Textarea } from '@product-intelligence/ui/components/textarea';
import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';

import { PageHeader } from '../../components/page-header';
import { PageShell } from '../../components/page-shell';
import { AgentChat } from '../../features/agent/agent-chat';
import { useIpcQuery } from '../../hooks/use-ipc-query';

/** Combines the typed goal with the platforms the user chose to focus on. */
export function composeResearchPrompt(goal: string, platforms: readonly string[]): string {
  const trimmed = goal.trim();
  if (platforms.length === 0) return trimmed;
  return `${trimmed}\n\nFocus platforms: ${platforms.join(', ')}`;
}

interface Submission {
  sessionId: string;
  prompt: string;
}

/**
 * New research entry point: the user writes a goal and picks platforms, then a
 * fresh agent session starts with that goal as its first message. The session id
 * is generated in the renderer so the chat and the run id share one identity
 * before any main-process state exists.
 */
export function NewResearchPage() {
  const [goal, setGoal] = useState('');
  const [selectedOverride, setSelectedOverride] = useState<ReadonlySet<string> | null>(null);
  const [submission, setSubmission] = useState<Submission | null>(null);

  const platformsQuery = useIpcQuery('platforms.list');
  const platforms = platformsQuery.data ?? [];

  // Default to the enabled platforms once the list arrives; the user can then
  // toggle any of them. `null` means "no explicit choice yet".
  const defaultSelected = useMemo(
    () => new Set(platforms.filter((platform) => platform.enabled).map((platform) => platform.id)),
    [platforms],
  );
  const selected = selectedOverride ?? defaultSelected;

  const togglePlatform = (id: string): void => {
    const next = new Set(selected);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedOverride(next);
  };

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = goal.trim();
    if (trimmed === '') return;

    const names = platforms
      .filter((platform) => selected.has(platform.id))
      .map((platform) => platform.displayName);

    setSubmission({
      sessionId: crypto.randomUUID(),
      prompt: composeResearchPrompt(trimmed, names),
    });
  };

  return (
    <PageShell>
      <PageHeader
        title="New Research"
        description="Describe a research goal, pick platforms and let the workspace build an evidence-backed plan."
      />

      <Card size="sm">
        <CardHeader>
          <CardTitle>Research goal</CardTitle>
          <CardDescription>
            What opportunity should the agent investigate? It plans, searches and cites evidence as
            it works.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={submit}>
            <Textarea
              aria-label="Research goal"
              placeholder="e.g. Find under-served wall-art niches on Etsy with light competition…"
              value={goal}
              onChange={(event) => {
                setGoal(event.target.value);
              }}
            />

            <div className="flex flex-col gap-2">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Platforms
              </p>
              {platformsQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">Loading platforms…</p>
              ) : platforms.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {platformsQuery.error === null
                    ? 'No platforms are configured yet; the agent will research with its defaults.'
                    : 'Platforms are unavailable right now; the agent will research with its defaults.'}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Platforms">
                  {platforms.map((platform) => {
                    const isSelected = selected.has(platform.id);
                    return (
                      <Button
                        key={platform.id}
                        type="button"
                        size="sm"
                        variant={isSelected ? 'secondary' : 'outline'}
                        aria-pressed={isSelected}
                        onClick={() => {
                          togglePlatform(platform.id);
                        }}
                      >
                        {platform.displayName}
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={goal.trim() === ''}>
                Start research
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {submission === null ? null : (
        <AgentChat
          key={submission.sessionId}
          sessionId={submission.sessionId}
          initialPrompt={submission.prompt}
        />
      )}
    </PageShell>
  );
}
