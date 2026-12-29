/* eslint-disable @typescript-eslint/naming-convention -- the /api/fleet/journal fields are snake_case */
import {type Page} from '@playwright/test';

const day = (n: number): string => `2026-11-${String(n).padStart(2, '0')}`;

const row = (n: number, spend: number | string) => ({
  date: day(n),
  merged_prs_by_repo: {'lifekit-hq/lifekit-dashboard': 3, 'lifekit-hq/lifekit-stack': 1},
  decisions_owner: 2,
  decisions_taken_for_owner: {total: 4, by_ruling: {P8: 3, Q3: 1}},
  failed_tasks: 0,
  red_ci_runs: 1,
  stalled_task_hours: 2.5,
  fleet_weighted_tokens: spend,
  devclaw_sessions: 7,
  openclaw_runs: 12,
  openclaw_errors: 0,
});

/** Fourteen seeded days (oldest first); the newest day's spend is unavailable. */
export const JOURNAL = {
  schema: 'fleet-journal.v1',
  status: 'ok',
  days: Array.from({length: 14}, (_, i) => row(i + 1, i === 13 ? 'unavailable' : 1_200_000 + i)),
  retro: {
    from: day(1),
    to: day(14),
    url: '/api/fleet/journal/retro/2026-11-01_2026-11-14.md',
  },
};

export const JOURNAL_EMPTY = {schema: 'fleet-journal.v1', status: 'empty', days: [], retro: null};

/** Answers the daily journal (the seeded days unless another body is given). */
export const mockJournal = async (page: Page, body: object = JOURNAL): Promise<void> => {
  await page.route('**/api/fleet/journal', route => route.fulfill({json: body}));
};
