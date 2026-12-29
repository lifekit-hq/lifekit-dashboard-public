/* eslint-disable @typescript-eslint/naming-convention -- the /api/fleet/quota fields are snake_case */

const HOUR = 3600;
const WEEK_RESET = '2026-10-19T06:00:00Z';
/** The instant this fixture is written for, in ms: what a pinned clock is set to (`mockApiFrozen`). */
export const FROZEN_NOW = Date.parse('2026-10-17T12:00:00Z');
const NOW = FROZEN_NOW / 1000;
const START = Date.parse(WEEK_RESET) / 1000 - 7 * 24 * HOUR;

const window = (used: number | null, resets: string | null) => ({
  percent_used: used,
  resets_at: resets,
});

const sample = (slot: number, ts: number, week: number | null) => ({
  ts,
  slot,
  five_hour: window(week === null ? null : 25, week === null ? null : '2026-10-17T15:10:00Z'),
  seven_day: window(week, week === null ? null : WEEK_RESET),
  fable_week: window(week === null ? null : 3, week === null ? null : WEEK_RESET),
});

/** Nothing published yet: the endpoint answers 200 with an empty series. */
export const QUOTA_EMPTY = {
  schema: 'fleet-quota.v1',
  status: 'empty',
  now: NOW,
  days: 16,
  history_stale: false,
  rows: [],
  snapshot: null,
};

/** A week of hourly samples for slot 1 (78% used, ahead of an even pace); slots 3 and 4 unreadable. */
export const QUOTA = {
  ...QUOTA_EMPTY,
  status: 'ok',
  rows: [
    ...Array.from({length: 127}, (_, i) =>
      sample(1, START + i * HOUR, Math.min(78, Math.round(i * 0.62)))
    ),
    sample(3, NOW, null),
    sample(4, NOW, null),
  ],
};
