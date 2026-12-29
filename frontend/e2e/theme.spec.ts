import {expect, type Page, test} from '@playwright/test';

// No backend runs here. By default the account's preferences are unavailable (the endpoint answers
// 503 without the edge proof), so appearance rides on the device cache; the sync tests below
// stub a stateful endpoint instead.
test.beforeEach(async ({page}) => {
  await page.route('**/api/fleet', route =>
    route.fulfill({status: 404, json: {status: 'missing'}})
  );
  await page.route('**/oauth2/userinfo', route => route.fulfill({status: 401, body: ''}));
  await page.route('**/api/me/preferences', route =>
    route.fulfill({status: 503, json: {status: 'unavailable'}})
  );
});

// The shared /api/me/preferences shape: GET returns the document, PATCH replaces `appearance`.
async function stubPreferences(page: Page, initial: Record<string, unknown>) {
  const state = {document: initial, patches: [] as unknown[]};
  await page.route('**/api/me/preferences', route => {
    const request = route.request();
    if (request.method() === 'PATCH') {
      const body = request.postDataJSON() as Record<string, unknown>;
      state.patches.push(body);
      state.document = {...state.document, ...body};
    }
    return route.fulfill({json: state.document});
  });
  return state;
}

for (const scheme of ['light', 'dark'] as const) {
  test(`with no stored choice a cold load follows the ${scheme} OS scheme before paint`, async ({
    page,
  }) => {
    await page.emulateMedia({colorScheme: scheme});
    // The theme at DOMContentLoaded is what the pre-paint script set, before Angular boots.
    await page.addInitScript(() =>
      document.addEventListener('DOMContentLoaded', () => {
        (window as unknown as {earlyTheme: string | null}).earlyTheme =
          document.documentElement.getAttribute('data-theme');
      })
    );
    await page.goto('/links');
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);

    expect(
      await page.evaluate(() => (window as unknown as {earlyTheme: string | null}).earlyTheme)
    ).toBe(scheme);
  });
}

test('a stored choice beats the OS scheme and the theme-color meta follows it', async ({page}) => {
  await page.emulateMedia({colorScheme: 'light'});
  await page.addInitScript(() => localStorage.setItem('cmn-theme', 'dark'));
  await page.goto('/links');

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const surface = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--color-surface-bg').trim()
    );
  const metas = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('meta[name="theme-color"]')].map(m => m.getAttribute('content'))
    );

  const darkSurface = await surface();
  expect(darkSurface).not.toBe('');
  await expect
    .poll(async () => (await metas()).every(content => content === darkSurface))
    .toBe(true);
  expect((await metas()).length).toBeGreaterThan(0);

  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  expect(await surface()).not.toBe(darkSurface);
});

test('in system mode flipping the OS scheme switches the theme live', async ({page}) => {
  await page.emulateMedia({colorScheme: 'light'});
  await page.goto('/links');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await page.emulateMedia({colorScheme: 'dark'});
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('the palette offers Appearance System, Light and Dark, applied at once', async ({page}) => {
  await page.emulateMedia({colorScheme: 'light'});
  await page.goto('/links');
  await page.getByRole('button', {name: 'Search'}).click();
  await expect(page.getByText('Appearance: System')).toBeVisible();
  await expect(page.getByText('Appearance: Light')).toBeVisible();
  await page.getByText('Appearance: Dark').click();

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => localStorage.getItem('cmn-theme'))).toBe('dark');
});

test('there is no light/dark toggle in the top bar', async ({page}) => {
  await page.goto('/links');

  await expect(page.getByRole('heading', {level: 1, name: 'Links'})).toBeVisible();
  await expect(page.getByRole('button', {name: /toggle (dark|theme)|dark mode/i})).toHaveCount(0);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`the ${scheme} theme-color metas and manifest carry the derived lk surface`, async ({
    page,
    request,
  }) => {
    await page.emulateMedia({colorScheme: scheme});
    await page.goto('/links');
    const surface = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--color-surface-bg').trim()
    );

    const meta = await page.evaluate(
      s =>
        document
          .querySelector(`meta[name="theme-color"][media="(prefers-color-scheme: ${s})"]`)
          ?.getAttribute('content'),
      scheme
    );
    expect(meta).toBe(surface);

    if (scheme === 'light') {
      const manifest = await (await request.get('/manifest.webmanifest')).json();
      expect(manifest.theme_color).toBe(surface);
      expect(manifest.background_color).toBe(surface);
    }
  });
}

test('the page text is on the shared type scale, not a 14px root', async ({page}) => {
  await page.goto('/links');

  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(
    '16px'
  );
});

test.describe('Settings > Appearance', () => {
  const surface = (page: import('@playwright/test').Page) =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--color-surface-bg').trim()
    );

  test('a chosen colour re-derives the page, survives a reload and paints before Angular boots', async ({
    page,
  }) => {
    await page.emulateMedia({colorScheme: 'light'});
    await page.goto('/settings');
    await expect(page.getByRole('heading', {level: 2, name: 'Appearance'})).toBeVisible();
    const before = await surface(page);

    await page.locator('lk-theme-picker').getByText('Plum').click();
    await expect.poll(() => surface(page)).not.toBe(before);
    const chosen = await surface(page);
    expect(await page.evaluate(() => localStorage.getItem('cmn-theme-seed'))).not.toBeNull();

    await page.addInitScript(() =>
      document.addEventListener('DOMContentLoaded', () => {
        (window as unknown as {earlySurface: string}).earlySurface = getComputedStyle(
          document.documentElement
        )
          .getPropertyValue('--color-surface-bg')
          .trim();
      })
    );
    await page.reload();
    expect(
      await page.evaluate(() => (window as unknown as {earlySurface: string}).earlySurface)
    ).toBe(chosen);
  });

  test('the Theme control applies at once, with no page Save', async ({page}) => {
    await page.emulateMedia({colorScheme: 'light'});
    await page.goto('/settings');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.getByRole('radio', {name: 'Dark'}).click();

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', {name: /^Save/})).toHaveCount(0);
  });

  test('the choice is sent to the account and an account choice wins on a fresh device', async ({
    page,
  }) => {
    await page.emulateMedia({colorScheme: 'light'});
    const prefs = await stubPreferences(page, {appearance: {theme: 'system'}});
    await page.goto('/settings');
    await page.getByRole('radio', {name: 'Dark'}).click();

    await expect.poll(() => prefs.patches).toEqual([{appearance: {theme: 'dark'}}]);

    // A second device: no local cache, the account document drives the page.
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('radio', {name: 'Dark'})).toHaveAttribute('aria-checked', 'true');
  });

  test('Settings is two taps from the More tab at phone width', async ({page}) => {
    await page.setViewportSize({width: 375, height: 700});
    await page.route('**/oauth2/userinfo', route =>
      route.fulfill({json: {user: 'u1', email: 'ada@example.com', preferredUsername: 'ada'}})
    );
    await page.goto('/links');

    await page.getByRole('button', {name: 'More'}).click();
    await page.getByRole('link', {name: 'Settings'}).click();

    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('heading', {level: 1, name: 'Settings'})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375
    );
  });
});
