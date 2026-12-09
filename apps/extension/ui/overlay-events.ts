import type { OverlayState, OverlayStatus } from './content-overlay';
import { t } from '../src/i18n';

/** Content-script message type carrying a routed desktop envelope. */
export const OVERLAY_MESSAGE_TYPE = 'pi.overlay';

/**
 * Patch plus task correlation read from one `pi.overlay` message.
 *
 * `patch` is applied to the overlay; `taskId` lets pause/resume/cancel target
 * the task the envelope belongs to.
 */
export interface OverlayEnvelopeUpdate {
  patch: Partial<OverlayState>;
  taskId?: string;
}

const STATUS_ALIAS: Record<string, OverlayStatus> = {
  idle: 'idle',
  ready: 'idle',
  collecting: 'collecting',
  running: 'collecting',
  accepted: 'collecting',
  in_progress: 'collecting',
  paused: 'paused',
  error: 'error',
  failed: 'error',
  completed: 'completed',
  done: 'completed',
  cancelled: 'idle',
  canceled: 'idle',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function readStatus(value: unknown): OverlayStatus | undefined {
  const raw = readString(value)?.toLowerCase();
  return raw === undefined ? undefined : STATUS_ALIAS[raw];
}

function readTaskId(
  envelope: Record<string, unknown>,
  payload: Record<string, unknown>,
): string | undefined {
  return (
    readString(payload['taskId']) ??
    readString(payload['task_id']) ??
    readString(envelope['correlationId'])
  );
}

function readMessage(payload: Record<string, unknown>): string | undefined {
  return (
    readString(payload['message']) ?? readString(payload['text']) ?? readString(payload['error'])
  );
}

/** Reads status/count/provenance fields shared by overlay and task envelopes. */
function readStateFields(
  envelope: Record<string, unknown>,
  payload: Record<string, unknown>,
): Partial<OverlayState> {
  const patch: Partial<OverlayState> = {};

  const status = readStatus(payload['status'] ?? payload['state']);
  if (status !== undefined) {
    patch.status = status;
  }

  const message = readMessage(payload);
  if (message !== undefined) {
    patch.message = message;
  }

  const platform = readString(payload['platform']);
  if (platform !== undefined) {
    patch.platform = platform;
  }

  const pageType = readString(payload['pageType'] ?? payload['page_type']);
  if (pageType !== undefined) {
    patch.pageType = pageType;
  }

  const action = readString(payload['action']);
  if (action !== undefined) {
    patch.action = action;
  }

  const collected =
    readNumber(payload['collectedCount']) ?? readNumber(payload['recordsCollected']);
  if (collected !== undefined) {
    patch.collectedCount = Math.max(0, Math.trunc(collected));
  }

  const warnings = payload['warnings'];
  const warningCount =
    readNumber(payload['warningCount']) ??
    (Array.isArray(warnings)
      ? warnings.filter((warning) => typeof warning === 'string').length
      : undefined);
  if (warningCount !== undefined) {
    patch.warningCount = Math.max(0, Math.trunc(warningCount));
  }

  const progress = readNumber(payload['progress']);
  if (progress !== undefined) {
    patch.progress = Math.min(1, Math.max(0, progress));
  }

  const errorCode = readString(payload['errorCode'] ?? payload['error_code']);
  if (errorCode !== undefined) {
    patch.errorCode = errorCode;
  }

  return patch;
}

/**
 * Converts one `pi.overlay` message into an overlay patch.
 *
 * Background forwards routed desktop envelopes verbatim, so the relevant
 * shapes are `overlay.status`/`overlay.message`. Task event types are still
 * accepted because they are the same data in a different envelope and were the
 * original Task 2.3 protocol surface.
 */
export function readOverlayEnvelope(message: unknown): OverlayEnvelopeUpdate | undefined {
  if (!isRecord(message) || message['type'] !== OVERLAY_MESSAGE_TYPE) {
    return undefined;
  }

  const envelope = message['envelope'];
  if (!isRecord(envelope)) {
    return undefined;
  }

  const type = readString(envelope['type']);
  if (type === undefined) {
    return undefined;
  }

  const payload = isRecord(envelope['payload']) ? envelope['payload'] : {};
  const taskId = readTaskId(envelope, payload);
  const update: OverlayEnvelopeUpdate = { patch: {} };

  switch (type) {
    case 'overlay.status': {
      update.patch = readStateFields(envelope, payload);
      break;
    }
    case 'overlay.message': {
      // A message-only envelope must not silently change the current state
      // unless it carries a status/count explicitly.
      update.patch = readStateFields(envelope, payload);
      const text = readMessage(payload);
      if (text !== undefined) {
        update.patch.message = text;
      }
      break;
    }
    case 'task.accepted':
    case 'task.running':
    case 'task.progress':
    case 'collect.result': {
      update.patch = {
        status: 'collecting',
        ...readStateFields(envelope, payload),
        ...(readMessage(payload) === undefined ? { message: t('overlay.collecting') } : {}),
      };
      break;
    }
    case 'task.paused': {
      update.patch = {
        status: 'paused',
        ...readStateFields(envelope, payload),
        ...(readMessage(payload) === undefined ? { message: t('overlay.paused') } : {}),
      };
      break;
    }
    case 'task.completed': {
      update.patch = {
        status: 'completed',
        progress: 1,
        ...readStateFields(envelope, payload),
        ...(readMessage(payload) === undefined ? { message: t('overlay.completed') } : {}),
      };
      break;
    }
    case 'task.cancelled': {
      update.patch = {
        status: 'idle',
        ...readStateFields(envelope, payload),
        ...(readMessage(payload) === undefined ? { message: t('overlay.taskCancelled') } : {}),
      };
      break;
    }
    case 'task.failed': {
      update.patch = {
        status: 'error',
        ...readStateFields(envelope, payload),
        ...(readMessage(payload) === undefined ? { message: t('overlay.failedRetry') } : {}),
      };
      break;
    }
    default:
      return undefined;
  }

  if (taskId !== undefined) {
    update.taskId = taskId;
  }
  return update;
}
