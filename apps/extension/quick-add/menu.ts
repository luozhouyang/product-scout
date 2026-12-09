import { QUICK_ADD_FEATURE } from '@product-scout/contracts';
import { browser } from 'wxt/browser';

import { menuStateFor, type Capability } from './menu-state.ts';

export const QUICK_ADD_MENU_ID = 'quick-add';
const DOCUMENT_URL_PATTERNS = ['https://www.etsy.com/*', 'https://www.temu.com/*'];

/** Creates (or recreates) the single Quick Add context menu item. */
export function createQuickAddMenu(): void {
  browser.contextMenus.removeAll(() => {
    browser.contextMenus.create(
      {
        id: QUICK_ADD_MENU_ID,
        title: '添加到 ProductScout',
        contexts: ['link', 'image', 'page', 'selection'],
        documentUrlPatterns: DOCUMENT_URL_PATTERNS,
      },
      () => {
        // Duplicate ids on a dev reload are expected; the existing item stands.
        if (browser.runtime.lastError) {
          return;
        }
      },
    );
  });
}

/** Applies the capability tri-state to the menu item. */
export function updateQuickAddMenu(capability: Capability): void {
  const state = menuStateFor(capability);
  browser.contextMenus.update(
    QUICK_ADD_MENU_ID,
    { enabled: state.enabled, title: state.title },
    () => {
      // The item may not exist before onInstalled/onStartup creates it.
      if (browser.runtime.lastError) {
        return;
      }
    },
  );
}

export function hasQuickAddFeature(capability: Capability): boolean {
  return (
    capability.featuresSeen === true && capability.features?.includes(QUICK_ADD_FEATURE) === true
  );
}
