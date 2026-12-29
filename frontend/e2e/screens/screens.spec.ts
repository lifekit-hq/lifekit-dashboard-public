import {defineScreenBaselines} from '@lifekit-hq/tokens/screen';
import {expect, test} from '@playwright/test';

import {frozenRoutes, pulling} from '../routes';

// The pixel baselines (lifekit-common docs/SCREEN-BASELINES.md): every route in `routes.ts` at 390
// and 1280, light and dark, compared with the Linux image in `screens.spec.ts-snapshots/`, plus
// the Now page held mid-refresh (the pull indicator, phone only in effect: a pull is a touch). A
// changed pixel fails until someone says it is meant, and the pull request that says so carries the
// screen before and after.
defineScreenBaselines({test, expect}, {routes: [...frozenRoutes(), pulling()]});
