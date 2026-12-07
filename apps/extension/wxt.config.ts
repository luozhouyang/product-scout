import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({ plugins: [tailwindcss()] }),
  manifest: {
    name: 'Product Intelligence Collector',
    description: 'Collect product data for Product Intelligence',
    permissions: ['nativeMessaging', 'tabs', 'scripting', 'storage', 'alarms'],
    host_permissions: ['https://www.etsy.com/*', 'https://www.temu.com/*'],
    action: { default_title: 'Product Intelligence' },
  },
});
