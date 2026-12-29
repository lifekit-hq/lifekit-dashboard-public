/* eslint-disable @typescript-eslint/naming-convention -- the /api/fleet summary fields are snake_case */
import {type Page} from '@playwright/test';

import statusPage from '../src/app/fleet/testing/fleet-summary-status-page.json';
import {mockJournal} from './journal-fixture';
import {mockPeople} from './people-fixture';
import {FROZEN_NOW, QUOTA} from './quota-fixture';
import {runwayAt} from './runway-fixture';
import {mockScreens} from './screens-fixture';
import {mockTaken} from './taken-fixture';

/** A fake review board address (never a real one) written into the first seeded call's text. */
export const SEED_BOARD = 'https://lifekit-vps.board.example:4387/session/0123456789abcdef';

/** The first seeded call's full text: a bundle of items, each with its recommendation. */
export const SEED_DETAIL = [
  'Three items are bundled in this call:',
  '1. Rename the export job to ledger-export. Recommended: yes.',
  '2. Drop the old nightly cron. Recommended: no, keep it one more week.',
  '3. Move the backups to the new bucket. Recommended: yes.',
].join('\n');

const many = <T>(n: number, make: (i: number) => T): T[] =>
  Array.from({length: n}, (_, i) => make(i));

// Long enough that every list page scrolls on a 700px-tall phone. The epochs are relative to the
// instant the summary was published, so the fixture is built for a given "now": the live clock for
// the behaviour specs, the quota fixture's frozen instant for the pixel baselines and the route
// scan, whose screens must not change with the day they are rendered on.
const summaryAt = (nowMs: number) => ({
  generated_epoch: Math.floor(nowMs / 1000),
  valid: true,
  active_children: many(8, i => ({
    id: `w${i}`,
    state: 'working',
    repo: 'lifekit-stack',
    name: `Scout: task ${i}`,
  })),
  decisions_open: many(8, i => ({
    id: `ask-${i}`,
    summary: `Pick option ${i}`,
    // The first call names its board in the text, as a published call does: no structured field.
    ...(i === 0 ? {reason: `rec=b opts: a=First; b=Second - Look at ${SEED_BOARD} first.`} : {}),
    ask: {
      question: `Which choice number ${i} should we take?`,
      options: [
        {id: 'a', label: 'First'},
        {id: 'b', label: 'Second', recommended: true},
      ],
      free_text_allowed: true,
      // The first call bundles items: its full text lists each with its recommendation.
      ...(i === 0 ? {detail: SEED_DETAIL} : {}),
    },
  })),
  landed: many(8, i => ({id: `l${i}`, title: `Shipped thing ${i}`, pr_url: 'https://x.test/1'})),
  holds: many(8, i => ({id: `h${i}`, title: `Held thing ${i}`, restart: {kind: 'date'}})),
  queued: [
    ...many(4, i => ({id: `n${i}`, title: `Queued thing ${i}`, priority: i})),
    {id: 'dated', title: 'Weekly scout', hold_bucket: 'dated', hold_until: '2026-10-19'},
  ],
  // Three homes on the strip, the PC with state and last seen only.
  homes: [
    ...['fm-vps', 'firstmate'].map(id => ({
      id,
      published: true,
      valid: true,
      generated_epoch: Math.floor(nowMs / 1000),
    })),
    {
      id: 'pc',
      published: true,
      remote: true,
      valid: true,
      state: 'idle',
      last_seen_epoch: Math.floor(nowMs / 1000),
    },
  ],
  // Every living status page section filled, as the publisher writes it.
  status_page: statusPage.status_page,
  // The queue runway card's block, just computed.
  queue_runway: runwayAt(Math.floor(nowMs / 1000)),
});

export const SUMMARY = summaryAt(Date.now());
const FROZEN_SUMMARY = summaryAt(FROZEN_NOW);

/** Every API the pages read, mocked with the fixture data (the same for every spec that walks the routes). */
export const mockApi = async (page: Page): Promise<void> => {
  await mockApiWith(page, SUMMARY);
};

/**
 * The same mocks on a pinned clock: `Date.now()` and the summary's epochs are the one instant the
 * quota fixture is written for, so the ages, the "last seen" chips and the allowance forecast read
 * the same on every machine and on every day. Only the clock is fixed; the pages' own timers still
 * run, so a poll behaves as it does live.
 */
export const mockApiFrozen = async (page: Page): Promise<void> => {
  await page.clock.setFixedTime(FROZEN_NOW);
  await mockApiWith(page, FROZEN_SUMMARY);
};

const mockApiWith = async (page: Page, summary: unknown): Promise<void> => {
  await page.route('**/api/fleet', route => route.fulfill({json: summary}));
  await page.route('**/api/fleet/quota*', route => route.fulfill({json: QUOTA}));
  await page.route('**/api/fleet/metrics*', route =>
    route.fulfill({json: {schema: 'fleet-metrics-daily.v1', days: 36, rows: []}})
  );
  await page.route('**/api/push/key', route =>
    route.fulfill({status: 404, json: {status: 'disabled'}})
  );
  await mockScreens(page);
  await mockTaken(page);
  await mockJournal(page);
  await mockPeople(page);
  await page.route('**/oauth2/userinfo', route => route.fulfill({status: 401, body: ''}));
  await page.route('**/api/me/preferences', route =>
    route.fulfill({status: 503, json: {status: 'unavailable'}})
  );
};
