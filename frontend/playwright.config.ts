import {defineConfig} from '@playwright/test';

import {e2eServer} from './e2e/serve';

// The behaviour suite. The pixel baselines (`playwright.screens.config.ts`) and the route scan
// (`playwright.routes.config.ts`) have configs of their own — a baseline spec replaces the
// project's launch options for its own file, and an exact comparison needs
// `updateSnapshots: 'none'` on the whole config — so this one leaves their folders alone.
// The page's fixed origin, which the service worker tests name; the run's own server answers it
// on a port of its own (`e2e/serve.ts`).
const ORIGIN_PORT = 4173;
const server = e2eServer('behaviour', ORIGIN_PORT);

export default defineConfig({
  testDir: './e2e',
  testIgnore: ['screens/**', 'routes/**', 'showcase/**'],
  reporter: 'json',
  use: {
    ...server.use,
    headless: true,
    // The full (new headless) Chromium: the headless shell never grants notification permission,
    // which the push worker test needs.
    channel: 'chromium',
    // ngsw claims the page and re-fetches /api itself, which page.route cannot see; only the
    // service worker tests turn it on.
    serviceWorkers: 'block',
  },
  webServer: server.webServer,
});
