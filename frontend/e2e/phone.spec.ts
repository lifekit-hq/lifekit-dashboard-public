import {expect, type Page, test} from '@playwright/test';

import stalled from '../src/app/fleet/testing/fleet-summary-stalled.json';
import {mockApi, SUMMARY} from './app-fixture';
import {APP_ROUTES, ready} from './routes';

// The dashboard's side of lifekit-common's phone contract (docs/PHONE-CONTRACT.md, "The phone
// standard"). The library's own conformance suite runs against its Storybook catalog and ships no
// app-level harness, so these checks assert the same guarantees on the built pages: content clears
// the top bar and the floating tab bar, and notices sit between the two bars, on every route at the
// common phone widths and both short and tall heights.

const WIDTHS = [320, 360, 375, 390, 393, 412, 430] as const;
const HEIGHTS = [667, 932] as const;

test.beforeEach(async ({page}) => {
  await mockApi(page);
});

/** The bottom edge of the lowest visible text in the scroller, ignoring the shell's own spacer. */
const lastTextBottom = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector('main') as HTMLElement;
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    let bottom = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) {
        continue;
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.height > 0) {
          bottom = Math.max(bottom, rect.bottom);
        }
      }
    }
    return bottom;
  });

const rect = (page: Page, selector: string) =>
  page.evaluate(sel => {
    const r = (document.querySelector(sel) as HTMLElement).getBoundingClientRect();
    return {top: r.top, bottom: r.bottom};
  }, selector);

for (const width of WIDTHS) {
  for (const height of HEIGHTS) {
    test.describe(`phone ${width}x${height}`, () => {
      test.use({viewport: {width, height}});

      for (const route of APP_ROUTES) {
        test(`${route.path} clears the top bar and the tab bar`, async ({page}) => {
          await page.goto(route.path);
          await expect(page.locator('cmn-bottom-tab-bar')).toBeVisible();
          await ready(page, route);

          // Top: the content starts below the bar, whatever its measured height.
          const topBar = await rect(page, 'cmn-top-bar');
          const first = await page.evaluate(() => {
            const el = document.querySelector('main')?.firstElementChild as HTMLElement | null;
            return el ? el.getBoundingClientRect().top : 0;
          });
          expect(first).toBeGreaterThanOrEqual(topBar.bottom - 1);

          // Bottom: scrolled to the end, the last text sits above the tab bar.
          // Polled: the landing is long, and under load the scroll can take a moment to settle.
          const tabBar = await rect(page, 'cmn-bottom-tab-bar nav');
          await expect
            .poll(async () => {
              await page.locator('main').evaluate(el => el.scrollTo(0, el.scrollHeight));
              return lastTextBottom(page);
            })
            .toBeLessThanOrEqual(tabBar.top + 1);

          // Nothing makes the page wider than the phone.
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth)
          ).toBeLessThanOrEqual(width);
        });
      }

      test('the Stalled group fits the phone with no sideways scroll', async ({page}) => {
        // The shared summary with the publisher's stalled keys added (decision 0016).
        const withStalled = {
          ...SUMMARY,
          status_page: {...SUMMARY.status_page, stalled: stalled.status_page.stalled},
        };
        await page.route('**/api/fleet', route => route.fulfill({json: withStalled}));
        await page.goto('/fleet');
        const group = page.locator('section[aria-label="Stalled"]');
        await expect(group.getByTestId('stalled-row')).toHaveCount(4);
        await group.scrollIntoViewIfNeeded();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width
        );
        expect(await group.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      });

      test('the status strip is one line of fixed height with every home on it', async ({page}) => {
        await page.goto('/fleet');
        const strip = page.getByTestId('strip');
        await expect(strip).toContainText('8 working');
        await expect(page.getByTestId('strip-home')).toHaveCount(3);

        const box = (await strip.boundingBox())!;
        expect(box.height).toBe(40);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        // The strip never wraps: its content stays inside it.
        expect(await strip.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      });

      test('every Freshness chip is one line, its reason cut rather than wrapped', async ({
        page,
      }) => {
        // Both homes invalid and stale, one with a long reason of an unknown kind.
        const long = {
          ...SUMMARY,
          homes: SUMMARY.homes.map(h =>
            h.id === 'pc'
              ? h
              : {
                  ...h,
                  valid: false,
                  generated_epoch: Math.floor(Date.now() / 1000) - 3600,
                  reason: 'ledger checksum mismatch across every in-flight backlog item: a, b, c',
                  invalidity: {kind: 'ledger_mismatch', ids: ['a', 'b', 'c']},
                }
          ),
        };
        await page.route('**/api/fleet', route => route.fulfill({json: long}));
        await page.goto('/fleet');
        const chips = page.getByTestId('freshness-chip');
        await expect(chips).toHaveCount(3);
        await expect(chips.first()).toContainText('publisher reports a problem');

        // A row of one line is no taller than its shortest text part (the dot aside).
        const rows = await chips.evaluateAll(els =>
          els.map(li => {
            const row = li.firstElementChild!;
            const text = Array.from(row.children)
              .filter(c => c.textContent?.trim())
              .map(c => c.getBoundingClientRect().height);
            return {
              oneLine: row.getBoundingClientRect().height < 1.5 * Math.min(...text),
              fits: li.getBoundingClientRect().right <= window.innerWidth,
            };
          })
        );
        expect(rows).toEqual(rows.map(() => ({oneLine: true, fits: true})));
      });

      test('the tabs are Now, Calls, Pace and More', async ({page}) => {
        await page.goto('/fleet');
        const tabs = page.locator('cmn-bottom-tab-bar nav');
        for (const name of ['Now', 'Calls', 'Pace', 'More']) {
          await expect(tabs.getByText(name, {exact: true})).toBeVisible();
        }
      });

      test('the offline notice sits below the top bar and above the tab bar', async ({
        page,
        context,
      }) => {
        await page.goto('/links');
        await expect(page.locator('cmn-bottom-tab-bar')).toBeVisible();
        await context.setOffline(true);

        const banner = page.locator('lk-offline-banner');
        await expect(banner).toBeVisible();
        const box = (await banner.boundingBox())!;
        const topBar = await rect(page, 'cmn-top-bar');
        const tabBar = await rect(page, 'cmn-bottom-tab-bar nav');
        expect(box.y).toBeGreaterThanOrEqual(topBar.bottom - 1);
        expect(box.y + box.height).toBeLessThanOrEqual(tabBar.top + 1);
      });

      test('the viewport forbids page zoom, fields are 16px and targets are 44pt', async ({
        page,
      }) => {
        await page.goto('/fleet');
        await expect(page.locator('cmn-bottom-tab-bar')).toBeVisible();
        const meta = await page.locator('meta[name=viewport]').getAttribute('content');
        expect(meta).toContain('maximum-scale=1');
        expect(meta).not.toContain('user-scalable');

        const small = await page.evaluate(() => {
          const out: string[] = [];
          for (const el of Array.from(document.querySelectorAll('input, textarea, select'))) {
            if (parseFloat(getComputedStyle(el).fontSize) < 16) {
              out.push(`field ${el.tagName}`);
            }
          }
          for (const el of Array.from(
            document.querySelectorAll('cmn-bottom-tab-bar a, cmn-bottom-tab-bar button')
          )) {
            const r = el.getBoundingClientRect();
            if (r.height < 44 || r.width < 44) {
              out.push(`tab ${el.textContent?.trim()} ${r.width}x${r.height}`);
            }
          }
          return out;
        });
        expect(small).toEqual([]);
      });
    });
  }
}
