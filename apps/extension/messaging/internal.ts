import { browser } from 'wxt/browser';

import type { ConnectionStatus } from './native-client';
import type { TaskRecord } from '../storage/db';

/** Message type for requests from popup/options to the background worker. */
export const INTERNAL_MESSAGE_TYPE = 'pi.internal';

/** Message type broadcast by the background worker after state changes. */
export const STATE_CHANGED_MESSAGE_TYPE = 'pi.state-changed';

export type InternalAction =
  | 'state.request'
  | 'task.pause'
  | 'task.resume'
  | 'task.cancel'
  | 'native.reconnect'
  | 'native.token';

export interface TaskActionRequest {
  type: typeof INTERNAL_MESSAGE_TYPE;
  action: 'task.pause' | 'task.resume' | 'task.cancel';
  taskId: string;
}

export interface TokenRequest {
  type: typeof INTERNAL_MESSAGE_TYPE;
  action: 'native.token';
  token: string;
}

export interface SimpleRequest {
  type: typeof INTERNAL_MESSAGE_TYPE;
  action: 'state.request' | 'native.reconnect';
}

export type InternalRequest = TaskActionRequest | TokenRequest | SimpleRequest;

/** Serializable snapshot rendered by popup and options. */
export interface ExtensionState {
  connection: ConnectionStatus;
  /** Null when the native port has not reported yet. */
  connectionError: string | null;
  extensionId: string;
  tasks: TaskRecord[];
  activeTask: TaskRecord | null;
  resultCount: number;
}

export type InternalResponse = { ok: true; state: ExtensionState } | { ok: false; error: string };

export interface StateChangedMessage {
  type: typeof STATE_CHANGED_MESSAGE_TYPE;
  state: ExtensionState;
}

const TASK_ACTIONS = new Set(['task.pause', 'task.resume', 'task.cancel']);
const SIMPLE_ACTIONS = new Set(['state.request', 'native.reconnect']);

export function isInternalRequest(value: unknown): value is InternalRequest {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const record = value as Record<string, unknown>;
  if (record['type'] !== INTERNAL_MESSAGE_TYPE || typeof record['action'] !== 'string') {
    return false;
  }

  const action = record['action'];
  if (TASK_ACTIONS.has(action)) {
    return typeof record['taskId'] === 'string' && record['taskId'].length > 0;
  }
  if (action === 'native.token') {
    return typeof record['token'] === 'string';
  }
  return SIMPLE_ACTIONS.has(action);
}

export function isStateChangedMessage(value: unknown): value is StateChangedMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Record<string, unknown>)['type'] === STATE_CHANGED_MESSAGE_TYPE
  );
}

function isInternalResponse(value: unknown): value is InternalResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>)['ok'] === 'boolean'
  );
}

/** Sends a request to the background worker. Never throws. */
export async function sendInternalRequest(request: InternalRequest): Promise<InternalResponse> {
  try {
    const response: unknown = await browser.runtime.sendMessage(request);
    if (isInternalResponse(response)) {
      return response;
    }
    return { ok: false, error: 'Background returned an invalid response' };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Background worker is unavailable',
    };
  }
}

/** Registers the background-side request handler. Returns an unsubscribe. */
export function onInternalRequest(
  handler: (request: InternalRequest) => Promise<InternalResponse>,
): () => void {
  const listener = (message: unknown): Promise<InternalResponse> | undefined => {
    if (!isInternalRequest(message)) {
      return undefined;
    }
    return handler(message);
  };

  browser.runtime.onMessage.addListener(listener);
  return () => {
    browser.runtime.onMessage.removeListener(listener);
  };
}

/** Broadcasts a state snapshot to any open popup/options page. */
export function broadcastState(state: ExtensionState): void {
  const message: StateChangedMessage = { type: STATE_CHANGED_MESSAGE_TYPE, state };
  // No receiver is the normal case when no popup is open.
  void browser.runtime.sendMessage(message).catch(() => undefined);
}

/** Subscribes a popup/options page to state broadcasts. */
export function onStateChanged(listener: (state: ExtensionState) => void): () => void {
  const listenerWrapper = (message: unknown): void => {
    if (isStateChangedMessage(message)) {
      listener(message.state);
    }
  };

  browser.runtime.onMessage.addListener(listenerWrapper);
  return () => {
    browser.runtime.onMessage.removeListener(listenerWrapper);
  };
}
