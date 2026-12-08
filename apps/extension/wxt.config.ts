import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'wxt';

const extensionKey = (
  JSON.parse(readFileSync(new URL('./extension-key.json', import.meta.url), 'utf8')) as {
    key: string;
  }
).key;

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({ plugins: [tailwindcss()] }),
  manifest: {
    name: 'Product Intelligence Collector',
    description: 'Collect product data for Product Intelligence',
    key: extensionKey,
    permissions: ['nativeMessaging', 'tabs', 'scripting', 'storage', 'alarms'],
    host_permissions: [
      'https://www.etsy.com/*',
      'https://www.temu.com/*',
      'http://127.0.0.1:47831/*',
    ],
    content_security_policy: {
      extension_pages:
        "script-src 'self'; object-src 'self'; connect-src 'self' http://127.0.0.1:47831 ws://127.0.0.1:47831",
    },
    action: { default_title: 'Product Intelligence' },
  },
});
