import {expect, type Locator, type Page} from '@playwright/test';

/** The first open call of the showcase fixture, the one the Now and Calls pages lead with. */
export const FIRST_QUESTION = 'Round each line item or only the invoice total?';

export interface ShowcasePage {
  name: string;
  /** Relative to the base URL, which is the demo's base path when it is served under one. */
  path: string;
  /** What the page draws once its feeds have answered, each absent until then. */
  landed: (page: Page) => Locator[];
}

/** The pages the README shows: Now, Calls, one call, Pace and Overview. */
export const SHOWCASE_PAGES: ShowcasePage[] = [
  {
    name: 'now',
    path: 'fleet',
    landed: page => [
      page.locator('main').getByText(FIRST_QUESTION).first(),
      page.getByTestId('quota-note').filter({hasText: /\S/}),
      page.locator('#fleet-taken [data-testid^="taken-"]').first(),
    ],
  },
  {
    name: 'calls',
    path: 'decisions',
    landed: page => [
      page.locator('main').getByText(FIRST_QUESTION).first(),
      page.locator('#fleet-taken [data-testid^="taken-"]').first(),
    ],
  },
  {
    name: 'call',
    path: 'decisions/fm-vps/trail-tile-source',
    landed: page => [
      page.getByText('Which map tile source should offline mode download from?').first(),
    ],
  },
  {
    name: 'pace',
    path: 'pace',
    landed: page => [page.getByTestId('quota-note').filter({hasText: /\S/})],
  },
  {
    name: 'overview',
    path: 'overview',
    landed: page => [page.getByTestId('overview-quota').filter({hasText: '% used'})],
  },
];

export const showPage = async (page: Page, target: ShowcasePage): Promise<void> => {
  await page.goto(target.path);
  for (const shown of target.landed(page)) {
    await expect(shown).toBeVisible();
  }
};
