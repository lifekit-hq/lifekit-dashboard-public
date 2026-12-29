import {type BaselineRoute} from '@lifekit-hq/tokens/screen';
import {expect, type Locator, type Page} from '@playwright/test';

import {LINK_GROUPS} from '../src/app/links/links';
import {mockApiFrozen, SUMMARY} from './app-fixture';
import {PEOPLE} from './people-fixture';

/** One page of the app, as every gate that walks the routes needs it. */
export interface AppRoute {
  /** Names the route in a test title, a baseline file and a scan exception; unique in the list. */
  name: string;
  /** How it reads in a test title. */
  label: string;
  /** The path the sidebar, the tab bar or the palette reaches it by. */
  path: string;
  /**
   * What the page draws from its first data, one locator for each read it makes on load whose
   * answer shows, each absent until that answer is in (a page that reads nothing: what its view
   * draws). `ready` waits for all of them.
   */
  landed: (page: Page) => Locator[];
  /**
   * Locators that legitimately differ between two runs; masked in the pixel baselines on top of
   * the version label every route carries (`versionLabels`).
   */
  mask?: (page: Page) => unknown[];
}

/** What a read the pages share draws once its first answer is in, from the fixture's data. */
const drawn = {
  /** The summary: the first open call's question (the same words on the live and frozen clock). */
  summary: (page: Page) => page.locator('main').getByText(SUMMARY.decisions_open[0].ask.question),
  /** The allowance card's note, empty only until the first answer, whatever that answer says. */
  allowance: (page: Page) => page.getByTestId('quota-note').filter({hasText: /\S/}),
  /** Taken for you (Done without you on Calls): everything it draws from an answer has a test id. */
  taken: (page: Page) => page.locator('#fleet-taken [data-testid^="taken-"]').first(),
};

/**
 * Every page the sidebar, the tab bar and the palette reach. The redirect-only paths (`/runway`,
 * `/fleet/health`, an unknown path) land on one of these. It is the one list: the screen check, the
 * phone contract, the pixel baselines, the route scan and the pull-to-refresh checks all walk it,
 * so a route added to `app.routes.ts` is added here once and every gate picks it up.
 */
export const APP_ROUTES: AppRoute[] = [
  {
    name: 'now',
    label: 'Now',
    path: '/fleet',
    landed: page => [
      drawn.summary(page),
      drawn.allowance(page),
      // The daily numbers: the fixture publishes no rows, so the Pace card says so.
      page.getByTestId('pace-rail').getByText('No history yet.'),
      drawn.taken(page),
      page.locator('#fleet-journal [data-testid^="journal-"]').first(),
      // The screen-change feed is empty here, and an empty feed draws nothing at all.
    ],
  },
  {
    name: 'calls',
    label: 'Calls',
    path: '/decisions',
    landed: page => [drawn.summary(page), drawn.taken(page)],
  },
  {name: 'call', label: 'Call', path: '/decisions/ask-0', landed: page => [drawn.summary(page)]},
  {
    name: 'call-closed',
    label: 'Call no longer open',
    path: '/decisions/fm-vps/ask-0',
    landed: page => [page.getByText('This decision is not open any more')],
  },
  {
    name: 'overview',
    label: 'Overview',
    path: '/overview',
    // The strip is drawn from the summary, and reads "% used" only with the allowance in as well.
    landed: page => [page.getByTestId('overview-quota').filter({hasText: '% used'})],
  },
  {
    name: 'pace',
    label: 'Pace',
    path: '/pace',
    landed: page => [drawn.allowance(page), page.getByText('No fleet history yet')],
  },
  {
    name: 'links',
    label: 'Links',
    path: '/links',
    landed: page => [page.getByRole('heading', {name: LINK_GROUPS[0].title})],
  },
  {
    name: 'people',
    label: 'People',
    path: '/people',
    landed: page => [page.getByText(PEOPLE.people[0].name!)],
  },
  {
    name: 'settings',
    label: 'Settings',
    path: '/settings',
    // The push key is switched off in the fixture, so the alerts row says push is not available.
    landed: page => [page.getByText('Not available here: push is off')],
  },
  {
    name: 'more',
    label: 'More',
    path: '/more',
    // People is offered only once the rights read has answered.
    landed: page => [page.locator('main').getByText('People', {exact: true})],
  },
];

/** The route at `path`, as the list has it; a path the list does not hold is a mistake in the test. */
export const routeAt = (path: string): AppRoute => {
  const route = APP_ROUTES.find(r => r.path === path);
  if (!route) {
    throw new Error(`no route at ${path} in APP_ROUTES`);
  }
  return route;
};

/**
 * Every place the page prints the app version (`v<major>.<minor>.<patch>`: the sidebar footer on
 * every route from lg, Settings' About row, the More page's foot). It moves with every release and
 * is not part of the design, so a release-please bump must not move a pixel.
 */
const versionLabels = (page: Page): unknown[] => [page.getByText(/\bv\d+\.\d+\.\d+\b/)];

/**
 * The route's first data has landed and is drawn. A page without "Loading" is no sign of that: the
 * pages hold an unlabelled skeleton until their first summary, the Pace and allowance cards keep
 * their rows blank, and the state component says "Loading" only after a delay, so that word is
 * missing before the page has even asked.
 */
export const ready = async (page: Page, route: AppRoute): Promise<void> => {
  for (const shown of route.landed(page)) {
    await expect(shown).toBeVisible();
  }
};

/**
 * The same routes in the shape `defineScreenBaselines` and `defineRouteScans` take, on the pinned
 * clock both need: a screen judged or compared pixel by pixel must not change with the day.
 */
export const frozenRoutes = (): BaselineRoute[] =>
  APP_ROUTES.map(route => ({
    name: route.name,
    url: route.path,
    prepare: mockApiFrozen,
    ready: (page: Page) => ready(page, route),
    mask: (page: Page) => [...versionLabels(page), ...(route.mask?.(page) ?? [])],
  }));

/**
 * The Now page with a pull held open: the feed's reload never answers, so the pull indicator stays
 * on screen as it does while a refresh runs. A pull is a touch, so the desktop capture is Now as
 * it is.
 */
export const pulling = (): BaselineRoute => ({
  name: 'now-pulling',
  url: '/fleet',
  prepare: mockApiFrozen,
  ready: async (page: Page, {size}: {size: string}) => {
    await ready(page, routeAt('/fleet'));
    if (size !== 'phone') {
      return;
    }
    await page.route('**/api/fleet', () => undefined);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, dy: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{x: 195, y: 220 + dy}],
      });
    await touch('touchStart', 0);
    for (let dy = 10; dy <= 160; dy += 10) {
      await touch('touchMove', dy);
    }
    await touch('touchEnd', 160);
  },
  mask: (page: Page) => versionLabels(page),
});
