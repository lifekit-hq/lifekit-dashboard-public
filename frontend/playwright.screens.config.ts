import {screenBaselineConfig} from '@lifekit-hq/tokens/screen';
import {defineConfig, devices} from '@playwright/test';

import {e2eServer} from './e2e/serve';

// Screen baselines (lifekit-common docs/SCREEN-BASELINES.md): every route at 390 and 1280, light
// and dark, against the Linux images committed next to the spec. Run after `npm run build`.
// `screenBaselineConfig()` makes a missing or changed baseline a failure and never rewrites one
// (`updateSnapshots: 'none'`); the baselines are rendered on the CI runner by the
// **Update screen baselines** workflow, which is the only thing that may rewrite them.
// The run's own server, on a port of its own (`e2e/serve.ts`).
const server = e2eServer('screens');

export default defineConfig({
  ...screenBaselineConfig(),
  testDir: './e2e/screens',
  testMatch: '*.spec.ts',
  forbidOnly: !!process.env['CI'],
  retries: 0,
  outputDir: './e2e/screens/.output',
  reporter: [['list']],
  use: {
    ...server.use,
    serviceWorkers: 'block',
  },
  // Named, so a baseline reads `<screen>-chromium-linux.png`.
  projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}],
  webServer: server.webServer,
});
