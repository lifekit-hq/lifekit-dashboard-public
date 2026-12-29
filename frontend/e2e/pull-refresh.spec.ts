import {expect, type Page, test} from '@playwright/test';

import {mockApi} from './app-fixture';
import {ready, routeAt} from './routes';

// Pull to refresh on the tab roots (lifekit-common, `cmn-page [reload]`). The gesture is the
// shell's and engages only on a tab root that registered a reload, so a page that forgets to
// register, or a route the shell does not take for a tab root (a root that redirects to a child
// matched on its exact path), has a dead pull and no other test would notice. Each case pulls the
// top of the page down with a real touch (CDP) and expects the page's own request again.

test.use({viewport: {width: 390, height: 844}, hasTouch: true});

interface Root {
  /** What the person types or taps; `landed` is where it ends up. */
  path: string;
  landed: string;
  /** The request the page's reload makes again. */
  api: string;
  /** What else on the page the pull reads again (the allowance card, the Pace card). */
  also?: string[];
}

const ROOTS: Root[] = [
  {
    path: '/fleet',
    landed: '/fleet',
    api: '/api/fleet',
    also: ['/api/fleet/quota', '/api/fleet/metrics'],
  },
  {path: '/decisions', landed: '/decisions', api: '/api/fleet'},
  {path: '/pace', landed: '/pace', api: '/api/fleet/metrics', also: ['/api/fleet/quota']},
  {path: '/people', landed: '/people', api: '/api/people'},
  // Roots that redirect: the start URL and the old bookmarks land on a tab root.
  {path: '/', landed: '/fleet', api: '/api/fleet'},
  {path: '/fleet/health', landed: '/pace', api: '/api/fleet/metrics'},
  {path: '/runway', landed: '/pace', api: '/api/fleet/metrics'},
];

const pull = async (page: Page, distance = 160): Promise<void> => {
  const cdp = await page.context().newCDPSession(page);
  const x = 195;
  const y = 220;
  const touch = (type: string, dy: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{x, y: y + dy}],
    });
  await touch('touchStart', 0);
  for (let dy = 10; dy <= distance; dy += 10) {
    await touch('touchMove', dy);
  }
  await touch('touchEnd', distance);
};

/** The readings taken in the page by its init script and its listeners. */
interface PullReadings {
  /** The page's own reads, by path, counted where it makes them. */
  reads: Record<string, number>;
  atTouchEnd: Promise<{reads: number; engaged: boolean}>;
}

test.beforeEach(async ({page}) => {
  await mockApi(page);
  // Counted in the page as it calls fetch: a request event reaches the test some time after the
  // page's call, so a count taken from those events can hold a read made before it began, and no
  // wait on them can show that none was made.
  await page.addInitScript(() => {
    const reads: Record<string, number> = {};
    (window as unknown as PullReadings).reads = reads;
    const pageFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const {pathname} = new URL(url, location.href);
      reads[pathname] = (reads[pathname] ?? 0) + 1;
      return pageFetch(input, init);
    };
  });
});

const readsOf = (page: Page): Promise<Record<string, number>> =>
  page.evaluate(() => ({...(window as unknown as PullReadings).reads}));

for (const root of ROOTS) {
  test(`pulling ${root.path} down reloads it`, async ({page}) => {
    await page.goto(root.path);
    await expect(page).toHaveURL(new RegExp(`${root.landed}$`));
    // Every first read has landed, so each read the page makes from here is the pull's: the
    // polls that would read again are 30 s and more away, past this test's timeout.
    await ready(page, routeAt(root.landed));

    const apis = [root.api, ...(root.also ?? [])];
    const before = await readsOf(page);
    for (const api of apis) {
      expect(before[api] ?? 0, `the count never saw the first read of ${api}`).toBeGreaterThan(0);
    }
    await pull(page);
    for (const api of apis) {
      await expect
        .poll(async () => (await readsOf(page))[api] ?? 0, {
          message: `the pull never read ${api} again`,
        })
        .toBeGreaterThan(before[api]);
    }
  });
}

test('a short pull is not a refresh', async ({page}) => {
  await page.goto('/fleet');
  // The first summary has landed, so the page reads it again only on a refresh or its next poll,
  // which is 30 s away: past this test's timeout.
  await ready(page, routeAt('/fleet'));

  // The shell handles the drag in its touch listeners on <main>, cancelling each touchmove once it
  // has taken the drag as a pull, and a refresh calls fetch from its touchend listener (microtasks
  // included, which run before the next listener). Both events reach the document after <main>, so
  // what is read there already holds what the shell did with them.
  const before = await page.evaluate(() => {
    const readings = window as unknown as PullReadings;
    let engaged = false;
    document.addEventListener('touchmove', event => {
      engaged ||= event.defaultPrevented;
    });
    const summaryReads = () => readings.reads['/api/fleet'] ?? 0;
    readings.atTouchEnd = new Promise(resolve => {
      document.addEventListener('touchend', () => resolve({reads: summaryReads(), engaged}), {
        once: true,
      });
    });
    return summaryReads();
  });
  expect(before, 'the count never saw the first summary read').toBeGreaterThan(0);

  await pull(page, 30);
  const atTouchEnd = await page.evaluate(() => (window as unknown as PullReadings).atTouchEnd);
  // A drag the shell never took would read nothing at any length.
  expect(atTouchEnd.engaged, 'the shell never took the drag as a pull').toBe(true);
  expect(atTouchEnd.reads).toBe(before);
});
