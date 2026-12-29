import {
  type BaselineRoute,
  defineRouteScans,
  type RouteScanExceptions,
} from '@lifekit-hq/tokens/screen';
import {expect, test} from '@playwright/test';

import {mockApiFrozen} from '../app-fixture';
import {frozenRoutes, ready, routeAt} from '../routes';
import {mockScreens, SCREENS} from '../screens-fixture';

/**
 * The one finding this app accepts, named and reasoned, and the only one.
 *
 * The Now page is the overview template with its rail: the Pace and allowance readings sit beside
 * the feed. That rail is a 320px column beside the WHOLE page body, so on a landing of several
 * screens it ends a fifth of the way down and the judge raises
 * `first-viewport-column-overflow` at 1280 (measured at 608%, 319% and 293% of the viewport
 * against a 72% rail, so it is the shape and not the fixture volume). The shape is the template's
 * to fix — a rail that holds its own height beside a long body — and that fix is tracked in
 * lifekit-common#292; the app keeps the rail the design asks for until it lands. Only 1280 raises
 * it: below xl the rail stacks under the main column, so the 390 scans never match this entry.
 *
 * `match` pins the entry to the template's own columns div: the judge's snippet is that div's
 * class list (`div.flex.flex-col.gap-cmn-section-gap.xl:flex-row.xl:items-start`, the kit's
 * `COLUMNS_CLASSES`), and `gap-cmn-section-gap.xl:flex-row` appears in it and in no markup of this
 * app's own, so the same rule raised on an app element is not excused.
 *
 * Remove this entry with the lifekit-common release that closes #292.
 */
const EXCEPTIONS: RouteScanExceptions = {
  impeccable: [
    {
      rule: 'first-viewport-column-overflow',
      routes: ['now', 'now-screen-changes'],
      match: 'gap-cmn-section-gap.xl:flex-row',
      reason:
        'The overview rail is a 320px column beside the whole page body, so it cannot fill the ' +
        'height of a multi-screen landing: template shape, fixed in lifekit-common#292.',
    },
  ],
};

// The route scan (lifekit-common docs/ROUTE-SCAN.md): every route in `routes.ts` at 390 and 1280,
// light and dark, read by the impeccable design judge and by axe-core once it has settled. The
// scheme comes from `colorScheme`; the pre-paint script writes it to `<html data-theme>`, which is
// what the judge reads, so no `schemeAttribute` is needed.
//
// One exception, above. Every other layout or contrast finding here is in a library component,
// token or page template and is fixed once in lifekit-common, never accepted app by app; a finding
// in this app's own markup is fixed in this app.
// The Now page with the screen-change pull feed filled (seeded fake data), so the design judge and
// axe read the before and after cards too. It is scanned only: the pixel baselines keep the feed
// empty, so no new baseline is needed for it.
const SCREEN_CHANGES: BaselineRoute = {
  name: 'now-screen-changes',
  url: '/fleet',
  prepare: async page => {
    await mockApiFrozen(page);
    await mockScreens(page, SCREENS);
  },
  ready: async page => {
    await ready(page, routeAt('/fleet'));
    await expect(page.getByRole('region', {name: 'Screen changes'})).toBeVisible();
  },
};

defineRouteScans(
  {test, expect},
  {routes: [...frozenRoutes(), SCREEN_CHANGES], exceptions: EXCEPTIONS}
);
