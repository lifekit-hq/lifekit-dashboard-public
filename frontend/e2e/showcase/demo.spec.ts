import {createHash} from 'node:crypto';

import {expect, test} from '@playwright/test';

import {FIRST_QUESTION, SHOWCASE_PAGES, showPage} from './pages';

// The hosted demo (`npm run build:demo`): the production bundle with a backend that answers every
// read from the invented data and refuses every write except the appearance save. These run against the bundle served at the
// root, and again under `/lifekit-dashboard/` (`npm run test:showcase:pages`), as Pages serves it.

test.describe('demo build', () => {
  test('draws every showcase page, asking only its own origin and failing no request', async ({
    page,
    baseURL,
  }) => {
    const origin = new URL(baseURL as string).origin;
    const requested: {method: string; url: URL}[] = [];
    const failed: string[] = [];
    page.on('request', request =>
      requested.push({method: request.method(), url: new URL(request.url())})
    );
    page.on('response', response => {
      if (response.status() >= 400) {
        failed.push(`${response.status()} ${response.url()}`);
      }
    });
    for (const target of SHOWCASE_PAGES) {
      await showPage(page, target);
    }
    expect(requested.filter(r => r.url.origin !== origin).map(r => r.url.href)).toEqual([]);
    expect(requested.filter(r => r.method !== 'GET')).toEqual([]);
    // The feeds are answered inside the page; none is a request on the network.
    expect(requested.filter(r => /^\/api\/fleet/.test(r.url.pathname))).toEqual([]);
    expect(failed).toEqual([]);
  });

  test('serves a manifest the service worker can verify', async ({request}) => {
    const ngsw = (await (await request.get('ngsw.json')).json()) as {
      hashTable: Record<string, string>;
    };
    const manifest = await (await request.get('manifest.webmanifest')).body();
    const key = Object.keys(ngsw.hashTable).find(k => k.endsWith('/manifest.webmanifest'));
    expect(ngsw.hashTable[key as string]).toBe(createHash('sha1').update(manifest).digest('hex'));
  });

  test('opens the release notes from under the base path', async ({page}) => {
    await showPage(page, SHOWCASE_PAGES[0]);
    const notes = page.waitForResponse(response => response.url().includes('whats-new.json'));
    await page
      .getByRole('button', {name: /what.s new/i})
      .first()
      .click();
    expect((await notes).status()).toBe(200);
  });

  test('refuses a note and sends nothing', async ({page}) => {
    const sent: string[] = [];
    page.on('request', request => {
      if (request.method() !== 'GET') {
        sent.push(request.method());
      }
    });
    await showPage(page, SHOWCASE_PAGES[0]);
    await page
      .getByRole('button', {name: /^note$/i})
      .first()
      .click();
    await page.getByRole('textbox').fill('A note written in the demo');
    await page.getByRole('button', {name: 'Task'}).click();
    await expect(page.getByText('This is a demo on invented data. Nothing is sent.')).toBeVisible();
    expect(sent).toEqual([]);
  });

  test('changes the theme without a false "could not save" toast', async ({page}) => {
    await page.goto('settings');
    await page.getByRole('radio', {name: 'Dark'}).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByText('Could not save that change')).toHaveCount(0);
  });

  test('lists the first call with its options, the recommended one marked', async ({page}) => {
    await page.goto('decisions');
    await expect(page.locator('main').getByText(FIRST_QUESTION).first()).toBeVisible();
    await page.goto('decisions/fm-vps/ledger-rounding');
    await expect(page.getByText('Round each line item, then sum')).toBeVisible();
    await expect(page.getByText('Round only the total')).toBeVisible();
  });
});
