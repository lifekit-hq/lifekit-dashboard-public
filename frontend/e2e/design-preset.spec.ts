import {expect, type Page, test} from '@playwright/test';

// The design preset comes with lifekit-common 6: Lifekit is the default look (no `data-preset` on
// <html>), Carbon is `data-preset="carbon"`, and the choice is kept on this device (`cmn-preset`).
// The Design control is the library's, inside Settings > Appearance. No backend runs here: the
// account's preferences are unavailable, which the preset does not depend on.
test.beforeEach(async ({page}) => {
  await page.route('**/api/fleet', route =>
    route.fulfill({status: 404, json: {status: 'missing'}})
  );
  await page.route('**/oauth2/userinfo', route =>
    route.fulfill({json: {email: 'ada@example.com', preferredUsername: 'ada', user: 'u1'}})
  );
  await page.route('**/api/me/preferences', route =>
    route.fulfill({status: 503, json: {status: 'unavailable'}})
  );
});

const design = (page: Page) => page.getByRole('radiogroup', {name: 'Design'});
const radius = (page: Page) =>
  page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--radius-md').trim()
  );

test('Lifekit is the default, Carbon restyles at once, and the choice is kept across a reload', async ({
  page,
}) => {
  await page.goto('/settings');

  const html = page.locator('html');
  await expect(design(page).getByRole('radio', {name: 'Lifekit'})).toBeChecked();
  await expect(html).not.toHaveAttribute('data-preset', /.+/);
  const lifekitRadius = await radius(page);
  expect(lifekitRadius).not.toBe('');

  await design(page).getByRole('radio', {name: 'Carbon'}).click();

  await expect(html).toHaveAttribute('data-preset', 'carbon');
  await expect(design(page).getByRole('radio', {name: 'Carbon'})).toBeChecked();
  // The page takes Carbon's tokens with no reload.
  expect(await radius(page)).not.toBe(lifekitRadius);
  expect(await page.evaluate(() => localStorage.getItem('cmn-preset'))).toBe('carbon');

  await page.reload();

  await expect(html).toHaveAttribute('data-preset', 'carbon');
  await expect(design(page).getByRole('radio', {name: 'Carbon'})).toBeChecked();
  expect(await radius(page)).not.toBe(lifekitRadius);
});
