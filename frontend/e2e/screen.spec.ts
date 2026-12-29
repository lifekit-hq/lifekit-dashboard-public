import {expect, test} from '@playwright/test';
import {
  checkScreen,
  formatScreen,
  SCREEN_VIEWPORTS,
  type ScreenRuleId,
} from '@lifekit-hq/tokens/screen';

import {mockApi} from './app-fixture';
import {APP_ROUTES, ready} from './routes';

// lifekit-common's screen-composition check (docs/SCREEN-CHECK.md) over every page in `routes.ts`,
// at the phone and the desktop size, once the fixture data has settled. Every page is rooted on
// `cmn-page` (#207), so C0 and C1 are measured against the template's own columns.

interface Ignored {
  rules: ScreenRuleId[];
  reason: string;
}

// A rule skipped on a route is a design decision, not a fix: each entry carries its reason.
const IGNORE: Record<string, Ignored[]> = {
  people: [
    {
      rules: ['C9'],
      reason: 'Resend is the one labelled action a person row has; an icon alone would not say it',
    },
  ],
  settings: [
    {
      rules: ['C8'],
      reason:
        'on the desktop the section heading sits above a short control, beside a tall one in the second column',
    },
  ],
};

test.beforeEach(async ({page}) => {
  await mockApi(page);
});

for (const [size, viewport] of Object.entries(SCREEN_VIEWPORTS)) {
  test.describe(`screen ${size}`, () => {
    test.use(viewport);

    for (const route of APP_ROUTES) {
      test(`${route.label} (${route.path})`, async ({page}) => {
        await page.goto(route.path);
        await ready(page, route);
        const result = await checkScreen(page, {
          ignore: (IGNORE[route.name] ?? []).flatMap(entry => entry.rules),
        });
        expect(result.findings, formatScreen(result)).toEqual([]);
      });
    }
  });
}
