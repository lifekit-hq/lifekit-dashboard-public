// The summary's `scheduled` list: every repo timer, OpenClaw cron row and standing intent the
// fleet runs, one entry each (lifekit-stack scripts/fleet-publisher/README.md "Scheduled work").
// The page reads it and never writes to it: pausing a row or running it now stays in OpenClaw's
// own UI. Every value is the publisher's; the page only orders and words it.

import {formatAge} from '@lifekit-hq/core/format';

import {type FleetScheduled, type FleetSummary, homeLabel} from './fleet.model';

// The results that are not a failure: systemd's success and the publisher's running, a cron row's
// ok or skipped, and an intent's status. Any other result is a failed last run; none is no run yet.
const FINE_RESULTS = new Set(['success', 'running', 'ok', 'skipped', 'pending', 'armed', 'fired']);

// Ledger's agent id is finance; the page names it.
const OWNER_LABEL: Record<string, string> = {finance: 'Ledger', kit: 'Kit'};

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86_400;

export type ScheduledFlag = 'failed' | 'missing' | 'unknown';

export interface ScheduledRow {
  key: string;
  title: string;
  // Owner · last result · how long ago it last ran.
  meta: string;
  // When it runs next, or why it does not.
  next: string;
  // Set when the row needs a look; `how` says why, as the Stalled group does.
  flag: ScheduledFlag | null;
  how: string | null;
}

export interface ScheduledView {
  rows: ScheduledRow[];
  flagged: number;
}

/** A compact time ahead: `in 5m`, `in 3h`, `in 2d`. */
function aheadText(seconds: number): string {
  if (seconds < SECONDS_PER_MINUTE) {
    return 'now';
  }
  if (seconds < SECONDS_PER_HOUR) {
    return `in ${Math.floor(seconds / SECONDS_PER_MINUTE)}m`;
  }
  if (seconds < SECONDS_PER_DAY) {
    return `in ${Math.floor(seconds / SECONDS_PER_HOUR)}h`;
  }
  return `in ${Math.floor(seconds / SECONDS_PER_DAY)}d`;
}

function isEpoch(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function flagOf(item: FleetScheduled): ScheduledFlag | null {
  if (item.state === 'missing') {
    return 'missing';
  }
  if (item.state === 'unknown') {
    return 'unknown';
  }
  const result = text(item.last_result);
  return result && !FINE_RESULTS.has(result) ? 'failed' : null;
}

function howOf(item: FleetScheduled, flag: ScheduledFlag | null, nowEpoch: number): string | null {
  switch (flag) {
    case 'missing':
      return item.kind === 'timer'
        ? 'Declared in the repo but not installed on the box'
        : 'Declared in the repo but not in the gateway';
    case 'unknown':
      return isEpoch(item.stale_seconds)
        ? `Not read for ${formatAge((nowEpoch - item.stale_seconds) * MS_PER_SECOND, nowEpoch * MS_PER_SECOND)}`
        : 'Could not be read';
    case 'failed':
      return `Last run failed: ${text(item.last_result)}`;
    default:
      return null;
  }
}

function rowOf(item: FleetScheduled, index: number, nowEpoch: number): ScheduledRow {
  const name = text(item.name) ?? text(item.id) ?? 'Unnamed';
  const owner = text(item.owner);
  const flag = flagOf(item);
  const last = isEpoch(item.last_run_epoch)
    ? `ran ${formatAge(item.last_run_epoch * MS_PER_SECOND, nowEpoch * MS_PER_SECOND)} ago`
    : 'never ran';
  const meta = [
    (owner && OWNER_LABEL[owner]) ?? owner ?? 'no owner',
    homeLabel(item.home_id),
    text(item.last_result) ?? 'no result',
    last,
  ]
    .filter(Boolean)
    .join(' · ');
  const next =
    item.state === 'disabled'
      ? 'disabled'
      : isEpoch(item.next_run_epoch)
        ? aheadText(Math.max(0, item.next_run_epoch - nowEpoch))
        : (text(item.schedule) ?? 'no next run');
  return {
    key: `${index}/${item.kind ?? ''}/${name}`,
    title: name,
    meta,
    next,
    flag,
    how: howOf(item, flag, nowEpoch),
  };
}

/**
 * The scheduled list sorted by next run, soonest first; entries with no next run (intents,
 * disabled, missing or unread rows) follow by name. Null when the publisher did not send the list,
 * or sent it empty, which it does when the list could not be built.
 */
export function scheduledOf(summary: FleetSummary, nowEpoch: number): ScheduledView | null {
  const list = summary.scheduled;
  if (!Array.isArray(list) || !list.length) {
    return null;
  }
  const items = list.filter((i): i is FleetScheduled => !!i && typeof i === 'object');
  const sorted = [...items].sort((a, b) => {
    const an = isEpoch(a.next_run_epoch) ? a.next_run_epoch : Infinity;
    const bn = isEpoch(b.next_run_epoch) ? b.next_run_epoch : Infinity;
    if (an !== bn) {
      return an - bn;
    }
    return (text(a.name) ?? '').localeCompare(text(b.name) ?? '');
  });
  const rows = sorted.map((item, index) => rowOf(item, index, nowEpoch));
  return {rows, flagged: rows.filter(r => r.flag).length};
}

/** What the section says when the list is not there: never published, or could not be built. */
export function scheduledUnavailable(summary: FleetSummary): string {
  return Array.isArray(summary.scheduled)
    ? 'Unavailable: the publisher could not build the scheduled list.'
    : 'Unavailable: the fleet publisher has not published the scheduled list.';
}
