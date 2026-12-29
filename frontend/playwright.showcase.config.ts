import {defineConfig} from '@playwright/test';

import {e2eServer} from './e2e/serve';

// The hosted demo's checks and its screenshots: they run against `dist-demo/`, the bundle
// `npm run build:demo` writes, never against the production build. Not part of the verify gate's
// behaviour suite (its config ignores `e2e/showcase`); `npm run test:showcase` runs them.
// SHOWCASE_BASE serves the bundle under a path, as Pages serves a project page, to check a demo
// built with that base href (`npm run test:showcase:pages`).
const base = process.env['SHOWCASE_BASE'];
const server = e2eServer('showcase', undefined, {dist: 'dist-demo', base});

export default defineConfig({
  testDir: './e2e/showcase',
  testMatch: '*.spec.ts',
  forbidOnly: !!process.env['CI'],
  retries: 0,
  outputDir: './e2e/showcase/.output',
  reporter: [['list']],
  use: {...server.use, serviceWorkers: 'block'},
  webServer: server.webServer,
});
