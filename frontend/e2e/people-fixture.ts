/* eslint-disable @typescript-eslint/naming-convention -- the people-serve fields are snake_case */
import {type Page} from '@playwright/test';

export const RIGHTS = {
  rights: [
    {id: 'finance-sentry', name: 'Finance Sentry', port: 4200},
    {id: 'grafana', name: 'Grafana', port: 3000},
    {id: 'devclaw', name: 'Devclaw console', port: 4300},
  ],
};

export const PEOPLE = {
  people: [
    {
      email: 'ana@example.com',
      name: 'Ana Petrova',
      roles: ['fs'],
      rights: ['finance-sentry', 'grafana'],
      suspended: false,
      tailnet: 'member, tag group:fs, group:grafana',
      drift: [],
    },
    {
      email: 'bob@example.com',
      name: null,
      roles: ['fs'],
      rights: ['finance-sentry'],
      suspended: true,
      tailnet: null,
      drift: ['holds the right but is not in the tailnet group'],
    },
    {
      email: 'cleo@example.com',
      name: 'Cleo',
      roles: [],
      rights: [],
      suspended: false,
      tailnet: 'invited, not accepted',
      drift: [],
    },
  ],
  tailnet_configured: true,
  tailnet_notes: [],
  drift: [],
};

export const DRAFT = [
  'created the sign-in for new@example.com',
  'Subject: You are invited to lifekit',
  '',
  'Hi, open https://lifekit.example.ts.net and sign in with this address.',
];

/** The People page's backend, answered in the browser; `calls` records the POSTs it saw. */
export async function mockPeople(page: Page): Promise<{posts: {url: string; body: unknown}[]}> {
  const posts: {url: string; body: unknown}[] = [];
  await page.route('**/api/people/rights', route => route.fulfill({json: RIGHTS}));
  await page.route('**/api/people', route => route.fulfill({json: PEOPLE}));
  await page.route('**/api/people/invite', route => {
    posts.push({url: route.request().url(), body: route.request().postDataJSON()});
    return route.fulfill({json: {ok: true, email: 'new@example.com', output: DRAFT}});
  });
  await page.route('**/api/people/resend', route => {
    posts.push({url: route.request().url(), body: route.request().postDataJSON()});
    return route.fulfill({
      json: {ok: true, email: 'ana@example.com', output: ['mailed ana@example.com']},
    });
  });
  return {posts};
}
