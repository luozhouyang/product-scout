import { browser } from 'wxt/browser';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { defineContentScript } from 'wxt/utils/define-content-script';

import { adapterRegistry } from '../adapters/base/registry';
import { applyPreferredColorScheme } from '../src/theme';
import { CONTENT_PING_MESSAGE, type ContentPingResponse } from '../task-engine/tab-manager';
import { mountOverlay, OVERLAY_IDLE_MESSAGE, type OverlayController } from '../ui/content-overlay';

import '../src/styles/content.css';

/** Envelope forwarded from the background worker to the overlay. */
export const OVERLAY_MESSAGE_TYPE = 'pi.overlay';

const MATCHES = ['https://www.etsy.com/*', 'https://www.temu.com/*'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export default defineContentScript({
  matches: MATCHES,
  cssInjectionMode: 'ui',
  async main(ctx) {
    const ui = await createShadowRootUi<OverlayController>(ctx, {
      name: 'product-intelligence-overlay',
      position: 'overlay',
      anchor: 'body',
      zIndex: 2147483647,
      onMount: (container) => mountOverlay(container),
    });
    ui.mount();
    const disposeTheme = applyPreferredColorScheme(ui.uiContainer);

    const overlay = ui.mounted;
    if (overlay !== undefined) {
      const detected = adapterRegistry.detect(window.location.href, document);
      if (detected !== undefined) {
        overlay.setMessage(
          `${OVERLAY_IDLE_MESSAGE}（${detected.page.platform} · ${detected.page.pageType}）`,
        );
      }
    }

    const listener = async (message: unknown): Promise<ContentPingResponse | undefined> => {
      if (!isRecord(message)) {
        return undefined;
      }

      if (message['type'] === CONTENT_PING_MESSAGE) {
        return { ready: true, url: window.location.href };
      }

      if (message['type'] === OVERLAY_MESSAGE_TYPE && overlay !== undefined) {
        applyEnvelope(overlay, message['envelope']);
      }

      return undefined;
    };

    browser.runtime.onMessage.addListener(listener);
    ctx.onInvalidated(() => {
      browser.runtime.onMessage.removeListener(listener);
      disposeTheme();
      overlay?.destroy();
    });
  },
});

function applyEnvelope(overlay: OverlayController, envelope: unknown): void {
  if (!isRecord(envelope) || typeof envelope['type'] !== 'string') {
    return;
  }

  const type = envelope['type'];
  overlay.setStatus(type === 'task.completed' || type === 'task.failed' ? 'idle' : 'collecting');
  overlay.setMessage(`Product Intelligence：${type}`);
}
