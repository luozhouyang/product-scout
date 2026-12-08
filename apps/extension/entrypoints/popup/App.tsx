import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';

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
import { Progress } from '@product-intelligence/ui/components/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@product-intelligence/ui/components/tabs';

import {
  INTERNAL_MESSAGE_TYPE,
  onStateChanged,
  sendInternalRequest,
  type ExtensionState,
} from '../../messaging/internal';
import type { TaskRecord, TaskStatus } from '../../storage/db';

const DASHBOARD_DEV_URL = 'http://localhost:5173';

const STATUS_LABELS: Record<TaskStatus, string> = {
  accepted: 'Queued',
  running: 'Running',
  paused: 'Paused',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export function App() {
  const [state, setState] = useState<ExtensionState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void sendInternalRequest({ type: INTERNAL_MESSAGE_TYPE, action: 'state.request' }).then(
      (response) => {
        if (cancelled) {
          return;
        }
        if (response.ok) {
          setState(response.state);
        } else {
          setError(response.error);
        }
      },
    );

    const unsubscribe = onStateChanged((next) => {
      setState(next);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  async function runTaskAction(
    action: 'task.pause' | 'task.resume' | 'task.cancel',
    taskId: string,
  ): Promise<void> {
    const response = await sendInternalRequest({ type: INTERNAL_MESSAGE_TYPE, action, taskId });
    if (response.ok) {
      setState(response.state);
      setError(null);
    } else {
      setError(response.error);
    }
  }

  async function openDashboard(): Promise<void> {
    if (!import.meta.env.DEV) {
      setError('Open the dashboard from the Product Intelligence desktop app.');
      return;
    }

    try {
      await browser.tabs.create({ url: DASHBOARD_DEV_URL });
    } catch {
      setError(`Could not open ${DASHBOARD_DEV_URL}`);
    }
  }

  const state_ = state;
  const activeTask = state_?.activeTask ?? null;

  return (
    <div className="w-[360px] bg-background p-4 text-foreground">
      <header className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-semibold">Product Intelligence</h1>
          <p className="text-xs text-muted-foreground">Collector</p>
        </div>
        {state_ === null ? (
          <Badge variant="secondary">Connecting…</Badge>
        ) : (
          <ConnectionBadge state={state_} />
        )}
      </header>

      {state_ === null ? (
        <Card size="sm">
          <CardContent className="py-4 text-sm text-muted-foreground">
            Waiting for the background worker…
          </CardContent>
        </Card>
      ) : (
        <Tabs defaultValue="task">
          <TabsList className="w-full">
            <TabsTrigger value="task">Task</TabsTrigger>
            <TabsTrigger value="history">History</TabsTrigger>
          </TabsList>

          <TabsContent value="task" className="mt-3 space-y-3">
            {activeTask === null ? (
              <Card size="sm">
                <CardHeader>
                  <CardTitle>No active task</CardTitle>
                  <CardDescription>
                    Start a collection from Product Intelligence and it will appear here.
                  </CardDescription>
                </CardHeader>
              </Card>
            ) : (
              <TaskCard task={activeTask} onAction={runTaskAction} />
            )}

            {state_.lastErrorCode === null ? null : (
              <p className="rounded-md bg-destructive/10 px-2 py-1 text-xs text-destructive">
                Last error code: <code className="font-mono">{state_.lastErrorCode}</code>
              </p>
            )}

            <Card size="sm">
              <CardContent className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Collected results</span>
                <span className="text-lg font-semibold tabular-nums">{state_.resultCount}</span>
              </CardContent>
            </Card>

            <Button className="w-full" variant="outline" onClick={() => void openDashboard()}>
              Open Product Intelligence
            </Button>
          </TabsContent>

          <TabsContent value="history" className="mt-3 space-y-2">
            {state_.tasks.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No tasks yet.</p>
            ) : (
              state_.tasks.slice(0, 5).map((task) => (
                <Card key={task.taskId} size="sm">
                  <CardContent className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{task.name ?? task.taskId}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {task.platform ?? 'unknown'} · {task.recordsCollected} records
                      </p>
                    </div>
                    <Badge variant={task.status === 'failed' ? 'destructive' : 'secondary'}>
                      {STATUS_LABELS[task.status]}
                    </Badge>
                  </CardContent>
                </Card>
              ))
            )}
          </TabsContent>
        </Tabs>
      )}

      {error === null ? null : (
        <p className="mt-3 rounded-md bg-destructive/10 px-2 py-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

const CONNECTION_LABELS: Record<ExtensionState['connection'], string> = {
  connected: 'Connected',
  connecting: 'Connecting…',
  pairing: 'Waiting for desktop approval',
  'desktop-offline': 'Desktop app not running',
  unauthorized: 'Authorization required',
  disconnected: 'Disconnected',
};

function ConnectionBadge({ state }: { state: ExtensionState }) {
  const label = CONNECTION_LABELS[state.connection];
  if (state.connection === 'connected') {
    return <Badge>{label}</Badge>;
  }
  const destructive =
    state.connection === 'desktop-offline' || state.connection === 'unauthorized';
  return <Badge variant={destructive ? 'destructive' : 'secondary'}>{label}</Badge>;
}

interface TaskCardProps {
  task: TaskRecord;
  onAction: (action: 'task.pause' | 'task.resume' | 'task.cancel', taskId: string) => void;
}

function TaskCard({ task, onAction }: TaskCardProps) {
  const progress =
    task.maxItems === undefined
      ? null
      : Math.min(100, Math.round((task.recordsCollected / task.maxItems) * 100));

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          <span className="truncate">{task.name ?? task.taskId}</span>
          <Badge variant="secondary">{STATUS_LABELS[task.status]}</Badge>
        </CardTitle>
        <CardDescription>{task.platform ?? 'unknown platform'}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <Progress value={progress} />
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{task.recordsCollected} records</span>
          <span>{progress === null ? 'collecting' : `${progress}%`}</span>
        </div>
      </CardContent>
      <CardFooter className="gap-2">
        {task.status === 'paused' ? (
          <Button size="sm" onClick={() => onAction('task.resume', task.taskId)}>
            Resume
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            disabled={task.status !== 'running' && task.status !== 'accepted'}
            onClick={() => onAction('task.pause', task.taskId)}
          >
            Pause
          </Button>
        )}
        <Button
          size="sm"
          variant="destructive"
          disabled={task.status === 'completed' || task.status === 'cancelled'}
          onClick={() => onAction('task.cancel', task.taskId)}
        >
          Cancel
        </Button>
      </CardFooter>
    </Card>
  );
}
