import { useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { Badge } from '@product-intelligence/ui/components/badge';
import { Button } from '@product-intelligence/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@product-intelligence/ui/components/card';
import { Progress } from '@product-intelligence/ui/components/progress';
import { cn } from '@product-intelligence/ui/lib/utils';

/** Default title shown before an adapter recognizes the page. */
export const OVERLAY_IDLE_MESSAGE = 'Product Intelligence：等待采集任务';

export type OverlayStatus = 'idle' | 'collecting' | 'paused' | 'error' | 'completed';

export interface OverlayState {
  status: OverlayStatus;
  platform?: string | undefined;
  pageType?: string | undefined;
  action?: string | undefined;
  collectedCount: number;
  warningCount: number;
  /** 0–1 when the task reports a ratio; omitted for an indeterminate bar. */
  progress?: number | undefined;
  message?: string | undefined;
  errorCode?: string | undefined;
}

export interface OverlayActions {
  onPause?: (() => void) | undefined;
  onResume?: (() => void) | undefined;
  onCancel?: (() => void) | undefined;
  onOpenDesktop?: (() => void) | undefined;
  onViewResults?: (() => void) | undefined;
}

export interface OverlayOptions extends OverlayActions {
  initial?: Partial<OverlayState> | undefined;
}

export interface OverlayController {
  element: HTMLElement;
  update(patch: Partial<OverlayState>): void;
  setMessage(message: string): void;
  setStatus(status: OverlayStatus): void;
  destroy(): void;
}

const STATUS_LABEL: Record<OverlayStatus, string> = {
  idle: '待命',
  collecting: '采集中',
  paused: '已暂停',
  error: '出错',
  completed: '已完成',
};

const STATUS_DOT: Record<OverlayStatus, string> = {
  idle: 'bg-muted-foreground',
  collecting: 'bg-emerald-500',
  paused: 'bg-amber-500',
  error: 'bg-destructive',
  completed: 'bg-sky-500',
};

const STATUS_BADGE: Record<OverlayStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  idle: 'secondary',
  collecting: 'default',
  paused: 'outline',
  error: 'destructive',
  completed: 'secondary',
};

const ACTION_LABEL: Record<string, string> = {
  search: '搜索结果',
  listing_detail: '商品详情',
  seller_detail: '店铺详情',
  reviews: '评价',
};

const DEFAULT_STATE: OverlayState = {
  status: 'idle',
  collectedCount: 0,
  warningCount: 0,
  message: OVERLAY_IDLE_MESSAGE,
};

interface ContentOverlayProps {
  state: OverlayState;
  actions: OverlayActions;
}

function ContentOverlay({ state, actions }: ContentOverlayProps) {
  const [minimized, setMinimized] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const terminal = state.status === 'completed' || state.status === 'error';

  // Finished or failed work collapses to a compact row while keeping a way
  // back to the details. If focus is inside the panel, stay expanded so
  // auto-collapse cannot drop focus to <body>.
  useEffect(() => {
    if (!terminal) {
      return;
    }
    const card = cardRef.current;
    if (card !== null) {
      const root = card.getRootNode();
      const active = root instanceof ShadowRoot ? root.activeElement : document.activeElement;
      if (active !== null && card.contains(active)) {
        return;
      }
    }
    setMinimized(true);
  }, [terminal]);

  // A new collection always re-opens the panel.
  useEffect(() => {
    if (state.status === 'collecting') {
      setMinimized(false);
    }
  }, [state.status]);

  const liveSummary = [
    STATUS_LABEL[state.status],
    state.platform === undefined ? undefined : state.platform,
    state.pageType === undefined ? undefined : state.pageType,
    `已采集 ${state.collectedCount} 条`,
    `警告 ${state.warningCount} 条`,
    state.message,
    state.errorCode === undefined ? undefined : `错误码 ${state.errorCode}`,
  ]
    .filter((part): part is string => part !== undefined)
    .join('，');

  if (minimized) {
    return (
      <Card
        ref={cardRef}
        size="sm"
        role="region"
        aria-label="Product Intelligence 采集状态"
        className="pointer-events-auto w-80 max-w-[calc(100vw-2rem)] border border-border bg-background/95 py-2 shadow-lg backdrop-blur"
      >
        <p className="sr-only" aria-live="polite">
          {liveSummary}
        </p>
        <div className="flex items-center gap-2 px-3">
          <span className={cn('size-2 shrink-0 rounded-full', STATUS_DOT[state.status])} />
          <span className="truncate text-xs font-medium">Product Intelligence</span>
          <Badge variant={STATUS_BADGE[state.status]} className="shrink-0">
            {state.errorCode ?? STATUS_LABEL[state.status]}
          </Badge>
          {state.collectedCount > 0 ? (
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {state.collectedCount}
            </span>
          ) : null}
          <Button
            size="xs"
            variant="ghost"
            className="ml-auto shrink-0"
            onClick={() => {
              setMinimized(false);
            }}
          >
            {state.status === 'completed' ? '查看结果' : '查看'}
          </Button>
        </div>
      </Card>
    );
  }

  const progressValue =
    state.progress === undefined
      ? null
      : Math.round(Math.min(1, Math.max(0, state.progress)) * 100);

  return (
    <Card
      ref={cardRef}
      role="region"
      aria-label="Product Intelligence 采集状态"
      className="pointer-events-auto w-80 max-w-[calc(100vw-2rem)] gap-3 border border-border bg-background/95 py-3 shadow-xl backdrop-blur"
    >
      <p className="sr-only" aria-live="polite">
        {liveSummary}
      </p>
      <CardHeader className="flex flex-row items-center gap-2 px-3">
        <span className={cn('size-2 shrink-0 rounded-full', STATUS_DOT[state.status])} />
        <CardTitle className="text-sm">Product Intelligence</CardTitle>
        <Badge variant={STATUS_BADGE[state.status]} className="ml-auto shrink-0">
          {STATUS_LABEL[state.status]}
        </Badge>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="收起面板"
          onClick={() => {
            setMinimized(true);
          }}
        >
          –
        </Button>
      </CardHeader>

      <CardContent className="space-y-2 px-3">
        <div className="flex flex-wrap items-center gap-1">
          {state.platform === undefined ? null : (
            <Badge variant="secondary">{state.platform}</Badge>
          )}
          {state.pageType === undefined ? null : <Badge variant="outline">{state.pageType}</Badge>}
          {state.action === undefined ? null : (
            <Badge variant="outline">{ACTION_LABEL[state.action] ?? state.action}</Badge>
          )}
        </div>

        {state.message === undefined ? null : (
          <p className="text-xs leading-snug text-muted-foreground">{state.message}</p>
        )}

        {progressValue === null ? null : <Progress value={progressValue} />}

        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>
            已采集 <span className="font-medium tabular-nums">{state.collectedCount}</span>
          </span>
          <span
            className={state.warningCount > 0 ? 'text-amber-600 dark:text-amber-400' : undefined}
          >
            警告 <span className="font-medium tabular-nums">{state.warningCount}</span>
          </span>
        </div>

        {state.status === 'error' ? (
          <div className="space-y-2 rounded-md bg-destructive/10 p-2">
            <p className="text-xs text-destructive">
              错误码：<code className="font-mono">{state.errorCode ?? 'EXTRACTION_FAILED'}</code>
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                actions.onOpenDesktop?.();
              }}
            >
              打开 Desktop
            </Button>
          </div>
        ) : null}

        {state.status === 'completed' ? (
          <Button
            size="sm"
            onClick={() => {
              (actions.onViewResults ?? actions.onOpenDesktop)?.();
            }}
          >
            查看结果
          </Button>
        ) : null}

        {state.status === 'collecting' || state.status === 'paused' ? (
          <div className="flex items-center gap-2">
            {state.status === 'collecting' ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  actions.onPause?.();
                }}
              >
                暂停
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => {
                  actions.onResume?.();
                }}
              >
                继续
              </Button>
            )}
            <Button
              size="sm"
              variant="destructive"
              onClick={() => {
                actions.onCancel?.();
              }}
            >
              取消
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * Mounts the React overlay into the shadow-root element WXT provides.
 *
 * The outer wrapper is `pointer-events-none`, so only the card itself captures
 * clicks and the host page stays fully usable.
 */
export function mountOverlay(
  container: HTMLElement,
  options: OverlayOptions = {},
): OverlayController {
  const wrapper = document.createElement('div');
  wrapper.className =
    'pointer-events-none fixed right-4 bottom-4 z-[2147483647] max-w-[calc(100vw-2rem)] font-sans text-sm';
  container.append(wrapper);

  const root: Root = createRoot(wrapper);
  const actions: OverlayActions = {
    ...(options.onPause === undefined ? {} : { onPause: options.onPause }),
    ...(options.onResume === undefined ? {} : { onResume: options.onResume }),
    ...(options.onCancel === undefined ? {} : { onCancel: options.onCancel }),
    ...(options.onOpenDesktop === undefined ? {} : { onOpenDesktop: options.onOpenDesktop }),
    ...(options.onViewResults === undefined ? {} : { onViewResults: options.onViewResults }),
  };

  let state: OverlayState = { ...DEFAULT_STATE, ...(options.initial ?? {}) };
  state = {
    ...state,
    status: state.status ?? DEFAULT_STATE.status,
    collectedCount: state.collectedCount ?? 0,
    warningCount: state.warningCount ?? 0,
  };
  let destroyed = false;

  const render = (): void => {
    if (destroyed) {
      return;
    }
    root.render(<ContentOverlay state={state} actions={actions} />);
  };

  render();

  return {
    element: wrapper,
    update(patch: Partial<OverlayState>): void {
      state = { ...state, ...patch };
      render();
    },
    setMessage(message: string): void {
      state = { ...state, message };
      render();
    },
    setStatus(status: OverlayStatus): void {
      state = { ...state, status };
      render();
    },
    destroy(): void {
      if (destroyed) {
        return;
      }
      destroyed = true;
      root.unmount();
      wrapper.remove();
    },
  };
}
