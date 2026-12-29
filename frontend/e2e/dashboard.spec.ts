/* eslint-disable @typescript-eslint/naming-convention -- the /api/fleet summary fields are snake_case */
import {expect, test} from '@playwright/test';

import items from '../src/app/fleet/testing/fleet-summary-items.json';
import statusPage from '../src/app/fleet/testing/fleet-summary-status-page.json';
import {LINK_GROUPS} from '../src/app/links/links';
import {mockApi, mockApiFrozen, SEED_BOARD, SEED_DETAIL} from './app-fixture';
import {JOURNAL, JOURNAL_EMPTY, mockJournal} from './journal-fixture';
import {QUOTA, QUOTA_EMPTY} from './quota-fixture';
import {runwayAt} from './runway-fixture';
import {mockScreens, SCREENS} from './screens-fixture';
import {mockTaken, TAKEN, TAKEN_EMPTY} from './taken-fixture';

// No backend runs here: the endpoints the page reads are answered per test.
test.beforeEach(async ({page}) => {
  await page.route('**/api/fleet', route =>
    route.fulfill({status: 404, json: {status: 'missing'}})
  );
  await page.route('**/api/fleet/quota*', route => route.fulfill({json: QUOTA_EMPTY}));
  await mockScreens(page);
  await mockTaken(page);
  await mockJournal(page);
  await page.route('**/oauth2/userinfo', route => route.fulfill({status: 401, body: ''}));
  await page.route('**/api/me/preferences', route =>
    route.fulfill({status: 503, json: {status: 'unavailable'}})
  );
});

test('the built page lists every link group and link', async ({page}) => {
  await page.goto('/links');

  await expect(page.getByRole('heading', {level: 1, name: 'Links'})).toBeVisible();
  for (const group of LINK_GROUPS) {
    const section = page.getByRole('region', {name: group.title});
    await expect(section).toBeVisible();
    for (const link of group.links) {
      await expect(section.locator(`a[href="${link.href}"]`)).toHaveCount(1);
    }
  }
});

test('an old deep link still lands on a page', async ({page}) => {
  // The former state views (/inbox, /problems, /infra, /box) are gone; the SPA fallback serves
  // the app for any path and the router sends unknown ones to Now.
  await page.goto('/inbox');

  await expect(page).toHaveURL(/\/fleet$/);
  await expect(page.getByRole('heading', {level: 1, name: 'Now'})).toBeVisible();
});

test('the build ships a manifest, its icons and the push worker as JavaScript', async ({
  request,
}) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({id: '/', display: 'standalone', scope: '/'});
  expect(manifest.icons.map((i: {purpose: string}) => i.purpose)).toContain('maskable');
  for (const icon of manifest.icons as {src: string}[]) {
    expect((await request.get(icon.src)).ok()).toBe(true);
  }

  // The page's own favicon links must resolve to images, not the SPA fallback.
  for (const path of ['/favicon.svg', '/favicon.ico', '/apple-touch-icon.png']) {
    const res = await request.get(path);
    expect(res.ok()).toBe(true);
    expect(res.headers()['content-type']).toMatch(/^image\//);
  }

  // Not the SPA fallback page: the service worker step imports this script.
  const push = await request.get('/push-sw.js');
  expect(push.ok()).toBe(true);
  expect(push.headers()['content-type']).toMatch(/javascript/);
});

const SIGNED_IN = {user: 'u1', email: 'ada@example.com', preferredUsername: 'Ada Lovelace'};

test('the account menu shows the signed-in user and signs out, at desktop width', async ({
  page,
}) => {
  await page.route('**/oauth2/userinfo', route => route.fulfill({json: SIGNED_IN}));
  await page.route('**/oauth2/sign_out**', route =>
    route.fulfill({status: 200, body: 'signed out'})
  );
  await page.goto('/links');

  await page.getByRole('button', {name: 'Account menu'}).click();
  await expect(page.getByText('ada@example.com')).toBeVisible();
  await expect(page.getByRole('menuitem', {name: 'Settings'})).toBeVisible();

  const signOut = page.waitForRequest(/\/oauth2\/sign_out\?rd=/);
  await page.getByRole('menuitem', {name: 'Sign out'}).click();
  await signOut;
});

test('on a phone the account lives on the More tab, which lists Settings and Sign out', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({width: 375, height: 700});
  await page.route('**/oauth2/userinfo', route => route.fulfill({json: SIGNED_IN}));
  await page.route('**/oauth2/sign_out**', route =>
    route.fulfill({status: 200, body: 'signed out'})
  );
  await page.goto('/links');
  await expect(page.getByRole('button', {name: 'Account menu'})).toHaveCount(0);

  await page.getByRole('button', {name: 'More'}).click();

  await expect(page).toHaveURL(/\/more$/);
  await expect(page.getByRole('heading', {level: 1, name: 'More'})).toBeVisible();
  await expect(page.getByText('ada@example.com')).toBeVisible();
  await expect(page.getByRole('link', {name: 'Settings'})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({path: testInfo.outputPath('phone-more.png')});

  const signOut = page.waitForRequest(/\/oauth2\/sign_out\?rd=/);
  await page.getByRole('button', {name: 'Sign out'}).click();
  await signOut;
});

test('Settings holds the push switch, which is not on the landing', async ({page}) => {
  await page.route('**/api/push/key', route =>
    route.fulfill({status: 404, json: {status: 'disabled'}})
  );
  await page.goto('/fleet');
  await expect(page.getByRole('heading', {level: 1, name: 'Now'})).toBeVisible();
  await expect(page.getByRole('switch')).toHaveCount(0);

  await page.goto('/settings');
  const notifications = page.locator('cmn-settings-section', {hasText: 'Notifications'});
  await expect(notifications.getByRole('switch', {name: 'Fleet alerts'})).toBeVisible();
});

test('the Note dialog posts a task to the relay and shows the receipt', async ({page}) => {
  await page.route('**/api/relay/note', route =>
    route.fulfill({json: {status: 'saved', id: 'n1', outcome: 'created'}})
  );
  await page.goto('/fleet');

  await page.getByRole('button', {name: 'Note'}).click();
  await page.getByRole('textbox', {name: 'Note for the fleet inbox'}).fill('rotate the keys');
  const post = page.waitForRequest('**/api/relay/note');
  await page.getByRole('button', {name: 'Task'}).click();

  expect((await post).postDataJSON()).toEqual({kind: 'task', text: 'rotate the keys'});
  await expect(page.getByRole('status')).toHaveText('Saved as note n1.');
});

const SUMMARY = {
  generated_epoch: Math.floor(Date.now() / 1000),
  valid: true,
  active_children: [
    {id: 'scout-a', state: 'working', repo: 'lifekit-stack', name: 'Scout: edge IdP'},
  ],
  decisions_open: [
    {
      id: 'export-format',
      summary: 'Pick the export format',
      project: 'finance-sentry',
      board_url: 'http://board.example/session/1',
      ask: {
        question: 'Which export format should the ledger use?',
        options: [
          {id: 'csv', label: 'CSV'},
          {id: 'json', label: 'JSON', recommended: true},
        ],
        free_text_allowed: true,
      },
    },
    {id: 'second-call', summary: 'Pick the logo'},
  ],
  landed: [{id: 'l1', title: 'Shipped thing', pr_url: 'https://github.com/x/y/pull/1'}],
  holds: [{id: 'h1', title: 'Held thing', restart: {kind: 'date'}}],
  queued: [{id: 'q1', title: 'Weekly scout', hold_bucket: 'dated', hold_until: '2026-10-19'}],
};

for (const [name, width] of [
  ['phone', 375],
  ['desktop', 1440],
] as const) {
  test(`the landing fits without sideways scroll at ${name} width`, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    await page.route('**/api/fleet', route => route.fulfill({json: SUMMARY}));
    await page.goto('/fleet');

    await expect(page.getByRole('region', {name: 'Needs you'})).toContainText(
      'Which export format should the ledger use?'
    );
    await expect(page.getByRole('region', {name: 'Now'})).toContainText('Edge IdP');
    await expect(page.getByRole('region', {name: 'Delivered', exact: true})).toContainText(
      'Shipped thing'
    );
    await expect(page.getByRole('region', {name: 'Next'})).toContainText('Weekly scout');
    await expect(page.getByRole('region', {name: 'Needs you'})).toContainText('Pick the logo');
    await expect(page.getByRole('region', {name: 'Needs you'})).not.toContainText('Weekly scout');
    await expect(page.getByTestId('strip')).toContainText('1 working');
    await expect(page.getByTestId('strip')).toContainText('2 need you');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width
    );
  });

  // Intent: the answer relay is retired; a call is read here and answered elsewhere.
  test(`the decision page shows the call read-only at ${name} width`, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    await page.route('**/api/fleet', route => route.fulfill({json: SUMMARY}));
    await page.goto('/decisions/export-format');

    const options = page.getByRole('list', {name: 'Options'});
    await expect(options.getByRole('listitem')).toHaveCount(2);
    await expect(options.getByText('Recommended')).toBeVisible();
    await expect(page.getByTestId('answer-elsewhere')).toContainText(
      'This page does not send answers, so answer this call'
    );
    await expect(page.locator('lkd-ask-card').getByRole('textbox')).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Send answer'})).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width
    );
  });
}

test('the decisions list is one row per call, and a gone decision offers the open calls', async ({
  page,
}) => {
  await page.route('**/api/fleet', route => route.fulfill({json: SUMMARY}));
  await page.goto('/decisions');
  await expect(page.getByTestId('ask-row')).toHaveCount(2);
  await expect(page.locator('a[href="/decisions/export-format"]')).toHaveCount(1);

  await page.goto('/decisions/gone');
  await expect(page.getByText('This decision is not open any more')).toBeVisible();
  await page.getByRole('button', {name: 'See open calls'}).click();
  await expect(page).toHaveURL(/\/decisions$/);
  await expect(page.getByTestId('ask-row')).toHaveCount(2);
});

test('the calls page shows the week measures strip and the done-without-you register', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/decisions');

  const strip = page.locator('#calls-measures');
  await expect(strip.getByTestId('measures-headline')).toHaveText(
    /Reached you this week\s*7 \/ 10\s*·\s*took the recommendation\s*3 of 4\s*·\s*reversed\s*1/
  );
  await expect(strip.getByTestId('measures-origin')).toHaveCount(3);
  await expect(strip.getByTestId('measures-target')).toContainText('under 10 calls a week');
  await expect(page.locator('#fleet-taken')).toContainText('Done without you');
});

// The audit's Calls finding (2026-11-07): the queue was eight full forms of about 800px each. A
// call is now one row that pushes its own page.
test.describe('calls on a phone at 390px', () => {
  test.use({viewport: {width: 390, height: 844}});

  test('eight calls are eight one-line rows that all sit on the first screen', async ({page}) => {
    await mockApi(page);
    await page.goto('/decisions');

    const rows = page.getByTestId('ask-row');
    await expect(rows).toHaveCount(8);
    const boxes = await rows.evaluateAll(els =>
      els.map(el => {
        const r = el.getBoundingClientRect();
        return {height: r.height, bottom: r.bottom};
      })
    );
    const tabBar = (await page.locator('cmn-bottom-tab-bar nav').boundingBox())!;
    for (const box of boxes) {
      // A row is a touch target (44px at least) and a line or two, not a form of 800px.
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeLessThanOrEqual(72);
    }
    // The whole queue is readable without scrolling.
    expect(boxes[7].bottom).toBeLessThanOrEqual(tabBar.y);
    // One line: the question is cut with an ellipsis, never wrapped.
    expect(
      await rows
        .first()
        .locator('cmn-list-item-row .truncate')
        .first()
        .evaluate(el => el.scrollWidth >= el.clientWidth)
    ).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390
    );
  });

  test('Now lists its calls the same way', async ({page}) => {
    await mockApi(page);
    await page.goto('/fleet');

    const needs = page.getByRole('region', {name: 'Needs you'});
    await expect(needs.getByTestId('ask-row')).toHaveCount(8);
    await expect(needs.getByTestId('ask-verb').first()).toHaveText('Review');
  });

  test('a row opens the call and back returns to the list', async ({page}) => {
    await mockApi(page);
    await page.goto('/decisions');

    await page.getByTestId('ask-row').nth(2).click();
    await expect(page).toHaveURL(/\/decisions\/ask-2$/);
    await expect(page.getByText('Which choice number 2 should we take?')).toBeVisible();
    await expect(page.getByTestId('answer-elsewhere')).toBeVisible();

    await page.goBack();
    await expect(page.getByTestId('ask-row')).toHaveCount(8);
  });
});

// The publisher's merged summary: both homes, each item tagged with its home, ids reused across
// homes on purpose, and the main home published as incomplete.
const TWO_HOMES = {
  generated_epoch: Math.floor(Date.now() / 1000),
  valid: false,
  homes: [
    {id: 'fm-vps', published: true, valid: true},
    {id: 'firstmate', published: true, valid: false},
  ],
  active_children: [
    {id: 't1', home_id: 'fm-vps', state: 'working', repo: 'lifekit-stack', name: 'Ship: edge IdP'},
    {
      id: 't1',
      home_id: 'firstmate',
      state: 'working',
      repo: 'finance-sentry',
      name: 'Scout: ledger',
    },
  ],
  decisions_open: [
    {...SUMMARY.decisions_open[0], home_id: 'fm-vps'},
    {
      id: 'export-format',
      home_id: 'firstmate',
      summary: 'Pick the report format',
      board_url: 'http://board.example/session/2',
      ask: {
        question: 'Which format should the weekly report use?',
        options: [{id: 'md', label: 'Markdown', recommended: true}],
      },
    },
  ],
  landed: [],
  holds: [
    {id: 'h1', home_id: 'fm-vps', title: 'Held on vps', restart: {kind: 'date'}},
    {id: 'h1', home_id: 'firstmate', title: 'Held on main', restart: {kind: 'date'}},
  ],
};

test('the landing shows both homes, labelled, and names the incomplete one', async ({page}) => {
  await page.route('**/api/fleet', route => route.fulfill({json: TWO_HOMES}));
  await page.goto('/fleet');

  const needsYou = page.getByRole('region', {name: 'Needs you'});
  await expect(needsYou).toContainText('Which export format should the ledger use?');
  await expect(needsYou).toContainText('Which format should the weekly report use?');
  const working = page.getByRole('region', {name: 'Now'});
  await expect(working).toContainText('vps · lifekit-stack');
  await expect(working).toContainText('main · finance-sentry');
  const later = page.getByRole('region', {name: 'Parked'});
  await later.getByRole('button', {name: /Parked/}).click();
  await expect(later).toContainText('Held on vps · vps');
  await expect(later).toContainText('Held on main · main');
  await expect(page.getByTestId('health')).toContainText('The main home is incomplete');
  await expect(page.getByTestId('strip-home')).toHaveCount(2);
  // The incomplete main home is drawn by its state and marked, never off.
  await expect(page.getByTestId('strip-incomplete')).toHaveCount(1);
  await expect(page.getByTestId('strip-home').filter({hasText: 'main'})).not.toContainText('off');
  // Each home's call is a row to its own page.
  await expect(needsYou.getByTestId('ask-row')).toHaveCount(2);
  await expect(needsYou.locator('a[href="/decisions/fm-vps/export-format"]')).toHaveCount(1);
  await needsYou.locator('a[href="/decisions/firstmate/export-format"]').click();
  await expect(page.getByText('Which format should the weekly report use?')).toBeVisible();
  await expect(page.getByTestId('answer-elsewhere')).toBeVisible();
});

// The publisher's summary with the living status page (fleet-status-page.v1), moved to now so the
// freshness chips read as they would live.
function livingSummary(): typeof statusPage {
  const shift = Math.floor(Date.now() / 1000) - statusPage.generated_epoch;
  return {
    ...statusPage,
    generated_epoch: statusPage.generated_epoch + shift,
    active_children: statusPage.active_children.map(c => ({
      ...c,
      since_epoch: c.since_epoch + shift,
    })),
    homes: statusPage.homes.map(h => ({
      ...h,
      ...(h.generated_epoch ? {generated_epoch: h.generated_epoch + shift} : {}),
      ...(h.last_seen_epoch ? {last_seen_epoch: h.last_seen_epoch + shift} : {}),
    })),
    scheduled: statusPage.scheduled.map(s => ({
      ...s,
      next_run_epoch: s.next_run_epoch + shift,
      last_run_epoch: s.last_run_epoch + shift,
    })),
  };
}

test('the landing is the living status page, in its order', async ({page}, testInfo) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.route('**/api/fleet', route => route.fulfill({json: livingSummary()}));
  await page.goto('/fleet');

  const main = page.locator('main');
  await expect(main.getByRole('region', {name: 'Freshness'})).toBeVisible();
  const order = await main
    .locator('section[aria-label]')
    .evaluateAll(els => els.map(e => e.getAttribute('aria-label')));
  expect(order.slice(0, 16)).toEqual([
    'This week',
    'Freshness',
    'Needs you',
    'Now',
    'Queue runway',
    'Projects',
    'Next',
    'Delivered',
    'Decisions delivered',
    'Taken for you',
    'Parked',
    'Queues',
    'Scheduled',
    'Daily journal',
    'Intake',
    'How it works',
  ]);

  const chips = page.getByTestId('freshness-chip');
  await expect(chips).toHaveCount(3);
  await expect(chips.nth(1)).toContainText('invalid, stale');
  await expect(chips.nth(1)).toContainText('started work with no worker record');
  await expect(chips.nth(1)).not.toContainText('records-review-exec');
  await chips.nth(1).getByTestId('freshness-reason').click();
  await expect(chips.nth(1).getByTestId('freshness-detail')).toContainText('records-review-exec');
  await expect(chips.nth(2)).toContainText('pc');
  await expect(page.getByTestId('strip-home')).toHaveCount(3);

  await expect(page.getByRole('region', {name: 'Capacity'})).toHaveCount(0);
  await expect(page.getByRole('link', {name: 'Box at a glance'})).toHaveAttribute(
    'href',
    'https://grafana.lifekit.example/d/lifekit-box'
  );
  const projects = page.getByRole('region', {name: 'Projects'});
  await expect(projects.getByTestId('project-row')).toHaveCount(4);
  await expect(projects).toContainText('no project');
  await expect(projects.getByRole('link', {name: 'Plan', exact: true})).toHaveCount(2);
  await expect(page.getByTestId('queue-line')).toContainText(
    '3 queued · 3 held (1 held item is a call above)'
  );
  await expect(page.getByRole('region', {name: 'Next'})).toContainText('About a day');
  await expect(page.getByTestId('intake-counts')).toContainText('2 waiting · 1 running · 5 done');
  await expect(page.getByRole('region', {name: 'How it works'}).getByRole('link')).toHaveCount(1);
  const queues = page.getByRole('region', {name: 'Queues'});
  await expect(queues.getByTestId('pipeline-stage')).toHaveCount(6);
  await expect(queues.getByTestId('pipeline-reason')).toContainText('unrouted');
  await expect(page.getByTestId('unavailable')).toHaveCount(0);

  const parked = page.getByRole('region', {name: 'Parked'});
  await parked.getByRole('button', {name: /Parked/}).click();
  await expect(parked).toContainText('Waiting on someone outside');
  await expect(parked).toContainText('When the sheet API key is issued');

  // The layout scrolls inside main, so a tall window shows the whole landing.
  await page.setViewportSize({width: 1440, height: 2400});
  await page.screenshot({path: testInfo.outputPath('landing.png')});
});

test('the Queue runway card reads the publisher block and refreshes with the fleet data', async ({
  page,
}) => {
  await page.clock.install();
  const nowSec = Math.floor(Date.now() / 1000);
  // The first read is the reference block; every later poll the same block a little further on.
  let block: object = runwayAt(nowSec);
  await page.route('**/api/fleet', route =>
    route.fulfill({json: {...livingSummary(), queue_runway: block}})
  );
  await page.goto('/fleet');

  const card = page.getByRole('region', {name: 'Queue runway'});
  await expect(card.getByTestId('runway-balance')).toContainText('31');
  await expect(card.getByTestId('runway-balance')).toContainText('items carried into next week');
  await expect(card.getByTestId('runway-clear-by')).not.toContainText('unknown');
  await expect(card.getByTestId('runway-w')).toHaveText('W 110');
  await expect(card.getByTestId('runway-c')).toHaveText('C 79');
  await expect(card.getByTestId('runway-host-steps')).toContainText(
    '28 host steps waiting for hands'
  );
  await expect(card.getByTestId('runway-computed')).toHaveText('Computed 2m ago');

  // The next fleet poll (30 s) brings a new block: the card follows it without a reload.
  block = {...runwayAt(nowSec), balance: 12.2, capacity: 122.2};
  await page.clock.runFor(30_000);
  await expect(card.getByTestId('runway-balance')).toContainText('+12');
  await expect(card.getByTestId('runway-balance')).toContainText('merges of quota to spare');
  await expect(card.getByTestId('runway-c')).toHaveText('C 122');
});

test('the Queue runway card shows unknown values as unknown and says a stale block is stale', async ({
  page,
}) => {
  const nowSec = Math.floor(Date.now() / 1000);
  const reason = 'the quota history is unreadable';
  const stale = {
    ...runwayAt(nowSec),
    computed_epoch: nowSec - 3600,
    yield_per_percent: null,
    capacity: null,
    balance: null,
    clear_by_epoch: null,
    clear_by_state: 'unknown',
    unknown: {yield_per_percent: reason, capacity: reason, balance: reason, clear_by_epoch: reason},
  };
  await page.route('**/api/fleet', route =>
    route.fulfill({json: {...livingSummary(), queue_runway: stale}})
  );
  await page.goto('/fleet');

  const card = page.getByRole('region', {name: 'Queue runway'});
  await expect(card.getByTestId('runway-balance')).toContainText('unknown');
  await expect(card.getByTestId('runway-clear-by')).toContainText('unknown');
  await expect(card.getByTestId('runway-c')).toHaveText('C unknown');
  await expect(card.getByTestId('runway-w')).toHaveText('W 110');
  await expect(card.getByTestId('runway-reason')).toHaveText(`Unknown: ${reason}`);
  await expect(card.getByTestId('runway-computed')).toHaveText(
    'Stale: computed 1h ago, older than the 15-minute refresh window'
  );

  // No block at all: every figure is unknown, never 0.
  await page.unroute('**/api/fleet');
  await page.route('**/api/fleet', route =>
    route.fulfill({json: {...livingSummary(), queue_runway: null}})
  );
  await page.reload();
  await expect(card.getByTestId('runway-balance')).toContainText('unknown');
  await expect(card.getByTestId('runway-host-steps')).toContainText('unknown');
  await expect(card.getByTestId('runway-reason')).toHaveText(
    'Unknown: the fleet publisher has not published the queue runway'
  );
});

test('the open items list by owner, and an unread source says it was not read', async ({page}) => {
  const living = livingSummary();
  await page.route('**/api/fleet', route =>
    route.fulfill({json: {...living, status_page: {...living.status_page, ...items.status_page}}})
  );
  await page.goto('/fleet');

  const open = page.getByRole('region', {name: 'Open items'});
  await expect(open.getByTestId('item-group')).toHaveCount(3);
  await expect(open.getByTestId('item-row')).toHaveCount(4);
  await expect(open.getByTestId('item-row').first()).toContainText('finance-db');
  await expect(open.getByTestId('item-source-unread')).toHaveText(
    'needs you not read: needs-you ledger missing'
  );

  // Nothing stalled was found, but two sources were not read: the panel says so, never "nothing".
  const stalled = page.getByRole('region', {name: 'Stalled'});
  await expect(stalled.getByTestId('stalled-row')).toHaveCount(0);
  await expect(stalled.getByTestId('stalled-source-unread')).toHaveText([
    'a2a not read: no relay or session records reachable',
    'scout not read: FLEET_SCOUT_STATE is not set',
  ]);
});

test('without a status page each new section says it is unavailable', async ({page}) => {
  await page.route('**/api/fleet', route =>
    route.fulfill({json: {...livingSummary(), status_page: null}})
  );
  await page.goto('/fleet');

  for (const name of ['Projects', 'Next', 'Intake', 'How it works']) {
    await expect(page.getByRole('region', {name}).getByTestId('unavailable')).toHaveText(
      'Unavailable: the fleet publisher has not published the status page.'
    );
  }
  await expect(page.getByTestId('freshness-chip')).toHaveCount(3);
});

test('This week is the first thing on the home at phone width, the silent goal a 0', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await mockApi(page);
  await page.goto('/');

  await expect(page).toHaveURL(/\/fleet$/);
  const week = page.getByRole('region', {name: 'This week'});
  await expect(week.getByTestId('week-goal')).toHaveCount(3);
  const first = await page.locator('main section[aria-label]').first().getAttribute('aria-label');
  expect(first).toBe('This week');
  const box = await week.boundingBox();
  expect(box?.y ?? Infinity).toBeLessThan(200);
  await expect(week.getByTestId('week-goal-name')).toHaveText([
    'Focus area',
    'Finance',
    'Basket',
  ]);
  await expect(week.getByTestId('week-goal-count')).toHaveText(['2', '1', '0']);
  await expect(week.getByRole('link', {name: /review sessions/})).toHaveAttribute(
    'href',
    'https://github.com/example-owner/focus-area/issues/41'
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('without goal_outcomes This week says so in one line, never a blank', async ({page}) => {
  const living = livingSummary();
  const withoutGoals: Record<string, unknown> = {...living.status_page};
  delete withoutGoals['goal_outcomes'];
  await page.route('**/api/fleet', route =>
    route.fulfill({json: {...living, status_page: withoutGoals}})
  );
  await page.goto('/fleet');

  await expect(
    page.getByRole('region', {name: 'This week'}).getByTestId('week-missing')
  ).toHaveText('The publisher has not published goal outcomes yet.');
});

for (const [name, size] of [
  ['phone', {width: 390, height: 844}],
  ['desktop', {width: 1280, height: 800}],
] as const) {
  test(`a call that names its board has an Open board button and a whole link, at ${name} width`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await mockApi(page);
    await page.goto('/decisions/ask-0');

    const card = page.getByRole('article');
    const button = card.getByRole('button', {name: 'Open board'});
    await expect(button).toBeVisible();
    // The title sits on the library button's host element, so the whole button shows it on hover.
    await expect(card.locator('cmn-button[title]')).toHaveAttribute('title', SEED_BOARD);
    const link = card.getByRole('link', {name: SEED_BOARD});
    await expect(link).toHaveAttribute('href', SEED_BOARD);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      size.width
    );

    const popup = page.waitForEvent('popup');
    await page.context().route(SEED_BOARD, route => route.fulfill({body: 'board'}));
    await button.click();
    expect((await popup).url()).toBe(SEED_BOARD);
  });
}

test('a call with no address has no Open board button', async ({page}) => {
  await mockApi(page);
  await page.goto('/decisions/ask-1');

  await expect(page.getByTestId('answer-elsewhere')).toContainText('where it was asked');
  await expect(page.getByRole('button', {name: 'Open board'})).toHaveCount(0);
  // Neither ask.detail nor ask.link: the card is as it was.
  await expect(page.getByTestId('ask-detail')).toHaveCount(0);
  await expect(page.getByTestId('ask-link')).toHaveCount(0);
});

test('a bundled call shows each item above the options at phone width', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await mockApi(page);
  await page.goto('/decisions/ask-0');

  const detail = page.getByRole('region', {name: 'The call in full'});
  await expect(detail).toBeVisible();
  // Line breaks kept: each item reads on its own line.
  expect(await detail.innerText()).toBe(SEED_DETAIL);
  const box = (await detail.boundingBox())!;
  const options = (await page.getByRole('list', {name: 'Options'}).boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(options.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('a long call text scrolls in its own box, so the options stay in reach on a phone', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await mockApi(page);
  const detail = Array.from(
    {length: 60},
    (_, i) =>
      `${i + 1}. Bundled item ${i + 1}, a-very-long-unbroken-name-${'x'.repeat(60)}. Recommended: yes.`
  ).join('\n');
  await page.route('**/api/fleet', route =>
    route.fulfill({
      json: {
        generated_epoch: Math.floor(Date.now() / 1000),
        valid: true,
        decisions_open: [
          {
            id: 'bundle',
            summary: 'Weekly bundle',
            ask: {
              question: 'Which of these go ahead?',
              detail,
              options: [
                {id: 'all', label: 'All as recommended', recommended: true},
                {id: 'none', label: 'None this week'},
              ],
              free_text_allowed: true,
            },
          },
        ],
      },
    })
  );
  await page.goto('/decisions/bundle');

  const region = page.getByRole('region', {name: 'The call in full'});
  await expect(region).toBeVisible();
  const sizes = await region.evaluate(el => ({
    client: el.clientHeight,
    scroll: el.scrollHeight,
    view: window.innerHeight,
  }));
  expect(sizes.scroll).toBeGreaterThan(sizes.client);
  expect(sizes.client).toBeLessThanOrEqual(sizes.view * 0.4 + 1);
  // The last item is there, by scrolling the box itself.
  await region.evaluate(el => el.scrollTo(0, el.scrollHeight));
  await expect(region.getByText('60. Bundled item 60', {exact: false})).toBeInViewport();

  const option = page.getByTestId('ask-options').getByText('All as recommended');
  await option.scrollIntoViewIfNeeded();
  await expect(option).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('a call whose ask carries its own link shows it as a link', async ({page}) => {
  await mockApi(page);
  const link = 'https://lifekit-vps.board.example:4387/session/fedcba9876543210';
  await page.route('**/api/fleet', route =>
    route.fulfill({
      json: {
        generated_epoch: Math.floor(Date.now() / 1000),
        valid: true,
        decisions_open: [
          {
            id: 'linked',
            summary: 'Linked call',
            board_url: SEED_BOARD,
            ask: {question: 'Go ahead?', link, options: [{id: 'y', label: 'Yes'}]},
          },
        ],
      },
    })
  );
  await page.goto('/decisions/linked');

  const anchor = page.getByTestId('ask-link').getByRole('link', {name: link});
  await expect(anchor).toHaveAttribute('href', link);
  await expect(anchor).toHaveAttribute('target', '_blank');
  await expect(anchor).toHaveAttribute('rel', /noopener/);
  await expect(page.locator('cmn-button[title]')).toHaveAttribute('title', SEED_BOARD);
});

test('a call whose only address is its ask link shows that address as a link too', async ({
  page,
}) => {
  await mockApi(page);
  const link = 'https://lifekit-vps.board.example:4387/session/0011223344556677';
  await page.route('**/api/fleet', route =>
    route.fulfill({
      json: {
        generated_epoch: Math.floor(Date.now() / 1000),
        valid: true,
        decisions_open: [
          {
            id: 'linked',
            summary: 'Linked call',
            ask: {question: 'Go ahead?', link, options: [{id: 'y', label: 'Yes'}]},
          },
        ],
      },
    })
  );
  await page.goto('/decisions/linked');

  const anchor = page.getByTestId('ask-link').getByRole('link', {name: link});
  await expect(anchor).toBeVisible();
  await expect(anchor).toHaveAttribute('href', link);
  await expect(anchor).toHaveAttribute('target', '_blank');
  await expect(anchor).toHaveAttribute('rel', /noopener/);
  await expect(page.locator('cmn-button[title]')).toHaveAttribute('title', link);
});

test.describe('service worker', () => {
  test.use({serviceWorkers: 'allow'});

  test('the service worker registers and precaches only the app shell', async ({page}) => {
    await page.goto('/fleet');

    // Registered, and active once install finishes (the page itself is not controlled until a reload).
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    expect(scope).toBe('http://127.0.0.1:4173/');

    // ngsw fills its cache on the first request it handles, so reload under the active worker.
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

    const readCache = (): Promise<string[]> =>
      page.evaluate(async () => {
        const urls: string[] = [];
        for (const name of await caches.keys()) {
          for (const request of await (await caches.open(name)).keys()) {
            urls.push(new URL(request.url).pathname);
          }
        }
        return urls;
      });
    await expect.poll(readCache).toContain('/index.html');
    const cached = await readCache();
    expect(cached).toContain('/index.html');
    expect(cached.some(url => /^\/main-.*\.js$/.test(url))).toBe(true);
    // No fleet, account or other server data is ever stored on the device.
    expect(cached.filter(url => /^\/(api|oauth2|healthz|readyz|metrics)(\/|$)/.test(url))).toEqual(
      []
    );
  });

  test('an installed page opens its shell offline', async ({page, context}) => {
    await page.goto('/fleet');
    await page.evaluate(() => navigator.serviceWorker.ready);
    // The first load is not controlled; this one is.
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

    await context.setOffline(true);
    await page.goto('/links');

    await expect(page.getByRole('heading', {level: 1, name: 'Links'})).toBeVisible();
    await context.setOffline(false);
  });

  test('the service worker is ngsw plus the push handlers, and shows the backend push payload', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['notifications'], {origin: 'http://127.0.0.1:4173'});
    await page.goto('/links');

    const worker = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      return {script: registration.active?.scriptURL, scope: registration.scope};
    });
    expect(worker.script).toMatch(/\/sw\.js$/);

    // ngsw answers its debug endpoint once its driver is up (NORMAL = the precache is healthy).
    await expect
      .poll(() => page.evaluate(() => fetch('/ngsw/state').then(r => r.text())))
      .toContain('Driver state: NORMAL');

    // The backend sends { title, body, url, tag } (no `notification` key): push-sw.js must show it.
    const cdp = await context.newCDPSession(page);
    const registrations: {registrationId: string}[] = [];
    cdp.on('ServiceWorker.workerRegistrationUpdated', event =>
      registrations.push(...event.registrations)
    );
    await cdp.send('ServiceWorker.enable');
    await expect.poll(() => registrations.length).toBeGreaterThan(0);
    await cdp.send('ServiceWorker.deliverPushMessage', {
      origin: new URL(worker.scope).origin,
      registrationId: registrations[0].registrationId,
      data: JSON.stringify({title: 'Task done', body: 'Report landed', tag: 't1'}),
    });
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const registration = await navigator.serviceWorker.ready;
          return (await registration.getNotifications()).map(n => `${n.title}|${n.body}|${n.tag}`);
        })
      )
      .toEqual(['Task done|Report landed|t1']);
  });
});

test('the Pace page charts the daily numbers from /api/fleet/metrics', async ({page}) => {
  const day = (offset: number) =>
    new Date(Date.UTC(2026, 9, 13) + offset * 86_400_000).toISOString().slice(0, 10);
  const rows = Array.from({length: 10}, (_, i) => ({
    date: day(i - 9),
    home: 'fm-vps',
    partial: i === 9,
    runs: 10,
    first_pass_runs: 7,
    fix_rounds: 4,
    merged_prs: 2,
    weighted_tokens: 3_000_000,
    stall_task_hours: 0.5,
    asks_new: {t0: 0, t1: 0, t2: 5, untiered: 0},
    ask_answer_hours_median: null,
    allowance_week_pct: i === 9 ? 52 : null,
    five_hour_peak_pct: null,
    peak_workers: 3,
    mem_available_min: null,
    swap_used_max: null,
    psi_some_max: null,
  }));
  await page.route('**/api/fleet/metrics*', route =>
    route.fulfill({json: {schema: 'fleet-metrics-daily.v1', days: 36, rows}})
  );
  await page.route('**/api/fleet', route => route.fulfill({json: SUMMARY}));
  await page.goto('/fleet');

  await expect(page.getByTestId('pace-first-try')).toContainText('70.0%');
  await page.getByRole('link', {name: 'All numbers'}).click();

  await expect(page).toHaveURL(/\/pace$/);
  await expect(page.getByTestId('tile-first-try')).toContainText('70.0%');
  await expect(page.getByTestId('tile-allowance')).toContainText('52%');
  await expect(page.getByRole('region', {name: 'Asks per day'}).locator('canvas')).toBeVisible();
  await expect(
    page.getByRole('region', {name: 'Weekly allowance'}).locator('canvas')
  ).toBeVisible();
});

test('the allowance card sits on the landing rail and in full on the Pace page', async ({page}) => {
  await page.route('**/api/fleet/quota*', route => route.fulfill({json: QUOTA}));
  await page.route('**/api/fleet', route => route.fulfill({json: SUMMARY}));
  await page.route('**/api/fleet/metrics*', route =>
    route.fulfill({json: {schema: 'fleet-metrics-daily.v1', days: 36, rows: []}})
  );
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/fleet');

  const rail = page.getByTestId('quota-card');
  await expect(rail.getByTestId('quota-account-1')).toContainText('78% used');
  await expect(rail.getByTestId('quota-account-3')).toContainText('unreadable');
  await expect(rail.locator('canvas')).toBeVisible();
  await expect(rail.getByTestId('five-hour-bar')).toHaveCount(0);
  await rail.getByRole('link', {name: 'History'}).click();

  await expect(page).toHaveURL(/\/pace$/);
  const card = page.getByTestId('quota-card');
  await expect(card.getByTestId('quota-account-1')).toContainText('78% used');
  await expect(card.getByTestId('quota-account-4')).toContainText('unreadable');
  await expect(card.getByTestId('five-hour-bar')).toHaveAttribute('aria-valuenow', '25');
  await expect(card.locator('canvas')).toBeVisible();
  expect(JSON.stringify(await card.textContent())).not.toMatch(/@/);
});

test('an old Runway link lands on the Pace page', async ({page}) => {
  await page.route('**/api/fleet/metrics*', route =>
    route.fulfill({json: {schema: 'fleet-metrics-daily.v1', days: 36, rows: []}})
  );
  await page.goto('/runway');

  await expect(page).toHaveURL(/\/pace$/);
  await expect(page.getByTestId('quota-card')).toBeVisible();
});

test('an old Fleet health link lands on the Pace page', async ({page}) => {
  await page.route('**/api/fleet/metrics*', route =>
    route.fulfill({json: {schema: 'fleet-metrics-daily.v1', days: 36, rows: []}})
  );
  await page.goto('/fleet/health');

  await expect(page).toHaveURL(/\/pace$/);
  await expect(page.getByRole('heading', {level: 1, name: 'Pace'})).toBeVisible();
});

test('a call with no options says it needs words and offers no box for them', async ({page}) => {
  await page.route('**/api/fleet', route => route.fulfill({json: SUMMARY}));
  await page.goto('/decisions/second-call');

  await expect(page.getByText('Needs your words')).toBeVisible();
  await expect(page.getByTestId('answer-elsewhere')).toBeVisible();
  await expect(page.locator('lkd-ask-card').getByRole('textbox')).toHaveCount(0);
});

test('the landing does not move when the Pace numbers arrive', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.route('**/api/fleet', route => route.fulfill({json: SUMMARY}));
  let release: () => void = () => undefined;
  const gate = new Promise<void>(resolve => (release = resolve));
  await page.route('**/api/fleet/metrics*', async route => {
    await gate;
    await route.fulfill({json: {schema: 'fleet-metrics-daily.v1', days: 36, rows: []}});
  });
  await page.goto('/fleet');
  await expect(page.getByTestId('strip')).toBeVisible();

  const before = {
    strip: await page.getByTestId('strip').boundingBox(),
    pace: await page.getByTestId('pace-rail').boundingBox(),
    needs: await page.getByRole('region', {name: 'Needs you'}).boundingBox(),
  };
  release();
  await expect(page.getByTestId('pace-rail')).toContainText('No history yet.');
  const after = {
    strip: await page.getByTestId('strip').boundingBox(),
    pace: await page.getByTestId('pace-rail').boundingBox(),
    needs: await page.getByRole('region', {name: 'Needs you'}).boundingBox(),
  };

  expect(after).toEqual(before);
});

test.describe('screen changes (the pull feed)', () => {
  test('lists the open screen changes with before and after images', async ({page}) => {
    await mockApi(page);
    await mockScreens(page, SCREENS);
    await page.goto('/fleet');

    const section = page.getByRole('region', {name: 'Screen changes'});
    await expect(section).toBeVisible();
    const card = section.getByTestId('screen-change-demo-app-41');
    await expect(card).toContainText('demo-app#41');
    await expect(card).toContainText('Tighten the list spacing');
    // The first two screens are shown, the third is behind Show all.
    await expect(card.locator('img')).toHaveCount(4);
    await expect(card.getByRole('img', {name: 'list phone light before'})).toBeVisible();
    await expect(card.getByRole('img', {name: 'list phone light after'})).toBeVisible();
    await card.getByRole('button', {name: 'Show all 3 screens'}).click();
    await expect(card.getByTestId('screen-detail-phone-light')).toContainText('Not there before');
    await expect(section.getByTestId('screen-change-demo-app-39').locator('img')).toHaveCount(2);
  });

  test('a screen change offers no veto', async ({page}) => {
    await mockApi(page);
    await mockScreens(page, SCREENS);
    await page.goto('/fleet');

    const section = page.getByRole('region', {name: 'Screen changes'});
    await expect(section.getByTestId('screen-change-demo-app-39')).toBeVisible();
    await expect(section.getByRole('button', {name: 'Veto'})).toHaveCount(0);
  });

  test('fits a 320px phone with the images side by side', async ({page}) => {
    await page.setViewportSize({width: 320, height: 667});
    await mockApi(page);
    await mockScreens(page, SCREENS);
    await page.goto('/fleet');

    await expect(page.getByTestId('screen-change-demo-app-41')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320
    );
  });

  test('says it is unavailable, not empty, when the feed cannot be read', async ({page}) => {
    await mockApi(page);
    await page.route('**/api/fleet/screens', route =>
      route.fulfill({status: 500, json: {status: 'error'}})
    );
    await page.goto('/fleet');

    await expect(page.getByTestId('screens-unavailable')).toContainText(
      'Screen changes unavailable right now.'
    );
  });

  test('with no open screen change there is no section', async ({page}) => {
    await mockApi(page);
    await page.goto('/fleet');

    await expect(page.getByRole('heading', {level: 1, name: 'Now'})).toBeVisible();
    await expect(page.getByRole('region', {name: 'Screen changes'})).toHaveCount(0);
  });
});

test.describe('taken for you (the pull feed)', () => {
  test('lists what the fleet took, newest first, five at a time', async ({page}) => {
    await mockApiFrozen(page);
    await page.goto('/fleet');

    const section = page.getByRole('region', {name: 'Taken for you'});
    await expect(section).toBeVisible();
    const rows = section.locator('li[data-testid^="taken-"]');
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toContainText('demo-app#41');
    await expect(rows.first()).toContainText('merged · P8 · vps · 12 min ago');
    await expect(section.getByTestId('taken-self-calls-2222222222222222')).toContainText(
      'answered itself · Q3 · main'
    );
    await section.getByRole('button', {name: 'Show all 7'}).click();
    await expect(rows).toHaveCount(7);
    await section.getByRole('button', {name: 'Show fewer'}).click();
    await expect(rows).toHaveCount(5);
  });

  test('says "Nothing taken for you yet." when the feed is empty', async ({page}) => {
    await mockApiFrozen(page);
    await page.route('**/api/fleet/taken', route => route.fulfill({json: TAKEN_EMPTY}));
    await page.goto('/fleet');

    await expect(page.getByTestId('taken-empty')).toHaveText('Nothing taken for you yet.');
  });

  test('a taken line offers no reverse', async ({page}) => {
    await mockApiFrozen(page);
    await page.goto('/fleet');

    const row = page.getByTestId('taken-self-calls-2222222222222222');
    await expect(row).toBeVisible();
    await expect(row.getByRole('button')).toHaveCount(0);
  });

  test('says it is unavailable, not empty, when the feed cannot be read', async ({page}) => {
    await mockApiFrozen(page);
    await page.route('**/api/fleet/taken', route =>
      route.fulfill({status: 500, json: {status: 'error'}})
    );
    await page.goto('/fleet');

    await expect(page.getByTestId('taken-note')).toContainText(
      'Taken for you is unavailable right now.'
    );
    await expect(page.getByTestId('taken-empty')).toHaveCount(0);
  });

  test('says the list may be out of date when the feed is old', async ({page}) => {
    await mockApiFrozen(page);
    await page.route('**/api/fleet/taken', route =>
      route.fulfill({json: {...TAKEN, generated_epoch: TAKEN.generated_epoch - 6 * 3600}})
    );
    await page.goto('/fleet');

    await expect(page.getByTestId('taken-stale')).toContainText('this list may be out of date');
  });

  test('fits a 320px phone with a long subject', async ({page}) => {
    await page.setViewportSize({width: 320, height: 667});
    await mockApiFrozen(page);
    await page.goto('/fleet');

    await expect(page.getByTestId('taken-self-calls-2222222222222222')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320
    );
  });
});

test.describe('daily journal', () => {
  test('lists the last 14 days, says unavailable for an unread value and links the retro', async ({
    page,
  }) => {
    await mockApiFrozen(page);
    await page.goto('/fleet');

    const section = page.getByRole('region', {name: 'Daily journal'});
    await expect(section.locator('ol > li')).toHaveCount(14);
    await expect(section.getByTestId('journal-2026-11-14-spend')).toContainText('unavailable');
    await expect(section.getByTestId('journal-2026-11-13-spend')).toContainText('1,200,012');
    await expect(section.getByTestId('journal-retro').getByRole('link')).toHaveAttribute(
      'href',
      JOURNAL.retro.url
    );
  });

  test('says no retro board exists yet', async ({page}) => {
    await mockApiFrozen(page);
    await mockJournal(page, {...JOURNAL, retro: null});
    await page.goto('/fleet');

    await expect(page.getByTestId('journal-retro-none')).toContainText('No retro board yet');
  });

  test('says there are no days yet when the journal is empty', async ({page}) => {
    await mockApiFrozen(page);
    await mockJournal(page, JOURNAL_EMPTY);
    await page.goto('/fleet');

    await expect(page.getByTestId('journal-empty')).toBeVisible();
  });

  test('fits a 320px phone with no sideways page scroll', async ({page}) => {
    await page.setViewportSize({width: 320, height: 667});
    await mockApiFrozen(page);
    await page.goto('/fleet');

    await page.getByTestId('journal-2026-11-14').scrollIntoViewIfNeeded();
    const overflow = await page.evaluate(() => {
      const doc = document.documentElement;
      const main = document.querySelector('main') as HTMLElement;
      return {page: doc.scrollWidth - doc.clientWidth, main: main.scrollWidth - main.clientWidth};
    });
    expect(overflow.page).toBeLessThanOrEqual(0);
    expect(overflow.main).toBeLessThanOrEqual(0);
  });
});
