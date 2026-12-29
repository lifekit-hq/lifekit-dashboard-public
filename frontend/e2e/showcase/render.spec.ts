import {mkdirSync} from 'node:fs';
import {join} from 'node:path';

import {SCREEN_VIEWPORTS, settleScreen} from '@lifekit-hq/tokens/screen';
import {expect, test} from '@playwright/test';

import {SHOWCASE_NOW} from '../../src/app/demo/showcase-fixture';
import {SHOWCASE_PAGES, showPage} from './pages';

// Renders the README's screens from the demo bundle into docs/screens, with no mask: what the
// page draws is what the picture holds. The clock is pinned to the fixture's instant so the ages,
// the weekly burn-down and the dates do not move with the day. `npm run showcase:screens` runs it.
// Run from frontend/ (npm run showcase:screens).
const OUT = join(process.cwd(), '..', 'docs', 'screens');

// A page that never drew compresses to a few kilobytes.
const MIN_PICTURE_BYTES = 20_000;

mkdirSync(OUT, {recursive: true});

for (const [size, options] of Object.entries(SCREEN_VIEWPORTS)) {
  for (const scheme of ['light', 'dark'] as const) {
    test.describe(`${size} ${scheme}`, () => {
      test.use({...options, colorScheme: scheme});

      for (const target of SHOWCASE_PAGES) {
        test(`${target.name}`, async ({page}) => {
          await page.clock.setFixedTime(SHOWCASE_NOW);
          await showPage(page, target);
          await settleScreen(page);
          // Animations disabled so a fading chip (pull to refresh) finishes before the shot.
          const shot = await page.screenshot({
            animations: 'disabled',
            path: join(OUT, `${target.name}-${size}-${scheme}.png`),
          });
          expect(shot.length).toBeGreaterThan(MIN_PICTURE_BYTES);
        });
      }
    });
  }
}
