// What GET /api/fleet/quota serves: the publisher's sanitised quota copy, hourly samples per account
// slot plus the quota gauge's latest snapshot. Slot numbers, percentages and times only; no account
// is ever named. A null number is a reading that was not taken, never a zero.
import type {ChartSpec} from './health.model';

const BURN_DECIMALS = 2;

export interface QuotaWindow {
  percent_used: number | null;
  /** ISO time, UTC. */
  resets_at: string | null;
}

export interface QuotaRow {
  /** Epoch seconds. */
  ts: number;
  /** The account's slot, or null for a sample the publisher could not attribute. */
  slot: number | null;
  five_hour: QuotaWindow;
  seven_day: QuotaWindow;
  fable_week: QuotaWindow;
}

export interface QuotaGaugeWindow {
  percent_remaining: number | null;
  burn_multiple: number | null;
  reserve_percent_points: number | null;
  /** Epoch seconds. */
  resets_at: number | null;
}

export interface QuotaSnapshot {
  generated_epoch: number;
  stale: boolean;
  windows: Record<string, QuotaGaugeWindow>;
  runway_seconds: number | null;
  /** Epoch seconds. */
  projected_exhausted_at: number | null;
  runway_status: string | null;
  limiting_window: string | null;
}

export interface QuotaPayload {
  schema: string;
  /** `empty`: nothing published; `stale`: a published part is older than its cadence allows. */
  status: 'empty' | 'stale' | 'ok';
  /** The server's clock, epoch seconds. */
  now: number;
  days: number;
  history_stale: boolean;
  rows: QuotaRow[];
  snapshot: QuotaSnapshot | null;
}

const HOUR = 3600;
const DAY = 86_400;
const MINUTE = 60;
const WEEK_HOURS = 168;
const WEEK_SECONDS = WEEK_HOURS * HOUR;
const PERCENT = 100;
/** A snapshot is the same account's as a slot when their weekly numbers agree this closely. */
const SNAPSHOT_MATCH_POINTS = 5;
const MS = 1000;
const ZONE = 'Europe/London';

const WEEKDAY_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE,
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const DAY_LABEL = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE,
  weekday: 'short',
  day: 'numeric',
});

/** "Sat 09:46" in Europe/London. */
export function weekdayTime(epoch: number): string {
  return WEEKDAY_TIME.format(new Date(epoch * MS)).replace(',', '');
}

/** "15:10" in Europe/London. */
export function clockTime(epoch: number): string {
  return CLOCK.format(new Date(epoch * MS));
}

function epochOf(iso: string | null): number | null {
  if (iso === null) {
    return null;
  }
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : Math.floor(ms / MS);
}

/** The publisher's reset times jitter by a second (05:59:59 and 06:00:00); a window is its minute. */
function roundToMinute(epoch: number): number {
  return Math.round(epoch / MINUTE) * MINUTE;
}

export interface QuotaAccount {
  slot: number;
  /** False when the newest sample has no weekly reading (the account could not be read). */
  readable: boolean;
  /** The newest sample, whatever it holds. */
  latest: QuotaRow;
  /** The weekly window the newest readable sample is in; null when unreadable. */
  window: {start: number; end: number} | null;
  /** Percent of the weekly window used at the newest readable sample. */
  used: number | null;
  /** Used share over elapsed share of the window: above 1 is ahead of an even pace. */
  burn: number | null;
  /** Epoch seconds the weekly allowance runs out at the current burn, or null when it lasts. */
  exhaustedAt: number | null;
  /** Where the weekly allowance ends the window at the current burn (100 when it runs out). */
  endUsed: number | null;
  /** The newest readable sample's time. */
  readAt: number | null;
  fiveHour: QuotaWindow;
  fableWeek: QuotaWindow;
}

function readable(row: QuotaRow): boolean {
  return row.seven_day.percent_used !== null && epochOf(row.seven_day.resets_at) !== null;
}

function snapshotMatches(snapshot: QuotaSnapshot | null, used: number, end: number): boolean {
  if (!snapshot || snapshot.stale) {
    return false;
  }
  const week = snapshot.windows['seven_day'];
  if (week?.percent_remaining == null || week.resets_at == null) {
    return false;
  }
  return (
    Math.abs(PERCENT - week.percent_remaining - used) <= SNAPSHOT_MATCH_POINTS &&
    Math.abs(roundToMinute(week.resets_at) - end) <= MINUTE
  );
}

/**
 * One entry per account slot that has samples, by slot. Samples with no slot are not attributed to
 * any account (the publisher could not name theirs), so they draw nothing. The run-out time is the
 * quota gauge's own projection when its numbers are those of this account, else the same even
 * extrapolation the gauge uses: the used share carried on at the rate so far in the window.
 */
export function accountsOf(
  rows: readonly QuotaRow[],
  snapshot: QuotaSnapshot | null
): QuotaAccount[] {
  const bySlot = new Map<number, QuotaRow[]>();
  for (const row of rows) {
    if (row.slot !== null) {
      bySlot.set(row.slot, [...(bySlot.get(row.slot) ?? []), row]);
    }
  }
  return [...bySlot.entries()]
    .sort(([a], [b]) => a - b)
    .map(([slot, samples]): QuotaAccount => {
      const sorted = [...samples].sort((a, b) => a.ts - b.ts);
      const latest = sorted[sorted.length - 1];
      const newest = [...sorted].reverse().find(readable);
      const base = {slot, latest, fiveHour: latest.five_hour, fableWeek: latest.fable_week};
      if (!newest || !readable(latest)) {
        // Unreadable now: whatever it read before is history, not a current reading.
        return {
          ...base,
          readable: false,
          window: null,
          used: null,
          burn: null,
          exhaustedAt: null,
          endUsed: null,
          readAt: null,
        };
      }
      const used = newest.seven_day.percent_used ?? 0;
      const end = roundToMinute(epochOf(newest.seven_day.resets_at) ?? 0);
      const start = end - WEEK_SECONDS;
      const elapsed = Math.max(newest.ts - start, 0);
      const burn = elapsed > 0 ? used / PERCENT / (elapsed / WEEK_SECONDS) : null;
      let exhaustedAt: number | null = null;
      let endUsed: number | null = null;
      if (snapshotMatches(snapshot, used, end)) {
        exhaustedAt = snapshot?.projected_exhausted_at ?? null;
        if (snapshot?.runway_status !== 'projected_exhaustion') {
          exhaustedAt = null;
        }
      } else if (burn !== null && burn > 0 && used > 0) {
        exhaustedAt = Math.round(start + elapsed / (used / PERCENT));
      }
      if (exhaustedAt !== null && exhaustedAt >= end) {
        exhaustedAt = null;
      }
      if (exhaustedAt !== null) {
        endUsed = PERCENT;
      } else if (burn !== null) {
        endUsed = Math.min(PERCENT, burn * PERCENT);
      }
      return {
        ...base,
        readable: true,
        window: {start, end},
        used,
        burn,
        exhaustedAt,
        endUsed,
        readAt: newest.ts,
      };
    });
}

/** A readout line, one account: "74% used - 1.15x an even pace - runs out Sat 09:46" (brief: no pace). */
export function accountReadout(account: QuotaAccount, brief = false): string {
  if (!account.readable || account.used === null) {
    return 'unreadable';
  }
  const parts = [`${Math.round(account.used)}% used`];
  if (!brief && account.burn !== null) {
    parts.push(`${account.burn.toFixed(BURN_DECIMALS)}x an even pace`);
  }
  if (account.exhaustedAt !== null) {
    parts.push(`runs out ${weekdayTime(account.exhaustedAt)}`);
  } else if (account.window) {
    parts.push(`lasts to ${weekdayTime(account.window.end)}`);
  }
  return parts.join(' · ');
}

/** The accounts that can be read now, and the slots that cannot. */
export function splitAccounts(accounts: readonly QuotaAccount[]): {
  readable: QuotaAccount[];
  unreadable: number[];
} {
  return {
    readable: accounts.filter(a => a.readable),
    unreadable: accounts.filter(a => !a.readable).map(a => a.slot),
  };
}

/** "3, 4, 5" or "3": the slot numbers of the unreadable accounts. */
export function slotList(slots: readonly number[]): string {
  return slots.join(', ');
}

export interface BurnDown {
  spec: ChartSpec;
  /** The newest sample drawn, epoch seconds. */
  readAt: number;
}

const FORECAST_SUFFIX = ' forecast';
const IDEAL_LABEL = 'Even pace';
const LAST_WEEK_LABEL = 'Last week';

/**
 * The weekly burn-down of the readable accounts on one hourly axis from the window's start to its
 * reset: each account's used share, the even pace (a seventh a day), a dashed forecast from the
 * newest sample to the projected run-out (or the reset), and a reset marker at the right edge.
 * `withLastWeek` adds the previous window of each account, laid on the same axis, as history.
 */
export function burnDownOf(
  accounts: readonly QuotaAccount[],
  rows: readonly QuotaRow[],
  withLastWeek: boolean
): BurnDown | null {
  const readableNow = accounts.filter(a => a.readable && a.window);
  const first = readableNow[0];
  if (!first?.window) {
    return null;
  }
  // One axis for all: the first account's week. An account whose week sits elsewhere is not drawn.
  const {start, end} = first.window;
  const drawn = readableNow.filter(
    a =>
      a.window && Math.abs(a.window.start - start) <= HOUR && Math.abs(a.window.end - end) <= HOUR
  );
  const points = WEEK_HOURS + 1;
  const place = (ts: number, from: number): number => Math.round((ts - from) / HOUR);
  const series: ChartSpec['series'] = [];
  const dates = Array.from({length: points}, (_, i) =>
    new Date((start + i * HOUR) * MS).toISOString()
  );
  const labels = dates.map((iso, i) =>
    i % (DAY / HOUR) === 0 ? DAY_LABEL.format(new Date(iso)).replace(',', '') : ''
  );
  const titles = dates.map(iso => weekdayTime(Date.parse(iso) / MS));
  let readAt = 0;
  let step = 1;

  for (const account of drawn) {
    const own = rows.filter(r => r.slot === account.slot);
    const line = (ending: number, from: number): (number | null)[] => {
      const values: (number | null)[] = Array.from({length: points}, () => null);
      for (const row of own) {
        const used = row.seven_day.percent_used;
        const reset = epochOf(row.seven_day.resets_at);
        if (used === null || reset === null || Math.abs(roundToMinute(reset) - ending) > MINUTE) {
          continue;
        }
        const i = place(row.ts, from);
        if (i >= 0 && i < points) {
          values[i] = used;
        }
      }
      return values;
    };
    const current = line(account.window?.end ?? end, start);
    series.push({
      kind: 'line',
      label: `Slot ${account.slot}`,
      step,
      values: current,
      spanGaps: true,
      thin: true,
      noPoints: true,
    });
    const before = withLastWeek
      ? line((account.window?.end ?? end) - WEEK_SECONDS, start - WEEK_SECONDS)
      : [];
    if (before.some(v => v !== null)) {
      series.push({
        kind: 'line',
        label: `${LAST_WEEK_LABEL} (slot ${account.slot})`,
        step: 'neutral',
        values: before,
        spanGaps: true,
        thin: true,
        faint: true,
        noPoints: true,
      });
    }
    if (account.readAt !== null && account.used !== null && account.endUsed !== null) {
      const from = Math.min(place(account.readAt, start), points - 1);
      const stopAt = account.exhaustedAt ?? account.window?.end ?? end;
      const to = Math.min(Math.max(place(stopAt, start), from), points - 1);
      const forecast: (number | null)[] = Array.from({length: points}, () => null);
      forecast[from] = account.used;
      forecast[to] = account.endUsed;
      series.push({
        kind: 'line',
        label: drawn.length === 1 ? 'Forecast' : `Slot ${account.slot}${FORECAST_SUFFIX}`,
        step,
        values: forecast,
        spanGaps: true,
        dashed: true,
        noPoints: true,
      });
      readAt = Math.max(readAt, account.readAt);
    }
    step += 1;
  }

  series.push({
    kind: 'line',
    label: IDEAL_LABEL,
    step: 'neutral',
    values: Array.from({length: points}, (_, i) => (i / WEEK_HOURS) * PERCENT),
    thin: true,
    noPoints: true,
  });

  return {
    readAt,
    spec: {
      id: 'quota-burn-down',
      title: 'Weekly allowance',
      subtitle: 'Used share of the week against an even pace of a seventh a day',
      dates,
      labels,
      titles,
      series,
      format: 'percent',
      lines: [],
      band: null,
      yMax: PERCENT,
      markers: [{index: WEEK_HOURS, label: `Resets ${weekdayTime(end)}`}],
      readout: null,
    },
  };
}

/**
 * Where the week in progress is heading, percent used at its reset (100 when it runs out): the
 * highest `endUsed` of the readable accounts, since one account running dry is the week to act on.
 * Null when the feed holds no current reading to project from.
 */
export function weekForecast(payload: QuotaPayload | null): number | null {
  if (!payload || payload.status !== 'ok') {
    return null;
  }
  const ends = accountsOf(payload.rows, payload.snapshot)
    .map(a => a.endUsed)
    .filter((v): v is number => v !== null);
  return ends.length ? Math.max(...ends) : null;
}

/** A window's last sample must be this close to its reset for the window to count as seen to its end. */
const SEEN_HOURS = 6;
const RESET_SEEN_WITHIN = SEEN_HOURS * HOUR;
const TENTH = 10;

/**
 * The unused share of the weekly allowance at each weekly reset the feed's history covers: per
 * account slot, a window is its reset time (to the minute), its last sample's used share is what
 * was spent, and 100 minus that is what went unused. A window still running, one whose history
 * ends well before its reset, and a sample with no weekly reading are left out, never a zero.
 * Null when no window is complete.
 */
export function unusedAtResetOf(rows: readonly QuotaRow[], now: number): ChartSpec | null {
  const last = new Map<string, {slot: number; end: number; ts: number; used: number}>();
  for (const row of rows) {
    const reset = epochOf(row.seven_day.resets_at);
    const used = row.seven_day.percent_used;
    if (row.slot === null || reset === null || used === null) {
      continue;
    }
    const end = roundToMinute(reset);
    const key = `${row.slot}@${end}`;
    const seen = last.get(key);
    if (!seen || row.ts > seen.ts) {
      last.set(key, {slot: row.slot, end, ts: row.ts, used});
    }
  }
  const done = [...last.values()].filter(w => w.end <= now && w.end - w.ts <= RESET_SEEN_WITHIN);
  const ends = [...new Set(done.map(w => w.end))].sort((a, b) => a - b);
  if (!ends.length) {
    return null;
  }
  const slots = [...new Set(done.map(w => w.slot))].sort((a, b) => a - b);
  return {
    id: 'unused-at-reset',
    title: 'Unused allowance at each reset',
    subtitle:
      'The share of the weekly allowance left unspent when each week reset; the aim is to spend it all.',
    dates: ends.map(end => new Date(end * MS).toISOString()),
    labels: ends.map(end => DAY_LABEL.format(new Date(end * MS)).replace(',', '')),
    titles: ends.map(end => weekdayTime(end)),
    series: slots.map((slot, i): ChartSpec['series'][number] => ({
      kind: 'bars',
      label: slots.length === 1 ? 'Unused at reset' : `Slot ${slot}`,
      step: i + 1,
      values: ends.map(end => {
        const w = done.find(d => d.slot === slot && d.end === end);
        return w ? Math.round((PERCENT - w.used) * TENTH) / TENTH : null;
      }),
    })),
    format: 'percent',
    lines: [],
    band: null,
    yMax: PERCENT,
    readout: null,
  };
}
