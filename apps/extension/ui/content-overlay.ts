/** Bottom-right status pill rendered into the content-script shadow root. */
export const OVERLAY_IDLE_MESSAGE = 'Product Intelligence：等待采集任务';

export type OverlayStatus = 'idle' | 'collecting' | 'paused' | 'error';

export interface OverlayController {
  element: HTMLElement;
  setMessage(message: string): void;
  setStatus(status: OverlayStatus): void;
  destroy(): void;
}

const STATUS_DOT_CLASSES: Record<OverlayStatus, string> = {
  idle: 'bg-muted-foreground',
  collecting: 'bg-emerald-500',
  paused: 'bg-amber-500',
  error: 'bg-destructive',
};

const STATUS_TEXT: Record<OverlayStatus, string> = {
  idle: '待命',
  collecting: '采集中',
  paused: '已暂停',
  error: '出错',
};

/**
 * Mounts the overlay inside the element WXT provides for the shadow root.
 *
 * The wrapper is pointer-events-none so page interaction is never blocked; only
 * the pill itself receives pointer events.
 */
export function mountOverlay(container: HTMLElement): OverlayController {
  const wrapper = document.createElement('div');
  wrapper.className = 'pointer-events-none fixed right-4 bottom-4 z-[2147483647] font-sans text-sm';

  const pill = document.createElement('div');
  pill.className =
    'pointer-events-auto flex max-w-xs items-center gap-2 rounded-lg border border-border bg-background/95 px-3 py-2 text-xs text-foreground shadow-lg backdrop-blur';

  const dot = document.createElement('span');
  dot.className = `size-2 shrink-0 rounded-full ${STATUS_DOT_CLASSES.idle}`;

  const text = document.createElement('span');
  text.className = 'leading-snug';
  text.textContent = OVERLAY_IDLE_MESSAGE;

  const badge = document.createElement('span');
  badge.className =
    'shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground';
  badge.textContent = STATUS_TEXT.idle;

  pill.append(dot, text, badge);
  wrapper.append(pill);
  container.append(wrapper);

  return {
    element: wrapper,
    setMessage(message: string): void {
      text.textContent = message;
    },
    setStatus(status: OverlayStatus): void {
      dot.className = `size-2 shrink-0 rounded-full ${STATUS_DOT_CLASSES[status]}`;
      badge.textContent = STATUS_TEXT[status];
    },
    destroy(): void {
      wrapper.remove();
    },
  };
}
