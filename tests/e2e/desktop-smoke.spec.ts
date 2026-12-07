import { _electron as electron, expect, test } from '@playwright/test';

test('desktop window opens with the expected title', async () => {
  const app = await electron.launch({ args: ['apps/desktop/out/main/index.js'] });
  const window = await app.firstWindow();
  await expect(window).toHaveTitle('Product Intelligence');
  await app.close();
});
