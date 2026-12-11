import {
  DESKTOP_LAUNCH_URL,
  parseMarketplaceListing,
  type CollectAction,
} from '@product-scout/contracts';
import { canonicalizeUrl } from '@product-scout/shared';
import { browser, type Browser } from 'wxt/browser';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { defineContentScript } from 'wxt/utils/define-content-script';

import type { PageType } from '../adapters/base/adapter';
import { adapterRegistry } from '../adapters/base/registry';
import {
  runExtraction,
  type ExtractionFailure,
  type ExtractionOutcome,
  type ExtractionSuccess,
} from '../extractors/extraction-runtime';
import { NavigationWatcher } from '../extractors/navigation';
import {
  actionForPageType,
  detectPage,
  waitForDocumentReady,
  type PageDetection,
} from '../extractors/page-detector';
import { PageObserver } from '../extractors/page-observer';
import { INTERNAL_MESSAGE_TYPE, sendInternalRequest } from '../messaging/internal';
import {
  QUICK_TARGET_MESSAGE,
  QUICK_TOAST_MESSAGE,
  readQuickExtractMessage,
} from '../quick-add/messages';
import { buildFallbackQuickRecord } from '../quick-add/fallback';
import { selectCardRecord } from '../quick-add/payload';
import { planQuickToast, type QuickToastSnapshot } from '../quick-add/toast';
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

interface CachedContextTarget {
  url: string;
  capturedAt: number;
  /** Anchor text at right-click time, used by the URL fallback. */
  title?: string | undefined;
  imageUrl?: string | undefined;
}

interface QuickTargetResponse {
  target: CachedContextTarget | null;
}

type QuickExtractResponse = Omit<ExtractionSuccess, 'adapter'> | ExtractionFailure;

type ContentMessageResponse =
  | ContentPingResponse
  | ExtractionOutcome
  | QuickTargetResponse
  | QuickExtractResponse
  | undefined;

let contextTarget: CachedContextTarget | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function captureContextTarget(event: MouseEvent): void {
  const element = event.target instanceof Element ? event.target : null;
  const anchor = element?.closest<HTMLAnchorElement>(
    'a[href*="/listing/"], a[href*="goods_id="], a[href*="goodsId="], a[href*="product_id="]',
  );
  const parsed =
    anchor === null || anchor === undefined ? undefined : parseMarketplaceListing(anchor.href);

  let imageUrl: string | undefined;
  const image =
    element?.closest<HTMLImageElement>('img') ?? anchor?.querySelector<HTMLImageElement>('img');
  const rawImage = image?.currentSrc || image?.src;
  if (rawImage !== undefined && rawImage.length > 0) {
    try {
      const url = new URL(rawImage);
      if (url.protocol === 'https:') {
        imageUrl = url.toString();
      }
    } catch {
      imageUrl = undefined;
    }
  }
  const rawTitle =
    anchor?.getAttribute('aria-label') ??
    anchor?.getAttribute('title') ??
    anchor?.textContent ??
    image?.getAttribute('alt');
  const title = rawTitle?.replace(/\s+/gu, ' ').trim().slice(0, 500);

  // Every context menu overwrites the cache, including one opened on empty
  // space: a stale target must never be offered for the wrong element.
  contextTarget =
    parsed === undefined
      ? null
      : {
          url: parsed.canonicalUrl,
          capturedAt: Date.now(),
          ...(title === undefined || title.length === 0 ? {} : { title }),
          ...(imageUrl === undefined ? {} : { imageUrl }),
        };
}

/** Finds the card anchor for a target when the context cache is missing. */
function findAnchorByListing(
  document: Document,
  externalId: string,
): HTMLAnchorElement | undefined {
  const anchors = document.querySelectorAll<HTMLAnchorElement>(
    'a[href*="/listing/"], a[href*="goods_id="], a[href*="goodsId="], a[href*="product_id="]',
  );
  for (const anchor of anchors) {
    if (parseMarketplaceListing(anchor.href)?.externalId === externalId) {
      return anchor;
    }
  }
  return undefined;
}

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
    let overlaySnapshot: QuickToastSnapshot = {
      status: 'idle',
      collectedCount: 0,
      warningCount: 0,
    };

    const setOverlay = (patch: Partial<OverlayState>): void => {
      if (patch.status !== undefined) {
        status = patch.status;
      }
      // Mirror the fields a quick toast must restore. `in` checks keep an
      // explicit `undefined` meaningful so a patch can clear stale values.
      overlaySnapshot = {
        status: patch.status ?? overlaySnapshot.status,
        message: 'message' in patch ? patch.message : overlaySnapshot.message,
        progress: 'progress' in patch ? patch.progress : overlaySnapshot.progress,
        collectedCount: patch.collectedCount ?? overlaySnapshot.collectedCount,
        warningCount: patch.warningCount ?? overlaySnapshot.warningCount,
        errorCode: 'errorCode' in patch ? patch.errorCode : overlaySnapshot.errorCode,
      };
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
    setOverlay({ message: t('overlay.idle') });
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

    const listener = async (
      message: unknown,
      sender: Browser.runtime.MessageSender,
    ): Promise<ContentMessageResponse> => {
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

      if (message['type'] === QUICK_TARGET_MESSAGE) {
        if (sender.id !== browser.runtime.id) return undefined;
        const fresh =
          contextTarget !== null && Date.now() - contextTarget.capturedAt <= 60_000
            ? contextTarget
            : null;
        return { target: fresh };
      }

      const quickExtract = readQuickExtractMessage(message);
      if (quickExtract !== undefined) {
        if (sender.id !== browser.runtime.id) return undefined;
        // Quick add is independent of the task engine: it must never touch
        // `activeController`/`activeTaskId` or call `collect()`.
        const target = parseMarketplaceListing(quickExtract.targetUrl);
        if (target === undefined) {
          return {
            ok: false,
            errorCode: 'EXTRACTION_FAILED',
            message: '未识别到商品，请在商品卡片或详情页右键',
            retryable: false,
            pageUrl: window.location.href,
            result: {
              data: [],
              records: [],
              warnings: [],
              sourceUrl: window.location.href,
              extractedAt: new Date().toISOString(),
              completeness: 0,
            },
          };
        }

        const action = quickExtract.targetKind === 'card' ? 'search' : 'listing_detail';
        const current = detectPage(adapterRegistry, window.location.href, document);
        const extracted =
          current === undefined
            ? undefined
            : await runExtraction({
                registry: adapterRegistry,
                document,
                url: window.location.href,
                detection: current,
                action,
              });

        let records: unknown[] = [];
        if (extracted !== undefined && extracted.ok) {
          records = extracted.result.data;
          if (quickExtract.targetKind === 'card') {
            const selected = selectCardRecord(extracted.result.data, target.externalId);
            records = selected === undefined ? [] : [selected];
          }
        }

        if (extracted !== undefined && extracted.ok && records.length === 1) {
          return {
            ok: true,
            page: extracted.page,
            action,
            pageUrl: extracted.pageUrl,
            durationMs: extracted.durationMs,
            result: { ...extracted.result, data: records },
          };
        }

        // Unknown page type or unreadable markup must not discard a product
        // whose identity is already in the URL. Rebuild the minimum record
        // from the URL, the right-clicked card and page metadata.
        const cached =
          contextTarget !== null &&
          Date.now() - contextTarget.capturedAt <= 60_000 &&
          parseMarketplaceListing(contextTarget.url)?.externalId === target.externalId
            ? contextTarget
            : undefined;
        const anchor =
          cached === undefined ? findAnchorByListing(document, target.externalId) : undefined;
        const anchorImage = anchor?.querySelector<HTMLImageElement>('img');
        const anchorTitle =
          anchor?.getAttribute('aria-label') ??
          anchor?.getAttribute('title') ??
          anchor?.textContent ??
          anchorImage?.getAttribute('alt');
        const anchorImageUrl = anchorImage?.currentSrc || anchorImage?.src;
        const heading = document.querySelector('h1')?.textContent;
        const ogTitle = document.querySelector<HTMLMetaElement>(
          'meta[property="og:title"]',
        )?.content;
        const ogImage = document.querySelector<HTMLMetaElement>(
          'meta[property="og:image"]',
        )?.content;

        // A card page's <title>/<h1> describe the grid, not the product, so
        // cards only trust the right-clicked card itself. Detail pages may use
        // page metadata and finally the document title.
        const candidates =
          quickExtract.targetKind === 'card'
            ? [
                { title: cached?.title, imageUrl: cached?.imageUrl },
                { title: anchorTitle ?? undefined, imageUrl: anchorImageUrl },
              ]
            : [
                { title: cached?.title, imageUrl: cached?.imageUrl },
                { title: ogTitle ?? undefined, imageUrl: ogImage ?? undefined },
                { title: heading ?? undefined, imageUrl: undefined },
                { title: document.title, imageUrl: undefined },
              ];
        const { record, warning } = buildFallbackQuickRecord({
          platform: target.platform,
          externalId: target.externalId,
          url: target.canonicalUrl,
          candidates,
        });

        const fallbackPageType: PageType =
          quickExtract.targetKind === 'card' ? 'search' : 'listing';
        const page =
          extracted !== undefined && extracted.ok
            ? extracted.page
            : {
                platform: target.platform,
                url: canonicalizeUrl(window.location.href),
                pageType: fallbackPageType,
                detectedAt: new Date().toISOString(),
              };

        return {
          ok: true,
          page,
          action,
          pageUrl: window.location.href,
          durationMs: 0,
          result: {
            data: [record],
            sourceUrl: window.location.href,
            extractedAt: new Date().toISOString(),
            completeness: 0.25,
            warnings: [warning],
          },
        };
      }

      if (message['type'] === QUICK_TOAST_MESSAGE) {
        if (sender.id !== browser.runtime.id) return undefined;
        const plan = planQuickToast({
          text: typeof message['message'] === 'string' ? message['message'] : '',
          collectionActive: activeController !== null,
          snapshot: overlaySnapshot,
          tone: message['tone'] === 'error' ? 'error' : 'success',
        });
        if (!plan.show) {
          console.debug(`[product-scout] quick toast skipped: ${plan.reason}`);
          return undefined;
        }

        const { restore } = plan;
        setOverlay(plan.patch);
        if (toastTimer !== null) clearTimeout(toastTimer);
        const dismissMs = plan.patch.status === 'error' ? 8_000 : 2_500;
        toastTimer = setTimeout(() => {
          toastTimer = null;
          // A collection started during the toast keeps ownership of the overlay.
          if (activeController === null) {
            setOverlay(restore);
          }
        }, dismissMs);
        return undefined;
      }

      const request = parseCollectRequest(message);
      if (request !== undefined) {
        return collect(request);
      }

      return undefined;
    };

    browser.runtime.onMessage.addListener(listener);
    document.addEventListener('contextmenu', captureContextTarget, true);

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
      document.removeEventListener('contextmenu', captureContextTarget, true);
      if (toastTimer !== null) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      contextTarget = null;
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
