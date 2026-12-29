// What GET /api/fleet/metrics serves: the publisher's fleet-metrics-daily.v1 count rows, the last
// row per (date, home). A null number is a measurement that was not taken, never a zero.
import {askWaited} from '../fleet/fleet.model';

export interface MetricsRow {
  date: string;
  home: string;
  /** The UTC day is still in progress: every count is a floor. */
  partial: boolean;
  runs: number | null;
  first_pass_runs: number | null;
  fix_rounds: number | null;
  merged_prs: number | null;
  weighted_tokens: number | null;
  stall_task_hours: number | null;
  asks_new: {
    t0: number | null;
    t1: number | null;
    t2: number | null;
    untiered: number | null;
  } | null;
  ask_answer_hours_median: number | null;
  allowance_week_pct: number | null;
  five_hour_peak_pct: number | null;
  peak_workers: number | null;
  mem_available_min: number | null;
  swap_used_max: number | null;
  psi_some_max: number | null;
}

export interface MetricsPayload {
  schema: string;
  days: number;
  rows: MetricsRow[];
}

/** One UTC day, all homes together. */
export interface Day {
  date: string;
  partial: boolean;
  runs: number | null;
  firstPass: number | null;
  fixRounds: number | null;
  mergedPrs: number | null;
  tokens: number | null;
  stallHours: number | null;
  /** Asks first raised that day, every tier together. */
  asks: number | null;
  /** The median hours an ask waited for its answer, of the slowest home that day (a median has no sum). */
  answerHours: number | null;
  allowance: number | null;
  fiveHourPeak: number | null;
  peakWorkers: number | null;
  memAvailableMin: number | null;
  swapUsedMax: number | null;
  psiSomeMax: number | null;
}

// ---- days of the week, in the targets' own terms -------------------------------------------

export const TARGETS = {
  firstTryPct: 60,
  fixRoundsPerRun: 0.8,
} as const;

/** Days shown on the charts, and the extra lead-in the request carries so the first shown day has a full 7-day window. */
export const SHOWN_DAYS = 30;
/** The charts never narrow below a week, however young the history. */
export const MIN_SHOWN_DAYS = 7;
export const WINDOW_DAYS = 7;
export const HISTORY_DAYS = SHOWN_DAYS + WINDOW_DAYS - 1;
/** A window with fewer measured days than this is not a reading, only a glimpse. */
export const MIN_WINDOW_DAYS = 3;
/** The series label of a rolling 7-day line (drawn bold). */
export const ROLLING_LABEL = '7 days';

const MS_PER_DAY = 86_400_000;
const DATE_LENGTH = 10; // YYYY-MM-DD
const PERCENT = 100;
const TENTH = 10;
const RATE_DIGITS = 2;
const PANEL_COLOR_STEP = 3;
const KIB_PER_GIB = 1_048_576; // the capture stores kB (as /proc/meminfo does)
const MILLION = 1_000_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function shiftDate(date: string, delta: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + delta * MS_PER_DAY)
    .toISOString()
    .slice(0, DATE_LENGTH);
}

/** "Oct 12" for 2026-10-12. */
export function shortDate(date: string): string {
  const [, month, day] = date.split('-');
  return `${MONTHS[Number(month) - 1] ?? month} ${Number(day)}`;
}

// ---- aggregation across homes and days ------------------------------------------------------

/** The last element matching `test` (ES2023 `findLast`, which this target's lib lacks). */
export function lastWhere<T>(items: readonly T[], test: (item: T) => boolean): T | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (test(item)) {
      return item;
    }
  }
  return undefined;
}

function sumOf(values: (number | null)[]): number | null {
  const present = values.filter((v): v is number => v !== null);
  return present.length ? present.reduce((a, b) => a + b, 0) : null;
}

function maxOf(values: (number | null)[]): number | null {
  const present = values.filter((v): v is number => v !== null);
  return present.length ? Math.max(...present) : null;
}

function minOf(values: (number | null)[]): number | null {
  const present = values.filter((v): v is number => v !== null);
  return present.length ? Math.min(...present) : null;
}

/** One entry per UTC date with data, oldest first, the homes summed (peaks and pressure: the worst home). */
export function daysOf(rows: readonly MetricsRow[]): Day[] {
  const byDate = new Map<string, MetricsRow[]>();
  for (const row of rows) {
    byDate.set(row.date, [...(byDate.get(row.date) ?? []), row]);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, group]): Day => {
      const asks = (r: MetricsRow): number | null =>
        r.asks_new
          ? (r.asks_new.t0 ?? 0) +
            (r.asks_new.t1 ?? 0) +
            (r.asks_new.t2 ?? 0) +
            (r.asks_new.untiered ?? 0)
          : null;
      return {
        date,
        partial: group.some(r => r.partial),
        runs: sumOf(group.map(r => r.runs)),
        firstPass: sumOf(group.map(r => r.first_pass_runs)),
        fixRounds: sumOf(group.map(r => r.fix_rounds)),
        mergedPrs: sumOf(group.map(r => r.merged_prs)),
        tokens: sumOf(group.map(r => r.weighted_tokens)),
        stallHours: sumOf(group.map(r => r.stall_task_hours)),
        asks: sumOf(group.map(asks)),
        answerHours: maxOf(group.map(r => r.ask_answer_hours_median)),
        allowance: maxOf(group.map(r => r.allowance_week_pct)),
        fiveHourPeak: maxOf(group.map(r => r.five_hour_peak_pct)),
        peakWorkers: maxOf(group.map(r => r.peak_workers)),
        memAvailableMin: minOf(group.map(r => r.mem_available_min)),
        swapUsedMax: maxOf(group.map(r => r.swap_used_max)),
        psiSomeMax: maxOf(group.map(r => r.psi_some_max)),
      };
    });
}

/** The `WINDOW_DAYS` UTC days ending `end` that are complete (an in-progress day is a floor, so it never moves a window). */
function windowDays(days: readonly Day[], end: string): Day[] {
  const start = shiftDate(end, 1 - WINDOW_DAYS);
  return days.filter(d => !d.partial && d.date >= start && d.date <= end);
}

interface Ratio {
  num: number;
  den: number;
  /** Days that contributed. */
  days: number;
}

/**
 * Sum of numerators over sum of denominators across the window's days (the weekly report's
 * definition), never the mean of daily ratios. A day counts only when it measured both.
 */
function ratioOver(
  days: readonly Day[],
  num: (d: Day) => number | null,
  den: (d: Day) => number | null
): Ratio | null {
  const used = days.filter(d => num(d) !== null && den(d) !== null);
  if (!used.length) {
    return null;
  }
  return {
    num: used.reduce((s, d) => s + (num(d) ?? 0), 0),
    den: used.reduce((s, d) => s + (den(d) ?? 0), 0),
    days: used.length,
  };
}

function rolling(
  days: readonly Day[],
  end: string,
  num: (d: Day) => number | null,
  den: (d: Day) => number | null,
  scale = 1
): number | null {
  const r = ratioOver(windowDays(days, end), num, den);
  return r && r.days >= MIN_WINDOW_DAYS && r.den > 0 ? (r.num / r.den) * scale : null;
}

// ---- tiles ----------------------------------------------------------------------------------

export type Reading = 'tighten?' | 'keep' | 'adjust or act' | 'fix measurement';

export type TileId = 'first-try' | 'fix-rounds' | 'allowance';

export interface Tile {
  id: TileId;
  label: string;
  /** The rolling value ("46.6%"), or "-" when it cannot be measured. */
  current: string;
  /** Last week's value; "-" for the allowance, which has no week-on-week reading. */
  lastWeek: string;
  /** The target ("> 60%"); null for the allowance, which has none (policy P7: spend all of it). */
  target: string | null;
  /** What `current` is (a rolling week, or the latest reading). */
  basis: string;
  /** The one-word suggestion; null for the allowance, which has no target to judge. */
  reading: Reading | null;
  /** The rolling value on each day the charts span, oldest first (null: not measured). Empty: no trend. */
  trend: (number | null)[];
  /** The allowance's forecast use at its reset ("62%"), or "-"; null on a target tile. */
  forecast: string | null;
  /** The allowance's forecast unused share at its reset ("38%"), or "-"; null on a target tile. */
  unused: string | null;
}

interface Measure {
  value: number;
  /** Whether the target is met. */
  met: boolean;
  text: string;
}

interface TargetDef {
  id: 'first-try' | 'fix-rounds';
  label: string;
  target: string;
  basis: string;
  /** The measure for the window ending `end`, or null when it cannot be measured. */
  measure: (days: readonly Day[], end: string) => Measure | null;
}

const pct1 = (v: number): string => `${v.toFixed(1)}%`;

const TARGET_DEFS: TargetDef[] = [
  {
    id: 'first-try',
    label: 'First-try pass',
    target: `> ${TARGETS.firstTryPct}%`,
    basis: 'rolling 7 days',
    measure: (days, end) => {
      const v = rolling(
        days,
        end,
        d => d.firstPass,
        d => d.runs,
        PERCENT
      );
      return v === null
        ? null
        : {
            value: v,
            met: v > TARGETS.firstTryPct,
            text: pct1(v),
          };
    },
  },
  {
    id: 'fix-rounds',
    label: 'Fix rounds per run',
    target: `< ${TARGETS.fixRoundsPerRun}`,
    basis: 'rolling 7 days',
    measure: (days, end) => {
      const v = rolling(
        days,
        end,
        d => d.fixRounds,
        d => d.runs
      );
      return v === null
        ? null
        : {
            value: v,
            met: v < TARGETS.fixRoundsPerRun,
            text: v.toFixed(RATE_DIGITS),
          };
    },
  },
];

/** The last UTC date with a finished day, which every rolling window ends on. */
function lastComplete(days: readonly Day[]): string | null {
  return lastWhere(days, d => !d.partial)?.date ?? null;
}

/**
 * Met two weeks running: "tighten?". Met this week only: "keep". A missed target is never "keep",
 * whatever the history: "adjust or act". Nothing to measure: "fix measurement". Only a suggestion.
 */
export function readingOf(cur: Measure | null, prev: Measure | null): Reading {
  if (cur === null) {
    return 'fix measurement';
  }
  if (cur.met && prev?.met) {
    return 'tighten?';
  }
  return cur.met ? 'keep' : 'adjust or act';
}

/**
 * The calendar dates the charts span: from the first day with data (at least `MIN_SHOWN_DAYS`, at
 * most `SHOWN_DAYS`) to the newest.
 */
export function axisOf(days: readonly Day[]): string[] {
  const start = days.at(0)?.date;
  const end = days.at(-1)?.date;
  if (!start || !end) {
    return [];
  }
  const span = Math.round((Date.parse(end) - Date.parse(start)) / MS_PER_DAY) + 1;
  const count = Math.min(SHOWN_DAYS, Math.max(MIN_SHOWN_DAYS, span));
  return Array.from({length: count}, (_, i) => shiftDate(end, i - count + 1));
}

/**
 * The first-try and fix-rounds tiles (a target, a one-word suggestion and a trend line of the
 * rolling week) and the allowance tile. The allowance has no target and no verdict: the fleet
 * is meant to spend the whole allowance (policy P7), so it shows the latest reading, where the
 * week in progress is forecast to end (`forecast`, percent used at the reset, 100 when it runs
 * out, from the quota feed; null when there is none) and what is then left unused.
 */
export function tilesOf(days: readonly Day[], forecast: number | null = null): Tile[] {
  const end = lastComplete(days);
  const dates = axisOf(days);
  const targets = TARGET_DEFS.map((def): Tile => {
    const at = (back: number): Measure | null =>
      end ? def.measure(days, shiftDate(end, -back)) : null;
    const cur = at(0);
    const prev = at(WINDOW_DAYS);
    return {
      id: def.id,
      label: def.label,
      current: cur?.text ?? '-',
      lastWeek: prev?.text ?? '-',
      target: def.target,
      basis: def.basis,
      reading: readingOf(cur, prev),
      trend: dates.map(date => def.measure(days, date)?.value ?? null),
      forecast: null,
      unused: null,
    };
  });
  // The allowance is a reading, not a window: the latest one, even from a day in progress.
  const used = lastWhere(days, d => d.allowance !== null)?.allowance ?? null;
  const allowance: Tile = {
    id: 'allowance',
    label: 'Weekly allowance',
    current: used === null ? '-' : `${Math.round(used)}%`,
    lastWeek: '-',
    target: null,
    basis: 'used, latest reading',
    reading: null,
    trend: [],
    forecast: forecast === null ? '-' : `${Math.round(forecast)}%`,
    unused: forecast === null ? '-' : `${Math.round(PERCENT - forecast)}%`,
  };
  return [...targets, allowance];
}

// ---- charts ---------------------------------------------------------------------------------

export type ValueFormat = 'percent' | 'rate' | 'count' | 'perDay' | 'tokens' | 'hours' | 'gb';

export function formatValue(format: ValueFormat, v: number): string {
  switch (format) {
    case 'percent':
      return `${Number.isInteger(v) ? v : v.toFixed(1)}%`;
    case 'rate':
      return v.toFixed(RATE_DIGITS);
    case 'perDay':
      return `${v.toFixed(1)}/day`;
    case 'tokens':
      return `${(v / MILLION).toFixed(1)}M`;
    case 'hours':
      return `${v.toFixed(1)} h`;
    case 'gb':
      return `${v.toFixed(1)} GiB`;
    default:
      return String(Math.round(v * TENTH) / TENTH);
  }
}

export interface ChartSeries {
  kind: 'dots' | 'line' | 'bars';
  label: string;
  /** Series colour step: 1 is the accent; `neutral` is the muted step. */
  step: number | 'neutral';
  values: (number | null)[];
  stack?: string;
  axis?: 'left' | 'right';
  /** Per point: this day is still in progress (drawn hollow). */
  partial?: boolean[];
  /** Per point: what the tooltip adds ("12 runs"). */
  notes?: (string | null)[];
  format?: ValueFormat;
  /** Draw the line dashed (a forecast). */
  dashed?: boolean;
  /** Draw a line with no point marks. */
  noPoints?: boolean;
  /** Draw a line at the thin width even when it is the rolling line. */
  thin?: boolean;
  /** Draw a line faded (history behind the current reading). */
  faint?: boolean;
  /** Join the points across gaps (an hourly line with missed hours). */
  spanGaps?: boolean;
}

export interface ChartSpec {
  id: string;
  title: string;
  subtitle: string;
  dates: string[];
  series: ChartSeries[];
  format: ValueFormat;
  rightFormat?: ValueFormat;
  /** Dashed horizontal target lines. */
  lines: {value: number; label: string}[];
  /** A shaded target band. */
  band: {min: number; max: number; label: string} | null;
  yMax?: number;
  /** One line of readout under the chart, or null. */
  readout: string | null;
  /** Per point axis label, replacing the date; an empty one draws no tick label. */
  labels?: string[];
  /** Per point tooltip title, replacing the date. */
  titles?: string[];
  /** Vertical markers at a point (a window's reset). */
  markers?: {index: number; label: string}[];
}

class Grid {
  private readonly byDate: Map<string, Day>;

  constructor(
    public readonly days: readonly Day[],
    public readonly dates: readonly string[]
  ) {
    this.byDate = new Map(days.map(d => [d.date, d]));
  }

  public get partial(): boolean[] {
    return this.dates.map(d => this.byDate.get(d)?.partial ?? false);
  }

  public daily(value: (d: Day) => number | null): (number | null)[] {
    return this.dates.map(d => {
      const day = this.byDate.get(d);
      return day ? value(day) : null;
    });
  }

  /** A day's ratio; null when the denominator is missing or zero. */
  public dailyRatio(
    num: (d: Day) => number | null,
    den: (d: Day) => number | null,
    scale = 1
  ): (number | null)[] {
    return this.daily(d => {
      const [n, m] = [num(d), den(d)];
      return n === null || m === null || m === 0 ? null : (n / m) * scale;
    });
  }

  public rolling(
    num: (d: Day) => number | null,
    den: (d: Day) => number | null,
    scale = 1
  ): (number | null)[] {
    return this.dates.map(date => rolling(this.days, date, num, den, scale));
  }
}

const round1 = (v: number | null): number | null =>
  v === null ? null : Math.round(v * TENTH) / TENTH;

function dots(
  label: string,
  step: number,
  grid: Grid,
  values: (number | null)[],
  notes?: (string | null)[]
): ChartSeries {
  return {kind: 'dots', label, step, values, partial: grid.partial, notes};
}

function runNotes(grid: Grid): (string | null)[] {
  return grid.daily(d => d.runs).map(n => (n === null ? null : `${n} runs`));
}

/** The three panels that carry a target. */
export function targetPanels(days: readonly Day[], dates: readonly string[]): ChartSpec[] {
  const grid = new Grid(days, dates);
  const windowNote = 'dots are days, the line is the rolling 7 days';
  return [
    {
      id: 'first-try',
      title: 'First-try pass',
      subtitle: `Runs with no fix round. Target above ${TARGETS.firstTryPct}%; ${windowNote}.`,
      dates: [...dates],
      format: 'percent',
      yMax: 100,
      lines: [{value: TARGETS.firstTryPct, label: `target ${TARGETS.firstTryPct}%`}],
      band: null,
      readout: null,
      series: [
        dots(
          'Day',
          1,
          grid,
          grid
            .dailyRatio(
              d => d.firstPass,
              d => d.runs,
              PERCENT
            )
            .map(round1),
          runNotes(grid)
        ),
        {
          kind: 'line',
          label: ROLLING_LABEL,
          step: 1,
          values: grid
            .rolling(
              d => d.firstPass,
              d => d.runs,
              PERCENT
            )
            .map(round1),
        },
      ],
    },
    {
      id: 'fix-rounds',
      title: 'Fix rounds per run',
      subtitle: `Target under ${TARGETS.fixRoundsPerRun}; ${windowNote}.`,
      dates: [...dates],
      format: 'rate',
      lines: [{value: TARGETS.fixRoundsPerRun, label: `target ${TARGETS.fixRoundsPerRun}`}],
      band: null,
      readout: null,
      series: [
        dots(
          'Day',
          1,
          grid,
          grid.dailyRatio(
            d => d.fixRounds,
            d => d.runs
          ),
          runNotes(grid)
        ),
        {
          kind: 'line',
          label: ROLLING_LABEL,
          step: 1,
          values: grid.rolling(
            d => d.fixRounds,
            d => d.runs
          ),
        },
      ],
    },
    {
      id: 'allowance',
      title: 'Weekly allowance',
      subtitle:
        "End-of-day reading of the weekly quota, with the day's five-hour peak. No target: the aim is to spend it all.",
      dates: [...dates],
      format: 'percent',
      yMax: 100,
      lines: [],
      band: null,
      readout: null,
      series: [
        dots(
          'Five-hour peak',
          PANEL_COLOR_STEP,
          grid,
          grid.daily(d => d.fiveHourPeak)
        ),
        {
          kind: 'line',
          label: 'Week used',
          step: 1,
          values: grid.daily(d => d.allowance),
          partial: grid.partial,
        },
      ],
    },
  ];
}

/** What the answer-time panel reads from the fleet summary: how many calls are open and how long the oldest has waited. */
export interface OpenCalls {
  open: number;
  /** Days the oldest open call has waited; null when no open call says. */
  oldestDays: number | null;
}

/** "Oldest open call: 3 days", or why there is none to name. */
export function oldestCallReadout(calls: OpenCalls | null): string | null {
  if (calls === null) {
    return null;
  }
  if (calls.open === 0) {
    return 'No call is open.';
  }
  return calls.oldestDays === null
    ? `${calls.open} open, how long the oldest has waited is not published.`
    : `Oldest open call: ${askWaited(calls.oldestDays)}.`;
}

/**
 * Peak workers, swap and memory pressure of the newest day that has any, as the one line that
 * replaced their chart; null when no day has a reading.
 */
export function pressureLine(days: readonly Day[]): string | null {
  const latest = lastWhere(
    days,
    d => d.peakWorkers !== null || d.memAvailableMin !== null || d.swapUsedMax !== null
  );
  if (!latest) {
    return null;
  }
  const bits = [
    latest.peakWorkers === null ? null : `most workers at once ${latest.peakWorkers}`,
    latest.swapUsedMax === null
      ? null
      : `swap in use ${formatValue('gb', latest.swapUsedMax / KIB_PER_GIB)}`,
    latest.memAvailableMin === null
      ? null
      : `lowest free memory ${formatValue('gb', latest.memAvailableMin / KIB_PER_GIB)}`,
    latest.psiSomeMax === null ? null : `memory stall peak ${latest.psiSomeMax}%`,
  ].filter((bit): bit is string => bit !== null);
  return `Load on ${shortDate(latest.date)}: ${bits.join(', ')}.`;
}

/** What the numbers with no target add around them: the fleet summary's open calls and the quota feed's resets. */
export interface OtherInputs {
  openCalls: OpenCalls | null;
  /** The unused allowance at each weekly reset, drawn by the quota model; null when the feed has none. */
  unusedAtReset: ChartSpec | null;
}

/** The numbers that carry no target. */
export function otherPanels(
  days: readonly Day[],
  dates: readonly string[],
  extra: OtherInputs = {openCalls: null, unusedAtReset: null}
): ChartSpec[] {
  const grid = new Grid(days, dates);
  return [
    {
      id: 'asks',
      title: 'Asks per day',
      subtitle: 'New asks to the captain; the line is the rolling 7 days.',
      dates: [...dates],
      format: 'count',
      lines: [],
      band: null,
      readout: null,
      series: [
        {
          kind: 'bars',
          label: 'Day',
          step: 1,
          values: grid.daily(d => d.asks),
          partial: grid.partial,
        },
        {
          kind: 'line',
          label: ROLLING_LABEL,
          step: 2,
          format: 'perDay',
          values: grid
            .rolling(
              d => d.asks,
              d => (d.asks === null ? null : 1)
            )
            .map(round1),
        },
      ],
    },
    {
      id: 'answer-time',
      title: 'Median answer time',
      subtitle:
        'Hours from an ask being raised to its answer, the median of that day (the slowest home when more than one).',
      dates: [...dates],
      format: 'hours',
      lines: [],
      band: null,
      readout: oldestCallReadout(extra.openCalls),
      series: [
        {
          kind: 'bars',
          label: 'Median answer time',
          step: 1,
          values: grid.daily(d => d.answerHours).map(round1),
          partial: grid.partial,
        },
      ],
    },
    ...(extra.unusedAtReset ? [extra.unusedAtReset] : []),
    {
      id: 'tokens',
      title: 'Weighted tokens per merged PR',
      subtitle:
        'Price-weighted tokens over merged non-release PRs; the line is the rolling 7 days.',
      dates: [...dates],
      format: 'tokens',
      lines: [],
      band: null,
      readout: null,
      series: [
        dots(
          'Day',
          1,
          grid,
          grid.dailyRatio(
            d => d.tokens,
            d => d.mergedPrs
          ),
          grid.daily(d => d.mergedPrs).map(n => (n === null ? null : `${n} PRs`))
        ),
        {
          kind: 'line',
          label: ROLLING_LABEL,
          step: 1,
          values: grid.rolling(
            d => d.tokens,
            d => d.mergedPrs
          ),
        },
      ],
    },
    {
      id: 'stall',
      title: 'Stall task-hours per day',
      subtitle:
        'Hours tasks spent blocked or waiting on a decision, by the day the wait ended; the line is the rolling 7 days.',
      dates: [...dates],
      format: 'hours',
      lines: [],
      band: null,
      readout: null,
      series: [
        {
          kind: 'bars',
          label: 'Day',
          step: 1,
          values: grid.daily(d => d.stallHours),
          partial: grid.partial,
        },
        {
          kind: 'line',
          label: ROLLING_LABEL,
          step: 2,
          values: grid
            .rolling(
              d => d.stallHours,
              d => (d.stallHours === null ? null : 1)
            )
            .map(round1),
        },
      ],
    },
  ];
}
