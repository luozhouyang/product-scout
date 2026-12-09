import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'wxt';

const extensionKey = (
  JSON.parse(readFileSync(new URL('./extension-key.json', import.meta.url), 'utf8')) as {
    key: string;
  }
).key;

export default defineConfig({
  // Chrome's "Load unpacked" picker hides dot-directories on macOS, so keep the
  // build in a visible folder. `dist/chrome-mv3` contains the loadable bundle.
  outDir: 'dist',
  modules: ['@wxt-dev/module-react'],
  vite: () => ({ plugins: [tailwindcss()] }),
  manifest: {
    name: 'ProductScout',
    description: '采集商品数据到产品情报桌面应用',
    key: extensionKey,
    permissions: ['tabs', 'scripting', 'storage', 'alarms', 'contextMenus'],
    host_permissions: [
      'https://www.etsy.com/*',
      'https://www.temu.com/*',
      'http://127.0.0.1:47831/*',
    ],
    content_security_policy: {
      extension_pages:
        "script-src 'self'; object-src 'self'; connect-src 'self' http://127.0.0.1:47831 ws://127.0.0.1:47831",
    },
    action: { default_title: '产品情报' },
  },
});
