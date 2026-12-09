import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import nimbus, {
  defineConfig as defineNimbusConfig,
} from '@cloudflare/nimbus-docs';
import { tableScroll } from '@cloudflare/nimbus-docs/markdown';

const nimbusConfig = defineNimbusConfig({
  site: 'https://luozhouyang.github.io',
  title: 'Product Scout 文档',
  description:
    'Open Product Scout 的在线文档：本地优先的 AI 选品工作台，连接桌面端、浏览器扩展与可验证的分析引擎。',
  locale: 'zh-CN',
  github: 'https://github.com/luozhouyang/product-scout',
  editPattern:
    'https://github.com/luozhouyang/product-scout/edit/main/apps/docs/src/content/docs/{path}',
  socialImageAlt: 'Open Product Scout documentation',
  // The GitHub Pages project site does not own the domain root.
  agents: { discovery: false },
});

export default defineConfig({
  site: 'https://luozhouyang.github.io',
  base: '/product-scout',
  output: 'static',
  vite: {
    plugins: [tailwindcss()],
  },
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },
  integrations: [
    nimbus(nimbusConfig, {
      rules: {
        'nimbus/frontmatter-shape': 'error',
        'nimbus/internal-link': 'error',
      },
      markdown: {
        hastPlugins: [tableScroll()],
        features: { headingAttributes: true },
      },
    }),
  ],
});
