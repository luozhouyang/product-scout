/** Collected-listings feature namespace. */
export const zh: Record<string, string> = {
  title: '采集结果',
  description: '浏览器扩展与采集任务写入本地的商品。这里只展示已经入库的刊登。',

  'filters.platform': '平台',
  'filters.allPlatforms': '全部平台',
  'filters.search': '搜索标题',
  'filters.searchPlaceholder': '输入商品标题…',
  'filters.apply': '搜索',
  'filters.refresh': '刷新',

  count: '共 {count} 条',
  countLimited: '共 {count} 条，显示前 {shown} 条',

  'table.label': '已采集商品',
  'table.title': '商品',
  'table.platform': '平台',
  'table.price': '价格',
  'table.seller': '卖家',
  'table.lastSeenAt': '最近采集',
  'table.open': '打开',

  'common.notAvailable': '—',
  'load.loading': '正在加载采集结果…',
  'load.empty.title': '还没有采集结果',
  'load.empty.description':
    '用浏览器扩展右键添加商品，或在桌面端发起采集任务后，商品会显示在这里。',
  'load.error.title': '无法加载采集结果',
  'load.error.fallback': '无法加载采集结果。',
  'load.retry': '重试',
};

export const en: Record<string, string> = {
  title: 'Captured listings',
  description:
    'Products saved by the browser extension and collection tasks. Only rows already persisted locally are shown.',

  'filters.platform': 'Platform',
  'filters.allPlatforms': 'All platforms',
  'filters.search': 'Search titles',
  'filters.searchPlaceholder': 'Type a product title…',
  'filters.apply': 'Search',
  'filters.refresh': 'Refresh',

  count: '{count} listings',
  countLimited: '{count} listings, showing the first {shown}',

  'table.label': 'Captured listings',
  'table.title': 'Product',
  'table.platform': 'Platform',
  'table.price': 'Price',
  'table.seller': 'Seller',
  'table.lastSeenAt': 'Last seen',
  'table.open': 'Open',

  'common.notAvailable': '—',
  'load.loading': 'Loading captured listings…',
  'load.empty.title': 'No captured listings yet',
  'load.empty.description':
    'Right-click a product with the browser extension, or start a collection task in the desktop app, and it will appear here.',
  'load.error.title': 'Could not load captured listings',
  'load.error.fallback': 'Could not load captured listings.',
  'load.retry': 'Retry',
};
