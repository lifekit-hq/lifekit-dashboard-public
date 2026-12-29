// The Calls page's measures strip: the summary's `status_page.decision_measures` key (lifekit-stack
// scripts/fleet-publisher/README.md "Decision measures"), decision 0017's three measures for this
// week and the last completed one: calls that reached the owner (against the target, split by who
// filed them and where from), how often the recommendation was picked, and the reversals. Every
// number is the publisher's; the page only words it. A missing value is "unknown", never 0: a
// week the publisher could not read has no counts, and a week no decision record reaches back to
// has every count null.

import {type FleetSummary, homeLabel} from '../fleet/fleet.model';

export interface DecisionMeasuresTarget {
  measure?: string | null;
  under_per_week?: number | null;
  /** The date the target is due, `YYYY-MM-DD`. */
  by?: string | null;
  decision?: string | null;
}

export interface DecisionMeasuresWeek {
  read?: boolean;
  reason?: string | null;
  /** ISO week, `YYYY-Www`. */
  week?: string | null;
  from?: string | null;
  to?: string | null;
  /** False while the week is running: its counts are "so far". */
  complete?: boolean | null;
  /** False for a week no decision record reaches back to: every count is then null. */
  recorded?: boolean | null;
  reached_him?: number | null;
  reached_him_by_actor?: Record<string, number> | null;
  reached_him_by_home?: Record<string, number> | null;
  answered?: number | null;
  picked_recommendation?: number | null;
  recommendation_pick_rate?: number | null;
  reversals?: number | null;
}

export interface DecisionMeasures {
  read?: boolean;
  reason?: string | null;
  source?: string | null;
  target?: DecisionMeasuresTarget | null;
  this_week?: DecisionMeasuresWeek | null;
  last_week?: DecisionMeasuresWeek | null;
}

export const UNKNOWN = 'unknown';

/** One origin of the calls that reached the owner: who filed them or where they came from. */
export interface OriginCell {
  /** What the key is: "Filed by" an actor, or "From" a home. */
  group: 'Filed by' | 'From';
  label: string;
  count: number;
}

export interface MeasureWeekView {
  /** "This week" or "Last week". */
  title: string;
  /** The week's own words: "2026-W50, 7 to 13 Dec, so far"; null when the week has no dates. */
  period: string | null;
  /** Calls that reached the owner, `7 / 10` against the target (just the count with none). */
  reached: string;
  /** `3 of 4`: the answers that took the recommendation of those whose recommendation is known. */
  picked: string;
  /** The owner's reversals dated in the week. */
  reversed: string;
  /** Whether the reached count is under the target: null when either is unknown. */
  underTarget: boolean | null;
  origins: OriginCell[];
  /** Why the week has no figures (unread, or no record reaches back to it); null otherwise. */
  gap: string | null;
}

export interface DecisionMeasuresView {
  /** False when the publisher sent no key: nothing is shown but the gap line. */
  published: boolean;
  thisWeek: MeasureWeekView;
  lastWeek: MeasureWeekView;
  /** "Target: under 10 a week by 21 Dec 2026 (decision 0017)"; null with no target. */
  target: string | null;
  /** The publisher's reasons for what it could not read, each once. */
  reasons: string[];
}

const DAY = new Intl.DateTimeFormat('en-GB', {timeZone: 'UTC', day: 'numeric', month: 'short'});
const DAY_YEAR = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const WEEK = /^\d{4}-W\d{2}$/;

/** A non-negative whole number, else null: a string, NaN, a negative or a fraction is unknown. */
function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function object<T extends object>(value: unknown): T | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as T) : null;
}

function dayOf(date: string | null | undefined, format: Intl.DateTimeFormat): string | null {
  return date && DATE.test(date) ? format.format(new Date(`${date}T00:00:00Z`)) : null;
}

function targetOf(target: DecisionMeasuresTarget | null): number | null {
  return count(target?.under_per_week);
}

function originsOf(week: DecisionMeasuresWeek): OriginCell[] {
  const cells = (group: OriginCell['group'], by: unknown): OriginCell[] => {
    const entries = object<Record<string, unknown>>(by);
    return Object.entries(entries ?? {}).flatMap(([label, n]) => {
      const value = count(n);
      return value === null ? [] : [{group, label, count: value}];
    });
  };
  return [
    ...cells('Filed by', week.reached_him_by_actor),
    ...cells('From', week.reached_him_by_home).map(c => ({
      ...c,
      label: homeLabel(c.label) ?? c.label,
    })),
  ];
}

function periodOf(week: DecisionMeasuresWeek): string | null {
  const name = week.week && WEEK.test(week.week) ? week.week : null;
  const from = dayOf(week.from, DAY);
  const to = dayOf(week.to, DAY);
  const span = from && to ? `${from} to ${to}` : null;
  const parts = [name, span, week.complete === false ? 'so far' : null].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

function weekOf(
  title: string,
  raw: DecisionMeasuresWeek | null | undefined,
  target: number | null,
  missing: string
): MeasureWeekView {
  const week = object<DecisionMeasuresWeek>(raw);
  const empty = {
    title,
    period: null,
    reached: UNKNOWN,
    picked: UNKNOWN,
    reversed: UNKNOWN,
    underTarget: null,
    origins: [],
  };
  if (!week || week.read !== true) {
    const reason = typeof week?.reason === 'string' && week.reason ? week.reason : missing;
    return {...empty, gap: `${title} is unknown: ${reason}`};
  }
  const reached = count(week.reached_him);
  const answered = count(week.answered);
  const picked = count(week.picked_recommendation);
  const reversals = count(week.reversals);
  const gap =
    week.recorded === true
      ? null
      : `${title}: no decision record reaches back to this week, so there are no figures`;
  return {
    title,
    period: periodOf(week),
    reached:
      reached === null ? UNKNOWN : target === null ? String(reached) : `${reached} / ${target}`,
    picked: picked !== null && answered !== null ? `${picked} of ${answered}` : UNKNOWN,
    reversed: reversals === null ? UNKNOWN : String(reversals),
    underTarget: reached === null || target === null ? null : reached < target,
    origins: originsOf(week),
    gap,
  };
}

function targetText(target: DecisionMeasuresTarget | null): string | null {
  const limit = targetOf(target);
  if (limit === null) {
    return null;
  }
  const by = dayOf(target?.by, DAY_YEAR);
  const decision = target?.decision ? ` (decision ${target.decision})` : '';
  return `Target: under ${limit} calls a week${by ? ` by ${by}` : ''}${decision}`;
}

/** The key, or null when the summary carries none (or something that is not an object). */
export function decisionMeasuresBlockOf(summary: FleetSummary): DecisionMeasures | null {
  return object<DecisionMeasures>(summary.status_page?.decision_measures);
}

export function decisionMeasuresOf(summary: FleetSummary): DecisionMeasuresView {
  const block = decisionMeasuresBlockOf(summary);
  const target = object<DecisionMeasuresTarget>(block?.target);
  const limit = targetOf(target);
  const missing = block
    ? 'the fleet publisher did not read it'
    : 'the fleet publisher has not published the decision measures';
  const thisWeek = weekOf('This week', block?.this_week, limit, missing);
  const lastWeek = weekOf('Last week', block?.last_week, limit, missing);
  const reasons: string[] = [];
  if (block && block.read !== true && typeof block.reason === 'string' && block.reason) {
    reasons.push(block.reason);
  }
  return {
    published: block !== null,
    thisWeek,
    lastWeek,
    target: targetText(target),
    reasons,
  };
}
