import type { CollectAction } from '@product-intelligence/contracts';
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
import { applyPreferredColorScheme } from '../src/theme';
import { CONTENT_PING_MESSAGE, type ContentPingResponse } from '../task-engine/tab-manager';
import {
  mountOverlay,
  OVERLAY_IDLE_MESSAGE,
  type OverlayController,
  type OverlayState,
  type OverlayStatus,
} from '../ui/content-overlay';

import '../ui/overlay.css';

/** Envelope forwarded from the background worker to the overlay. */
export const OVERLAY_MESSAGE_TYPE = 'pi.overlay';
/** Command asking the content script to extract the current page. */
export const COLLECT_MESSAGE_TYPE = 'pi.collect';
/** Best-effort request for the background worker to focus the desktop app. */
export const OPEN_DESKTOP_MESSAGE_TYPE = 'pi.desktop.open';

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

function readTaskId(
  envelope: Record<string, unknown>,
  payload: Record<string, unknown>,
): string | undefined {
  const payloadTaskId = payload['taskId'];
  if (typeof payloadTaskId === 'string' && payloadTaskId.length > 0) {
    return payloadTaskId;
  }
  const correlationId = envelope['correlationId'];
  return typeof correlationId === 'string' && correlationId.length > 0 ? correlationId : undefined;
}

export default defineContentScript({
  matches: MATCHES,
  cssInjectionMode: 'ui',
  async main(ctx) {
    let overlay: OverlayController | undefined;
    let activeTaskId: string | undefined;
    let activeController: AbortController | null = null;
    let detection: PageDetection | undefined;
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
            openDesktop();
          },
          onViewResults: () => {
            openDesktop();
          },
        }),
    });
    ui.mount();

    overlay = ui.mounted;
    overlay?.update({ message: OVERLAY_IDLE_MESSAGE });
    const disposeTheme = applyPreferredColorScheme(ui.uiContainer);

    function refreshPageState(url: string, force = false): void {
      // A late document-ready or observer callback must not reset an overlay
      // that is mid-collection; SPA navigation passes `force`.
      if (!force && (activeController !== null || status !== 'idle')) {
        return;
      }

      const next = detectPage(adapterRegistry, url, document);
      detection = next;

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
          message: OVERLAY_IDLE_MESSAGE,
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
        message: `${OVERLAY_IDLE_MESSAGE}（${next.page.platform} · ${next.page.pageType}）`,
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
            message: response.error,
          });
          return;
        }
      }

      if (action === 'task.pause') {
        activeController?.abort();
        activeController = null;
        setOverlay({ status: 'paused', message: '已暂停，等待继续指令' });
        return;
      }

      if (action === 'task.cancel') {
        activeController?.abort();
        activeController = null;
        activeTaskId = undefined;
        setOverlay({ status: 'idle', progress: undefined, message: '任务已取消' });
        return;
      }

      setOverlay({ status: 'collecting', message: '已继续，等待采集指令' });
    }

    function openDesktop(): void {
      void browser.runtime.sendMessage({ type: OPEN_DESKTOP_MESSAGE_TYPE }).catch(() => undefined);
    }

    async function collect(request: CollectRequest): Promise<ExtractionOutcome> {
      const url = request.url ?? window.location.href;
      const current = detectPage(adapterRegistry, url, document);
      if (current === undefined) {
        const outcome: ExtractionOutcome = {
          ok: false,
          errorCode: 'CONNECTOR_UNSUPPORTED',
          message: `No adapter recognizes ${url}`,
          retryable: false,
        };
        setOverlay({
          status: 'error',
          errorCode: outcome.errorCode,
          message: outcome.message,
        });
        return outcome;
      }

      detection = current;
      activeTaskId = request.taskId ?? activeTaskId;
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;

      setOverlay({
        status: 'collecting',
        platform: current.page.platform,
        pageType: current.page.pageType,
        action: request.action ?? actionForPageType(current.page.pageType),
        collectedCount: 0,
        warningCount: 0,
        progress: undefined,
        errorCode: undefined,
        message: '正在采集当前页面…',
      });

      const outcome = await runExtraction({
        registry: adapterRegistry,
        document,
        url,
        detection: current,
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
          message: `采集完成，用时 ${outcome.durationMs}ms`,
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

    function applyEnvelope(envelope: unknown): void {
      if (!isRecord(envelope) || typeof envelope['type'] !== 'string') {
        return;
      }

      const payload = isRecord(envelope['payload']) ? envelope['payload'] : {};
      const taskId = readTaskId(envelope, payload);
      if (taskId !== undefined) {
        activeTaskId = taskId;
      }

      const recordsCollected =
        typeof payload['recordsCollected'] === 'number' ? payload['recordsCollected'] : undefined;
      const warningCount = Array.isArray(payload['warnings'])
        ? payload['warnings'].length
        : undefined;
      const progress = typeof payload['progress'] === 'number' ? payload['progress'] : undefined;
      const errorCode = typeof payload['errorCode'] === 'string' ? payload['errorCode'] : undefined;

      switch (envelope['type']) {
        case 'task.accepted':
        case 'task.running':
        case 'task.progress':
        case 'collect.result':
          setOverlay({
            status: 'collecting',
            ...(recordsCollected === undefined ? {} : { collectedCount: recordsCollected }),
            ...(warningCount === undefined ? {} : { warningCount }),
            ...(progress === undefined ? {} : { progress }),
            ...(errorCode === undefined ? {} : { errorCode }),
            message: '采集中…',
          });
          break;
        case 'task.paused':
          setOverlay({ status: 'paused', message: '已暂停' });
          break;
        case 'task.completed':
          setOverlay({ status: 'completed', progress: 1, message: '采集完成' });
          break;
        case 'task.cancelled':
          setOverlay({ status: 'idle', message: '任务已取消' });
          break;
        case 'task.failed':
          setOverlay({
            status: 'error',
            ...(errorCode === undefined ? {} : { errorCode }),
            message: typeof payload['error'] === 'string' ? payload['error'] : '采集失败，请重试',
          });
          break;
        default:
          break;
      }
    }

    const listener = async (message: unknown): Promise<ContentMessageResponse> => {
      if (!isRecord(message)) {
        return undefined;
      }

      if (message['type'] === CONTENT_PING_MESSAGE) {
        return { ready: true, url: window.location.href };
      }

      if (message['type'] === OVERLAY_MESSAGE_TYPE) {
        applyEnvelope(message['envelope']);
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
          message: '页面加载超时，请刷新后重试',
        });
      });

    ctx.onInvalidated(() => {
      browser.runtime.onMessage.removeListener(listener);
      watcher.stop();
      pageObserver.stop();
      activeController?.abort();
      activeController = null;
      disposeTheme();
      overlay?.destroy();
      overlay = undefined;
    });
  },
});
