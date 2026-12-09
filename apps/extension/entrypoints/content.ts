import { DESKTOP_LAUNCH_URL, type CollectAction } from '@product-scout/contracts';
import { canonicalizeUrl } from '@product-scout/shared';
import { browser } from 'wxt/browser';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { defineContentScript } from 'wxt/utils/define-content-script';

import { adapterRegistry } from '../adapters/base/registry';
import { runExtraction, type ExtractionOutcome } from '../extractors/extraction-runtime';
import { NavigationWatcher } from '../extractors/navigation';
import {
  actionForPageType,
  detectPage,
  waitForDocumentReady,
  type PageDetection,
} from '../extractors/page-detector';
import { PageObserver } from '../extractors/page-observer';
import { INTERNAL_MESSAGE_TYPE, sendInternalRequest } from '../messaging/internal';
import { describeResponseError } from '../src/errors';
import { initActiveLocale, t } from '../src/i18n';
import { applyStoredTheme } from '../src/theme';
import { CONTENT_PING_MESSAGE, type ContentPingResponse } from '../task-engine/tab-manager';
import {
  mountOverlay,
  type OverlayController,
  type OverlayState,
  type OverlayStatus,
} from '../ui/content-overlay';
import { OVERLAY_MESSAGE_TYPE, readOverlayEnvelope } from '../ui/overlay-events';

import '../ui/overlay.css';

export { OVERLAY_MESSAGE_TYPE };

/** Command asking the content script to extract the current page. */
export const COLLECT_MESSAGE_TYPE = 'pi.collect';

const MATCHES = ['https://www.etsy.com/*', 'https://www.temu.com/*'];
const COLLECT_ACTIONS = new Set<CollectAction>([
  'search',
  'listing_detail',
  'seller_detail',
  'reviews',
]);

interface CollectRequest {
  type: typeof COLLECT_MESSAGE_TYPE;
  taskId?: string;
  action?: CollectAction;
  url?: string;
}

type ContentMessageResponse = ContentPingResponse | ExtractionOutcome | undefined;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readAction(value: unknown): CollectAction | undefined {
  return typeof value === 'string' && COLLECT_ACTIONS.has(value as CollectAction)
    ? (value as CollectAction)
    : undefined;
}

function parseCollectRequest(message: Record<string, unknown>): CollectRequest | undefined {
  if (message['type'] !== COLLECT_MESSAGE_TYPE) {
    return undefined;
  }

  const taskId = typeof message['taskId'] === 'string' ? message['taskId'] : undefined;
  const action = readAction(message['action']);
  const url = typeof message['url'] === 'string' ? message['url'] : undefined;

  return {
    type: COLLECT_MESSAGE_TYPE,
    ...(taskId === undefined ? {} : { taskId }),
    ...(action === undefined ? {} : { action }),
    ...(url === undefined ? {} : { url }),
  };
}

export default defineContentScript({
  matches: MATCHES,
  cssInjectionMode: 'ui',
  async main(ctx) {
    let overlay: OverlayController | undefined;
    let activeTaskId: string | undefined;
    let activeController: AbortController | null = null;
    let detection: PageDetection | undefined;
    let unsupportedUrl: string | undefined;
    let status: OverlayStatus = 'idle';

    const setOverlay = (patch: Partial<OverlayState>): void => {
      if (patch.status !== undefined) {
        status = patch.status;
      }
      overlay?.update(patch);
    };

    const ui = await createShadowRootUi<OverlayController>(ctx, {
      name: 'product-intelligence-overlay',
      position: 'overlay',
      anchor: 'body',
      zIndex: 2147483647,
      onMount: (container) =>
        mountOverlay(container, {
          onPause: () => {
            void runTaskAction('task.pause');
          },
          onResume: () => {
            void runTaskAction('task.resume');
          },
          onCancel: () => {
            void runTaskAction('task.cancel');
          },
          onOpenDesktop: () => {
            void openDesktop();
          },
          onViewResults: () => {
            void openDesktop();
          },
        }),
    });
    if (!ctx.isValid) {
      ui.remove();
      return;
    }
    ui.mount();

    overlay = ui.mounted;
    overlay?.update({ message: t('overlay.idle') });
    const disposeTheme = await applyStoredTheme(ui.uiContainer);
    const disposeLocale = await initActiveLocale();

    function refreshPageState(url: string, force = false): void {
      // A late document-ready or observer callback must not reset an overlay
      // that is mid-collection; SPA navigation passes `force`.
      if (!force && (activeController !== null || status !== 'idle')) {
        return;
      }

      // Unsupported pages inside a matched host are re-detected only when the
      // URL changes; the 250ms mutation observer must not re-run DOM heuristics
      // for the lifetime of an unsupported tab.
      const key = canonicalizeUrl(url);
      if (!force && unsupportedUrl !== undefined && key === unsupportedUrl) {
        return;
      }

      const next = detectPage(adapterRegistry, url, document);
      detection = next;
      unsupportedUrl = next === undefined ? key : undefined;

      if (next === undefined) {
        setOverlay({
          status: 'idle',
          platform: undefined,
          pageType: undefined,
          action: undefined,
          progress: undefined,
          collectedCount: 0,
          warningCount: 0,
          errorCode: undefined,
          message: t('overlay.idle'),
        });
        return;
      }

      setOverlay({
        status: 'idle',
        platform: next.page.platform,
        pageType: next.page.pageType,
        action: actionForPageType(next.page.pageType),
        progress: undefined,
        collectedCount: 0,
        warningCount: 0,
        errorCode: undefined,
        message: t('overlay.idleWithContext', {
          platform: next.page.platform,
          pageType: next.page.pageType,
        }),
      });
    }

    async function runTaskAction(
      action: 'task.pause' | 'task.resume' | 'task.cancel',
    ): Promise<void> {
      const taskId = activeTaskId;
      if (taskId !== undefined) {
        const response = await sendInternalRequest({
          type: INTERNAL_MESSAGE_TYPE,
          action,
          taskId,
        });
        if (!response.ok) {
          setOverlay({
            status: 'error',
            errorCode: 'INTERNAL_ERROR',
            message: describeResponseError(response) ?? response.error,
          });
          return;
        }
      }

      if (action === 'task.pause') {
        activeController?.abort();
        activeController = null;
        setOverlay({ status: 'paused', message: t('overlay.pausedWaiting') });
        return;
      }

      if (action === 'task.cancel') {
        activeController?.abort();
        activeController = null;
        activeTaskId = undefined;
        setOverlay({ status: 'idle', progress: undefined, message: t('overlay.taskCancelled') });
        return;
      }

      setOverlay({ message: t('overlay.resumeRequested') });
    }

    async function openDesktop(): Promise<void> {
      const focus = await sendInternalRequest({
        type: INTERNAL_MESSAGE_TYPE,
        action: 'desktop.open',
      });
      if (focus.ok) {
        setOverlay({ message: t('overlay.switchedToDesktop') });
        return;
      }
      const blocking = focus.code;
      if (
        blocking === 'DESKTOP_PAIRING' ||
        blocking === 'DESKTOP_CONNECTING' ||
        blocking === 'DESKTOP_UNAUTHORIZED' ||
        blocking === 'DESKTOP_DISCONNECTED' ||
        blocking === 'DESKTOP_NOT_READY'
      ) {
        setOverlay({ message: describeResponseError(focus) ?? focus.error });
        return;
      }

      // Offline: hand the custom scheme to the OS from this click, then let the
      // background wait for the channel and focus the launched window.
      setOverlay({ message: t('guidance.starting') });
      window.open(DESKTOP_LAUNCH_URL, '_blank');
      const launched = await sendInternalRequest({
        type: INTERNAL_MESSAGE_TYPE,
        action: 'desktop.launch',
      });
      setOverlay({
        message: launched.ok
          ? t('guidance.launched')
          : (describeResponseError(launched) ?? launched.error),
      });
    }

    async function collect(request: CollectRequest): Promise<ExtractionOutcome> {
      // Classify the live document, not the requested URL: the background may
      // have started a navigation whose document has not committed yet.
      const liveUrl = window.location.href;
      const current = detectPage(adapterRegistry, liveUrl, document);
      detection = current;
      unsupportedUrl = current === undefined ? canonicalizeUrl(liveUrl) : undefined;

      // A later collect must never inherit the previous task's id.
      activeTaskId = request.taskId;
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;

      setOverlay({
        status: 'collecting',
        platform: current?.page.platform,
        pageType: current?.page.pageType,
        action:
          request.action ??
          (current === undefined ? undefined : actionForPageType(current.page.pageType)),
        collectedCount: 0,
        warningCount: 0,
        progress: undefined,
        errorCode: undefined,
        message: t('overlay.collectingPage'),
      });

      const outcome = await runExtraction({
        registry: adapterRegistry,
        document,
        url: request.url ?? liveUrl,
        ...(current === undefined ? {} : { detection: current }),
        ...(request.action === undefined ? {} : { action: request.action }),
        signal: controller.signal,
      });

      if (activeController === controller) {
        activeController = null;
      }

      if (outcome.ok) {
        setOverlay({
          status: 'completed',
          collectedCount: outcome.result.data.length,
          warningCount: outcome.result.warnings.length,
          progress: 1,
          message: t('overlay.completedWithTime', { ms: outcome.durationMs }),
        });
      } else if (outcome.errorCode !== 'TASK_CANCELLED') {
        setOverlay({
          status: 'error',
          errorCode: outcome.errorCode,
          message: outcome.message,
        });
      }

      return outcome;
    }

    const listener = async (message: unknown): Promise<ContentMessageResponse> => {
      if (!isRecord(message)) {
        return undefined;
      }

      if (message['type'] === CONTENT_PING_MESSAGE) {
        return { ready: true, url: window.location.href };
      }

      const overlayUpdate = readOverlayEnvelope(message);
      if (overlayUpdate !== undefined) {
        if (overlayUpdate.taskId !== undefined) {
          activeTaskId = overlayUpdate.taskId;
        }
        if (Object.keys(overlayUpdate.patch).length > 0) {
          setOverlay(overlayUpdate.patch);
        }
        return undefined;
      }

      const request = parseCollectRequest(message);
      if (request !== undefined) {
        return collect(request);
      }

      return undefined;
    };

    browser.runtime.onMessage.addListener(listener);

    const watcher = new NavigationWatcher();
    watcher.onChange((url) => {
      if (activeController !== null) {
        activeController.abort();
        activeController = null;
      }
      activeTaskId = undefined;
      refreshPageState(url, true);
    });
    watcher.start();

    const pageObserver = new PageObserver({
      document,
      debounceMs: 250,
      onMutation: () => {
        // The initial classification may run before an SPA shell renders its
        // content; re-check only while nothing has been recognized.
        if (detection === undefined && status !== 'error') {
          refreshPageState(window.location.href);
        }
      },
    });
    pageObserver.start();

    void waitForDocumentReady(document)
      .then(() => {
        refreshPageState(window.location.href);
      })
      .catch(() => {
        setOverlay({
          status: 'error',
          errorCode: 'EXTRACTION_FAILED',
          message: t('overlay.pageTimeout'),
        });
      });

    ctx.onInvalidated(() => {
      browser.runtime.onMessage.removeListener(listener);
      watcher.stop();
      pageObserver.stop();
      activeController?.abort();
      activeController = null;
      disposeTheme();
      disposeLocale();
      overlay?.destroy();
      overlay = undefined;
    });
  },
});
