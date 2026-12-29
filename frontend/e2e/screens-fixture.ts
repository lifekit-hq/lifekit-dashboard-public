/* eslint-disable @typescript-eslint/naming-convention -- the /api/fleet/screens fields are snake_case */
import {type Page} from '@playwright/test';

import {FROZEN_NOW} from './quota-fixture';

const NOW = FROZEN_NOW / 1000;

/** Nothing to look at: the endpoint answers 200 with an empty list and the section is not drawn. */
export const SCREENS_EMPTY = {schema: 'fleet-screens.v1', status: 'empty', items: []};

const screen = (name: string, status: 'changed' | 'added' | 'removed' = 'changed') => ({
  name,
  status,
  before: status === 'added' ? null : `before-${name}.png`,
  after: status === 'removed' ? null : `after-${name}.png`,
});

/** Seeded fake data: one pull request with three screens (a changed pair, a new one) and one with one. */
export const SCREENS = {
  schema: 'fleet-screens.v1',
  status: 'ok',
  items: [
    {
      id: 'demo-app-41',
      home_id: 'fm-vps',
      repo: 'demo-app',
      pr: 41,
      title: 'Tighten the list spacing',
      url: 'https://github.com/example-org/demo-app/pull/41',
      ts: NOW - 20 * 60,
      screens: [
        screen('list-phone-light'),
        screen('list-desktop-dark'),
        screen('detail-phone-light', 'added'),
      ],
    },
    {
      id: 'demo-app-39',
      home_id: 'firstmate',
      repo: 'demo-app',
      pr: 39,
      title: 'Rename the settings heading',
      url: 'https://github.com/example-org/demo-app/pull/39',
      ts: NOW - 3 * 3600,
      screens: [screen('settings-phone-dark')],
    },
  ],
};

/** A 1x1 PNG: the image routes of the seeded items answer with it (no real screenshot is used). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

/** Answers the screen-change feed (empty unless a list is given) and its images. */
export const mockScreens = async (page: Page, body: object = SCREENS_EMPTY): Promise<void> => {
  await page.route('**/api/fleet/screens', route => route.fulfill({json: body}));
  await page.route('**/api/fleet/screens/*/*', route =>
    route.fulfill({status: 200, contentType: 'image/png', body: PNG})
  );
};
