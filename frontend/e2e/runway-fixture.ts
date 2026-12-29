/* eslint-disable @typescript-eslint/naming-convention -- the queue_runway fields are snake_case */

const MINUTE = 60;
const DAY = 86_400;
const CLEAR_IN_DAYS = 16.5;

/**
 * The fleet publisher's `queue_runway` block (fleet-queue-runway.v1, lifekit-stack
 * scripts/fleet-publisher/README.md "Queue runway") at the reference point its live run published:
 * W 110 against C 79.4, 31 items carried into next week, 28 host steps waiting. Its times are
 * relative to `nowSec`, so the block reads as just computed on whichever clock the page runs.
 */
export const runwayAt = (nowSec: number) => ({
  schema: 'fleet-queue-runway.v1',
  computed_epoch: nowSec - 2 * MINUTE,
  workable_queue: 110,
  yield_per_percent: 1.203,
  capacity: 79.4,
  balance: -30.6,
  clear_by_epoch: Math.floor(nowSec + CLEAR_IN_DAYS * DAY),
  clear_by_state: 'forecast',
  host_steps_waiting: 28,
  inputs: {
    merges_7d: 140,
    quota_used_percent_7d: 116.4,
    weekly_percent_left: 66,
    weekly_resets_at: nowSec + 6 * DAY,
    quota_exhausted_at: nowSec + 3 * DAY,
    merges_per_day: 20,
    intake_7d: 70,
    intake_per_day: 10,
  },
  unknown: {},
});
