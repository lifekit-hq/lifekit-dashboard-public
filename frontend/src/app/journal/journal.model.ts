/** What the backend sends for a counter the publisher could not read. Never a zero. */
export const UNAVAILABLE = 'unavailable';

export type Reading<T> = T | typeof UNAVAILABLE;

export interface JournalTaken {
  total: number;
  by_ruling: Record<string, number>;
}

/** One finished UTC day of the publisher's activity journal (GET /api/fleet/journal). */
export interface JournalRow {
  date: string;
  merged_prs_by_repo: Reading<Record<string, number>>;
  decisions_owner: Reading<number>;
  decisions_taken_for_owner: Reading<JournalTaken>;
  failed_tasks: Reading<number>;
  red_ci_runs: Reading<number>;
  stalled_task_hours: Reading<number>;
  fleet_weighted_tokens: Reading<number>;
  devclaw_sessions: Reading<number>;
  openclaw_runs: Reading<number>;
  openclaw_errors: Reading<number>;
}

export interface RetroLink {
  from: string;
  to: string;
  url: string;
}

export interface JournalPayload {
  schema: string;
  status: 'ok' | 'empty';
  /** Oldest first. */
  days: JournalRow[];
  retro: RetroLink | null;
}

/** Whether a response body has the journal's shape. */
export function isJournalPayload(payload: unknown): payload is JournalPayload {
  const p = payload as Partial<JournalPayload> | null;
  return !!p && typeof p === 'object' && Array.isArray(p.days) && typeof p.status === 'string';
}

/** A table cell: its text, or that the publisher could not read it. */
export interface Cell {
  /** The value in words; the literal "unavailable" when the publisher could not read it. */
  text: string;
  unavailable: boolean;
  /** A second line (a per-repo or per-rule breakdown), when there is one. */
  detail: string | null;
}

export interface JournalRowView {
  date: string;
  cells: {key: string; label: string; cell: Cell}[];
}

const NUMBERS = new Intl.NumberFormat('en-GB', {maximumFractionDigits: 1});

const MISSING: Cell = {text: UNAVAILABLE, unavailable: true, detail: null};

function isReading<T>(value: Reading<T> | undefined | null): value is T {
  return value !== UNAVAILABLE && value !== undefined && value !== null;
}

function numberCell(value: Reading<number> | undefined): Cell {
  return typeof value === 'number' && Number.isFinite(value)
    ? {text: NUMBERS.format(value), unavailable: false, detail: null}
    : MISSING;
}

/** `a 3, b 1`: the biggest first, ties by name. */
function breakdown(map: Record<string, number>, short: (key: string) => string): string | null {
  const parts = Object.entries(map)
    .filter(([, n]) => n > 0)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .map(([key, n]) => `${short(key)} ${NUMBERS.format(n)}`);
  return parts.length ? parts.join(', ') : null;
}

/** `lifekit-hq/lifekit-dashboard` reads `lifekit-dashboard`. */
function repoName(repo: string): string {
  return repo.slice(repo.lastIndexOf('/') + 1);
}

function mergedCell(value: JournalRow['merged_prs_by_repo'] | undefined): Cell {
  if (!isReading(value) || typeof value !== 'object') {
    return MISSING;
  }
  const total = Object.values(value).reduce((sum, n) => sum + n, 0);
  return {text: NUMBERS.format(total), unavailable: false, detail: breakdown(value, repoName)};
}

function takenCell(value: JournalRow['decisions_taken_for_owner'] | undefined): Cell {
  if (!isReading(value) || typeof value !== 'object' || typeof value.total !== 'number') {
    return MISSING;
  }
  return {
    text: NUMBERS.format(value.total),
    unavailable: false,
    detail: breakdown(value.by_ruling ?? {}, key => key),
  };
}

/** The 14 shown days, newest first, every field of each as a labelled cell. */
export function journalRowsOf(payload: JournalPayload, limit = 14): JournalRowView[] {
  return [...payload.days]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, limit)
    .map(row => ({
      date: row.date,
      cells: [
        {key: 'merged', label: 'PRs merged', cell: mergedCell(row.merged_prs_by_repo)},
        {key: 'decisions', label: 'Decisions made', cell: numberCell(row.decisions_owner)},
        {key: 'taken', label: 'Taken for you', cell: takenCell(row.decisions_taken_for_owner)},
        {key: 'failed', label: 'Failed tasks', cell: numberCell(row.failed_tasks)},
        {key: 'redci', label: 'Red CI runs', cell: numberCell(row.red_ci_runs)},
        {key: 'stalled', label: 'Stalled task-hours', cell: numberCell(row.stalled_task_hours)},
        {key: 'devclaw', label: 'DevClaw goals run', cell: numberCell(row.devclaw_sessions)},
        {key: 'oc-runs', label: 'OpenClaw runs', cell: numberCell(row.openclaw_runs)},
        {key: 'oc-errors', label: 'OpenClaw errors', cell: numberCell(row.openclaw_errors)},
        {
          key: 'spend',
          label: 'Fleet spend (weighted tokens)',
          cell: numberCell(row.fleet_weighted_tokens),
        },
      ],
    }));
}

const DAY_FORMAT = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** `2026-11-18` reads `Wed 18 Nov` (the journal's days are UTC days). */
export function dayLabel(date: string): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? date : DAY_FORMAT.format(parsed);
}
