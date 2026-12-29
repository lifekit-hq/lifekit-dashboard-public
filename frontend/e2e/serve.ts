import {execFileSync} from 'node:child_process';

import {type PlaywrightTestConfig} from '@playwright/test';

// The one place the e2e web server is described: the three Playwright configs (behaviour, screen
// baselines, route scan) serve the same production build the same way, so a port or a timeout is
// not three numbers to keep in step.
//
// Each run starts its own server on a free port the OS hands out, never one shared between
// checkouts, and never reuses a server already running: a fixed port let two runs on one host, or
// a stale build still served there, answer for another checkout's bundle.

export const serveUrl = (port: number): string => `http://127.0.0.1:${port}`;

/**
 * A free loopback port, picked once per run of the `suite` config. The runner loads the config
 * first and keeps the port in its environment; the test workers inherit that environment when they
 * load the config again, so every process of the run agrees on it.
 */
const runPort = (suite: string): number => {
  const key = `E2E_SERVE_PORT_${suite.toUpperCase()}`;
  const picked = process.env[key];
  if (picked) {
    return Number(picked);
  }
  const free = execFileSync(
    process.execPath,
    [
      '-e',
      "const s = require('node:net').createServer().listen(0, '127.0.0.1', () => " +
        '{ process.stdout.write(String(s.address().port)); s.close(); });',
    ],
    {encoding: 'utf8'}
  );
  process.env[key] = free;
  return Number(free);
};

/**
 * The `use` options and the web server for the `suite` config: `node e2e/serve-dist.mjs` on this
 * run's own port; `npm run build` must have run first. The page is at that port, unless the suite
 * names a fixed `origin`: then the page sees `http://127.0.0.1:<origin>`, and the browser and the
 * `request` fixture reach it through the run's own server as their proxy, so nothing listening on
 * that fixed port is ever asked. Only Playwright's own clients take the proxy; a tool that fetches
 * the page's origin itself (the route scan's design judge) needs the plain run's port. `served` names another build folder to serve (the demo's) and a path to serve it under.
 */
export const e2eServer = (
  suite: string,
  origin?: number,
  served?: {dist?: string; base?: string}
): {
  use: {baseURL: string; proxy?: {server: string}};
  webServer: PlaywrightTestConfig['webServer'];
} => {
  const port = runPort(suite);
  const base = served?.base ?? '';
  const own = `${serveUrl(port)}${base}`;
  return {
    use:
      origin === undefined
        ? {baseURL: own}
        : {baseURL: serveUrl(origin), proxy: {server: serveUrl(port)}},
    webServer: {
      command: 'node e2e/serve-dist.mjs',
      url: own,
      env: {
        PORT: String(port),
        ...(served?.dist ? {DIST_DIR: served.dist} : {}),
        ...(base ? {BASE_PATH: base} : {}),
      },
      // A server already answering on this run's port is not this run's: fail rather than test it.
      reuseExistingServer: false,
      timeout: 15_000,
    },
  };
};
