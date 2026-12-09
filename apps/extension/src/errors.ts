import type { InternalResponse } from '../messaging/internal';
import { hasMessage, t } from './i18n';

/**
 * Turns transport-level failures into copy a user can act on. The raw strings
 * come from `chrome.runtime`/`fetch` and mean nothing outside the codebase.
 */
const BACKGROUND_UNAVAILABLE =
  /failed to fetch|could not establish connection|receiving end does not exist|message port closed|background worker is unavailable|invalid response|extension context invalidated/i;

const NETWORK_UNAVAILABLE = /failed to fetch|networkerror|load failed|network request failed/i;

export function describeUiError(message: string): string {
  if (BACKGROUND_UNAVAILABLE.test(message)) {
    return t('errors.backgroundUnavailable');
  }
  return message;
}

/** Prefers the stable code from the background; falls back to the raw message. */
export function describeResponseError(response: InternalResponse): string | null {
  if (response.ok) {
    return null;
  }
  if (response.code !== undefined && hasMessage(`code.${response.code}`)) {
    return t(`code.${response.code}`);
  }
  return describeUiError(response.error);
}

export function describeConnectionError(message: string | null): string | null {
  if (message === null || message.trim() === '') {
    return null;
  }
  if (NETWORK_UNAVAILABLE.test(message)) {
    return t('errors.network');
  }
  if (/another extension is already paired/i.test(message)) {
    return t('errors.alreadyPaired');
  }
  if (/token rejected/i.test(message)) {
    return t('errors.tokenRejected');
  }
  if (/another approval is pending/i.test(message)) {
    return t('errors.pairingBusy');
  }
  if (/protocol mismatch/i.test(message)) {
    return t('errors.version');
  }
  return message;
}
