/* eslint-disable @typescript-eslint/naming-convention -- the /api/fleet/taken fields are snake_case */
import {type Page} from '@playwright/test';

import {FROZEN_NOW} from './quota-fixture';

const NOW = FROZEN_NOW / 1000;

/** Nothing taken yet: the endpoint answers 200 with an empty list and the section says so. */
export const TAKEN_EMPTY = {
  schema: 'fleet-taken.v1',
  status: 'empty',
  generated_epoch: NOW - 120,
  items: [],
};

const line = (outcome: string, subject: string, ruling: string): string =>
  `${outcome} ${subject} (${ruling})`;

const action = (
  id: string,
  minutesAgo: number,
  ruling: string,
  subject: string,
  outcome: string,
  home: string | null = 'fm-vps'
) => ({
  id,
  ts: NOW - minutesAgo * 60,
  ruling,
  subject,
  outcome,
  line: line(outcome, subject, ruling),
  home_id: home,
});

const LONG_SUBJECT =
  'Which of the two review boards should open first when a pull request touches both the ' +
  'sign-in gate and the relay, and should the older one be closed at the same time or left up';

/** Seeded fake data: seven lines (more than the five shown first), one with a long subject. */
export const TAKEN = {
  schema: 'fleet-taken.v1',
  status: 'ok',
  generated_epoch: NOW - 120,
  items: [
    action('p16-1111111111111111', 12, 'P8', 'demo-app#41', 'merged'),
    action('self-calls-2222222222222222', 45, 'Q3', LONG_SUBJECT, 'self-answered', 'firstmate'),
    action('p16-3333333333333333', 130, 'P9', 'demo-app#39', 'merged'),
    action('p16-4444444444444444', 300, 'P2', 'demo-worker restart', 'restarted', null),
    action('p16-5555555555555555', 1500, 'P8', 'demo-app#37', 'merged'),
    action('p16-6666666666666666', 2900, 'P11', 'demo-app branch cleanup', 'deleted'),
    action(
      'self-calls-7777777777777777',
      4400,
      'Tier 1',
      'Rename the settings heading?',
      'self-answered'
    ),
  ],
};

/** Answers the "Taken for you" feed (the seeded list unless another body is given). */
export const mockTaken = async (page: Page, body: object = TAKEN): Promise<void> => {
  await page.route('**/api/fleet/taken', route => route.fulfill({json: body}));
};
