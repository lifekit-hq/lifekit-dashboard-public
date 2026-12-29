// The Queue runway card's view: the summary's `queue_runway` block (schema fleet-queue-runway.v1,
// lifekit-stack scripts/fleet-publisher/README.md "Queue runway"), what the weekly quota still buys
// against the open queue and when the queue clears. Every number is the publisher's; the page only
// words it. A null or missing value is "unknown", never 0, and the publisher's reason for it is
// shown under the figures. The block is null (or absent in older output) when the publisher could
// not build it; the card then reads unknown throughout.

import {formatRelativeTime} from '@lifekit-hq/core/format';

import {type FleetSummary, STALE_AFTER_SECONDS} from './fleet.model';

export interface QueueRunwayInputs {
  merges_7d?: number | null;
  quota_used_percent_7d?: number | null;
  weekly_percent_left?: number | null;
  weekly_resets_at?: number | null;
  quota_exhausted_at?: number | null;
  merges_per_day?: number | null;
  intake_7d?: number | null;
  intake_per_day?: number | null;
}

export interface QueueRunway {
  schema?: string;
  computed_epoch?: number | null;
  /** W: queued and in-flight ship and task records with no hold. */
  workable_queue?: number | null;
  /** r: merges per 1 percent of weekly quota over the last 7 days. */
  yield_per_percent?: number | null;
  /** C: weekly percent left times r, the merges the quota still buys before the reset. */
  capacity?: number | null;
  /** C minus W: positive is quota to spare, negative is items carried into next week. */
  balance?: number | null;
  clear_by_epoch?: number | null;
  clear_by_state?: 'forecast' | 'clear' | 'not_within_horizon' | 'unknown' | null;
  /** Host steps waiting for hands: beside the runway, never in W, C or the forecast. */
  host_steps_waiting?: number | null;
  inputs?: QueueRunwayInputs | null;
  /** `{<field>: <reason>}` for every null field above; `{}` when everything is known. */
  unknown?: Record<string, string> | null;
}

export const UNKNOWN = 'unknown';

export type BalanceTone = 'spare' | 'short' | 'even' | 'unknown';

export interface RunwayFigure {
  /** The big reading: a number, a date, or "unknown". */
  value: string;
  /** What the reading means, in words; null when the value says it all. */
  note: string | null;
  unknown: boolean;
}

export interface QueueRunwayView {
  /** False when the publisher sent no block: every figure is then unknown. */
  published: boolean;
  balance: RunwayFigure & {tone: BalanceTone};
  clearBy: RunwayFigure;
  /** W, the workable queue. */
  workable: RunwayFigure;
  /** C, the capacity in merges. */
  capacity: RunwayFigure;
  /** How C was reached (percent left and yield); null when neither is known. */
  basis: string | null;
  /** Host steps waiting for hands, shown apart from the runway. */
  hostSteps: RunwayFigure;
  /** The publisher's reasons for the unknown figures, each once. */
  reasons: string[];
  /** "Computed 3 min ago", or, when stale, says so and why. */
  computed: string;
  /** A published block older than the fleet data's refresh window, or of unknown age. */
  stale: boolean;
}

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const ONE_DECIMAL = 10;
const CLEAR_BY_DAY = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** A finite number, else null: a string, NaN or anything else the feed might carry is unknown. */
function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function known(value: string, note: string | null = null): RunwayFigure {
  return {value, note, unknown: false};
}

function unknown(note: string | null = null): RunwayFigure {
  return {value: UNKNOWN, note, unknown: true};
}

function balanceOf(balance: number | null): QueueRunwayView['balance'] {
  if (balance === null) {
    return {...unknown(), tone: 'unknown'};
  }
  const whole = Math.round(balance);
  if (whole > 0) {
    return {...known(`+${whole}`, 'merges of quota to spare this week'), tone: 'spare'};
  }
  if (whole < 0) {
    return {...known(String(-whole), 'items carried into next week'), tone: 'short'};
  }
  return {...known('0', 'the quota just covers the queue'), tone: 'even'};
}

function clearByOf(block: QueueRunway | null): RunwayFigure {
  const epoch = num(block?.clear_by_epoch);
  switch (block?.clear_by_state) {
    case 'clear':
      return known('Now', 'the queue is empty');
    case 'not_within_horizon':
      return known('Not within 8 weeks', 'at the current pace the queue does not empty');
    case 'forecast':
      return epoch === null
        ? unknown()
        : known(CLEAR_BY_DAY.format(new Date(epoch * MS_PER_SECOND)), 'forecast, UK time');
    default:
      return unknown();
  }
}

function count(value: number | null, note: string): RunwayFigure {
  return value === null ? unknown(note) : known(String(Math.round(value)), note);
}

function basisOf(inputs: QueueRunwayInputs | null | undefined, yieldPerPercent: number | null) {
  const left = num(inputs?.weekly_percent_left);
  if (left === null && yieldPerPercent === null) {
    return null;
  }
  const leftText = left === null ? UNKNOWN : `${Math.round(left)}%`;
  const yieldText =
    yieldPerPercent === null
      ? UNKNOWN
      : String(Math.round(yieldPerPercent * ONE_DECIMAL) / ONE_DECIMAL);
  return `${leftText} of the weekly quota left × ${yieldText} merges per 1%`;
}

function reasonsOf(block: QueueRunway | null): string[] {
  const unknownMap = block?.unknown;
  if (!unknownMap || typeof unknownMap !== 'object') {
    return [];
  }
  const reasons = Object.values(unknownMap)
    .filter((r): r is string => typeof r === 'string')
    .map(r => r.trim())
    .filter(Boolean);
  return [...new Set(reasons)];
}

function computedText(computedAt: number | null, nowEpoch: number, stale: boolean): string {
  if (computedAt === null) {
    return 'Stale: computed at an unknown time';
  }
  const when = formatRelativeTime(computedAt * MS_PER_SECOND, nowEpoch * MS_PER_SECOND);
  return stale
    ? `Stale: computed ${when}, older than the ${STALE_AFTER_SECONDS / SECONDS_PER_MINUTE}-minute refresh window`
    : `Computed ${when}`;
}

/** The block, or null when the summary carries none (or something that is not an object). */
export function runwayBlockOf(summary: FleetSummary): QueueRunway | null {
  const block = summary.queue_runway;
  return block && typeof block === 'object' && !Array.isArray(block) ? block : null;
}

export function queueRunwayOf(summary: FleetSummary, nowEpoch: number): QueueRunwayView {
  const block = runwayBlockOf(summary);
  const computedAt = num(block?.computed_epoch);
  const stale =
    block !== null && (computedAt === null || nowEpoch - computedAt > STALE_AFTER_SECONDS);
  return {
    published: block !== null,
    balance: balanceOf(num(block?.balance)),
    clearBy: clearByOf(block),
    workable: count(num(block?.workable_queue), 'workable items queued or in flight'),
    capacity: count(num(block?.capacity), 'merges the quota still buys'),
    basis: basisOf(block?.inputs, num(block?.yield_per_percent)),
    hostSteps: count(num(block?.host_steps_waiting), 'host steps waiting for hands'),
    reasons:
      block === null
        ? ['the fleet publisher has not published the queue runway']
        : reasonsOf(block),
    computed: computedText(computedAt, nowEpoch, stale),
    stale,
  };
}
