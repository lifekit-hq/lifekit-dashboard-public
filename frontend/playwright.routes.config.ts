import {defineConfig, devices} from '@playwright/test';

import {e2eServer} from './e2e/serve';

// The route scan (lifekit-common docs/ROUTE-SCAN.md): the impeccable design judge and axe-core over
// every route at 390 and 1280, light and dark, once the page has settled. Run after
// `npm run build`. The first run downloads the pinned engine into ~/.impeccable, so the job that
// runs it needs network access (and saves the download by caching that folder).
// The run's own server, on a port of its own (`e2e/serve.ts`).
const server = e2eServer('routes');

export default defineConfig({
  testDir: './e2e/routes',
  testMatch: '*.spec.ts',
  forbidOnly: !!process.env['CI'],
  retries: 0,
  outputDir: './e2e/routes/.output',
  reporter: [['list']],
  use: {
    ...server.use,
    serviceWorkers: 'block',
    ...devices['Desktop Chrome'],
  },
  webServer: server.webServer,
});
