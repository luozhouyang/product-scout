export type QuickToastStatus = 'idle' | 'collecting' | 'paused' | 'error' | 'completed';

/** Success reads as a completed overlay; failures must read as errors. */
export type QuickToastTone = 'success' | 'error';

/** Overlay fields captured before a quick toast is shown. */
export interface QuickToastSnapshot {
  status: QuickToastStatus;
  message?: string | undefined;
  progress?: number | undefined;
  collectedCount: number;
  warningCount: number;
  errorCode?: string | undefined;
}

export interface QuickToastPatch {
  status: 'completed' | 'error';
  message: string;
  errorCode: undefined;
}

export type QuickToastPlan =
  | { show: false; reason: 'empty' | 'collection-active' }
  | { show: true; patch: QuickToastPatch; restore: QuickToastSnapshot };

export interface QuickToastInput {
  text: string;
  collectionActive: boolean;
  snapshot: QuickToastSnapshot;
  /** Defaults to success so older callers keep their behavior. */
  tone?: QuickToastTone | undefined;
}

const MAX_TOAST_LENGTH = 200;

/**
 * Decides whether a quick-add toast may replace the overlay.
 *
 * A running or paused collection owns the overlay and its pause/cancel
 * controls; the toast yields to it instead of hiding the task. Otherwise the
 * current fields are snapshotted so expiry can restore them exactly rather than
 * resetting to idle.
 */
export function planQuickToast(input: QuickToastInput): QuickToastPlan {
  const text = input.text.slice(0, MAX_TOAST_LENGTH);
  if (text.length === 0) {
    return { show: false, reason: 'empty' };
  }

  const { snapshot } = input;
  if (input.collectionActive || snapshot.status === 'collecting' || snapshot.status === 'paused') {
    return { show: false, reason: 'collection-active' };
  }

  return {
    show: true,
    patch: {
      status: input.tone === 'error' ? 'error' : 'completed',
      message: text,
      errorCode: undefined,
    },
    restore: { ...snapshot },
  };
}
