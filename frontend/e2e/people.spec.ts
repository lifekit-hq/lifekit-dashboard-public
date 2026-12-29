import {mkdirSync} from 'node:fs';
import {join} from 'node:path';

import {expect, type Page, test} from '@playwright/test';

import {mockPeople, PEOPLE} from './people-fixture';
import {QUOTA_EMPTY} from './quota-fixture';

// The People page at the common phone width, against a mocked /api/people. Set PEOPLE_SHOTS to a
// directory to keep a screenshot of each step (the PR's evidence); unset, nothing is written.
const SHOTS = process.env['PEOPLE_SHOTS'];

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) {
    mkdirSync(SHOTS, {recursive: true});
    await page.screenshot({path: join(SHOTS, `${name}.png`), fullPage: true});
  }
}

// The library's sheet is a dialog container around a dialog section, both named by `ariaLabel`;
// the inner one is the sheet itself.
const inviteSheet = (page: Page) => page.getByRole('dialog', {name: 'Invite'}).last();

test.use({viewport: {width: 390, height: 844}});

test.beforeEach(async ({page}) => {
  await page.route('**/api/fleet', route =>
    route.fulfill({status: 404, json: {status: 'missing'}})
  );
  await page.route('**/api/fleet/quota*', route => route.fulfill({json: QUOTA_EMPTY}));
  await page.route('**/oauth2/userinfo', route => route.fulfill({status: 401, body: ''}));
  await page.route('**/api/me/preferences', route =>
    route.fulfill({status: 503, json: {status: 'unavailable'}})
  );
});

test('the list shows each person with their rights and markers', async ({page}) => {
  await mockPeople(page);
  await page.goto('/people');

  const rows = page.getByTestId('person');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('ana@example.com');
  await expect(rows.nth(0)).toContainText('Finance Sentry');
  await expect(rows.nth(0)).toContainText('Grafana');
  await expect(rows.nth(1)).toContainText('Suspended');
  await expect(rows.nth(1)).toContainText('not in the tailnet group');
  await expect(rows.nth(2)).toContainText('No rights');
  await expect(rows.nth(2).getByRole('button', {name: 'Resend'})).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, '01-people-list');
});

test('Invite is an action that opens a sheet; no form sits above the list', async ({page}) => {
  await mockPeople(page);
  await page.goto('/people');

  // The audit's People finding (2026-11-07): the form was inline above the list.
  await expect(page.getByRole('textbox', {name: 'Email'})).toHaveCount(0);
  const rows = page.getByTestId('person');
  await expect(rows.first()).toBeVisible();
  const top = (await rows.first().boundingBox())!.y;
  expect(top).toBeLessThan(400);

  await page.getByRole('button', {name: 'Invite', exact: true}).click();
  const sheet = inviteSheet(page);
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('textbox', {name: 'Email'})).toBeVisible();
  const box = (await sheet.boundingBox())!;
  // A bottom sheet: it reaches the bottom edge of the phone and fits the width.
  expect(box.y + box.height).toBeGreaterThanOrEqual(844 - 1);
  expect(box.width).toBeLessThanOrEqual(390);
  await shot(page, '02-invite-sheet');

  await sheet.getByRole('button', {name: 'Close', exact: true}).click();
  await expect(sheet).toHaveCount(0);
});

test('the sheet matches the phone keyboard to each field', async ({page}) => {
  await mockPeople(page);
  await page.goto('/people');
  await page.getByRole('button', {name: 'Invite', exact: true}).click();
  const sheet = inviteSheet(page);

  const email = sheet.getByRole('textbox', {name: 'Email'});
  await expect(email).toHaveAttribute('type', 'email');
  await expect(email).toHaveAttribute('inputmode', 'email');
  await expect(email).toHaveAttribute('enterkeyhint', 'next');
  const link = sheet.getByRole('textbox', {name: 'Invite link'});
  await expect(link).toHaveAttribute('inputmode', 'url');
  await expect(link).toHaveAttribute('enterkeyhint', 'send');
});

test('inviting is one step in the sheet: email, rights, Invite, then the draft with a copy button', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const {posts} = await mockPeople(page);
  await page.goto('/people');

  await page.getByRole('button', {name: 'Invite', exact: true}).click();
  const sheet = inviteSheet(page);
  const invite = sheet.getByRole('button', {name: 'Invite', exact: true});
  await expect(invite).toBeDisabled();
  await sheet.getByRole('textbox', {name: 'Email'}).fill('new@example.com');
  await sheet.getByRole('checkbox', {name: 'Grafana'}).click();
  await sheet.getByRole('checkbox', {name: 'Devclaw console'}).click();
  await expect(invite).toBeEnabled();
  await shot(page, '03-invite-filled');

  await invite.click();
  const result = sheet.getByTestId('invite-result');
  await expect(result).toContainText('Subject: You are invited to lifekit');
  expect(posts).toHaveLength(1);
  expect(posts[0].body).toEqual({email: 'new@example.com', rights: ['grafana', 'devclaw']});
  await result.getByRole('button', {name: 'Copy'}).click();
  await expect(result.getByRole('button', {name: 'Copied'})).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    'Subject: You are invited to lifekit'
  );
  await result.scrollIntoViewIfNeeded();
  await shot(page, '04-invite-draft');
});

test('send the email and an invite link go with the invite', async ({page}) => {
  const {posts} = await mockPeople(page);
  await page.goto('/people');

  await page.getByRole('button', {name: 'Invite', exact: true}).click();
  const sheet = inviteSheet(page);
  await sheet.getByRole('textbox', {name: 'Email'}).fill('new@example.com');
  await sheet.getByRole('checkbox', {name: 'Finance Sentry'}).click();
  await sheet.getByRole('switch', {name: 'Send the email'}).click();
  await sheet
    .getByRole('textbox', {name: 'Invite link'})
    .fill('https://login.tailscale.com/uinv/abc');
  await sheet.getByRole('button', {name: 'Invite and send'}).click();

  await expect(sheet.getByTestId('invite-result')).toBeVisible();
  expect(posts[0].body).toEqual({
    email: 'new@example.com',
    rights: ['finance-sentry'],
    send: true,
    invite_url: 'https://login.tailscale.com/uinv/abc',
  });
});

test('an empty list leads with one next step, Invite someone, which opens the sheet', async ({
  page,
}) => {
  await mockPeople(page);
  await page.route('**/api/people', route => route.fulfill({json: {...PEOPLE, people: []}}));
  await page.goto('/people');

  await expect(page.getByText('Nobody here yet')).toBeVisible();
  // One entry point, not two: the header's Invite is for a list that has people.
  await expect(page.getByRole('button', {name: 'Invite', exact: true})).toHaveCount(0);
  await page.getByRole('button', {name: 'Invite someone'}).click();
  await expect(inviteSheet(page)).toBeVisible();
  await shot(page, '06-empty-next-step');
});

test('resend mails a person again with the rights they hold', async ({page}) => {
  const {posts} = await mockPeople(page);
  await page.goto('/people');

  const row = page.getByTestId('person').first();
  await row.getByRole('button', {name: 'Resend'}).click();
  await expect(row.getByTestId('resend-result')).toContainText('mailed ana@example.com');
  expect(posts[0].body).toEqual({
    email: 'ana@example.com',
    rights: ['finance-sentry', 'grafana'],
  });
  await shot(page, '05-resend');
});

test('without the service, the page says so and nothing errors', async ({page}) => {
  await page.route('**/api/people/rights', route =>
    route.fulfill({json: {status: 'not-enabled', problem: 'People service not enabled'}})
  );
  await page.route('**/api/people', route =>
    route.fulfill({json: {status: 'not-enabled', problem: 'People service not enabled'}})
  );
  await page.goto('/people');

  await expect(page.getByText('People service not enabled')).toBeVisible();
  await expect(page.getByText('People serve')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Invite'})).toHaveCount(0);
  await shot(page, '07-not-enabled');
});

test('People is a row of the More page', async ({page}) => {
  await mockPeople(page);
  await page.goto('/more');
  await page.getByRole('link', {name: 'People'}).click();
  await expect(page).toHaveURL(/\/people$/);
});
