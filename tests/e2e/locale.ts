import { expect, type Page } from '@playwright/test';

/**
 * Switches the desktop UI to English without reloading the page.
 *
 * The app now defaults to Chinese, so specs that assert English labels must
 * flip the header's language toggle first. The group's accessible name is
 * localized (`语言` before the switch, `Language` after), while the `English`
 * button label stays the same in both locales.
 */
export async function switchToEnglish(page: Page): Promise<void> {
  // Wait for the app shell to render before touching the header controls.
  const shell = page.locator('[data-slot="card"]').or(page.getByRole('heading')).first();
  await expect(shell).toBeVisible({ timeout: 30_000 });

  const languageGroup = page.getByRole('group', { name: /Language|语言/ });
  await expect(languageGroup).toBeVisible({ timeout: 30_000 });

  const english = languageGroup.getByRole('button', { name: 'English', exact: true });
  await expect(english).toBeVisible({ timeout: 30_000 });
  if ((await english.getAttribute('aria-pressed')) !== 'true') {
    await english.click();
  }
  await expect(english).toHaveAttribute('aria-pressed', 'true');

  // An English shell label proves the locale actually switched.
  await expect(
    page
      .getByRole('heading', { name: 'Dashboard' })
      .or(page.getByText('No recent research'))
      .first(),
  ).toBeVisible({ timeout: 30_000 });
}
