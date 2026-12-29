// "This week": the life-side scoreboard, one block per ranked goal, from the publisher's
// `goal_outcomes` list on the status page (lifekit-stack#800: `{goal, outcomes: [{text, kind,
// ref, at}], landed_count, since}`, one entry per goal of `system/goals.md`, in rank order, the
// last 7 days). Every value is the publisher's; the page keeps its order and words it, an outcome's
// text read as a plain title (no web address or report path: its link is `ref`, else the first
// address in the text). A goal with nothing in 7 days is a zero in the same place, never a dropped
// row; a summary without the list says the publisher has not published it yet, never an empty block.

import {boardUrlIn, type FleetSummary, plainTitle, safeBoardUrl} from './fleet.model';

export interface GoalOutcome {
  text?: string | null;
  // pr, item, clip or finance: what the outcome is (not shown; the text says it).
  kind?: string | null;
  // Where the outcome lives: a URL when it has one.
  ref?: string | null;
  // When it landed: an ISO time or epoch seconds.
  at?: string | number | null;
}

export interface GoalOutcomes {
  goal?: string | null;
  outcomes?: GoalOutcome[] | null;
  landed_count?: number | null;
  since?: string | number | null;
}

export interface WeekOutcomeRow {
  key: string;
  text: string;
  // The outcome's link (http or https only): its ref, else the first address in its text; null
  // when neither carries one.
  url: string | null;
  // "Tue 24 Nov", null when the publisher sent no readable time.
  date: string | null;
}

export interface WeekGoal {
  key: string;
  name: string;
  // The publisher's landed_count as shown: "0" for a silent week, "-" when it sent none.
  count: string;
  outcomes: WeekOutcomeRow[];
}

export interface WeekView {
  // "since Mon 23 Nov", from the first goal's `since`; null when unreadable.
  since: string | null;
  goals: WeekGoal[];
}

export const WEEK_MISSING_TEXT = 'The publisher has not published goal outcomes yet.';

// An outcome whose text was nothing but an address or a report path: its link still shows.
const UNTITLED_OUTCOME = 'Untitled outcome';

const MS_PER_SECOND = 1000;

const DAY_FORMAT = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'Europe/London',
});

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** "Tue 24 Nov" (Europe/London) from an ISO time or epoch seconds; null when unreadable. */
function dayOf(value: unknown): string | null {
  let ms: number;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    ms = value * MS_PER_SECOND;
  } else if (typeof value === 'string' && value.trim()) {
    ms = Date.parse(value.trim());
  } else {
    return null;
  }
  return Number.isFinite(ms) ? DAY_FORMAT.format(ms) : null;
}

function countOf(value: unknown): string {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? String(value) : '-';
}

/** The published `goal_outcomes`, read from the status page only. */
function listOf(summary: FleetSummary): unknown {
  return (summary.status_page as {goal_outcomes?: unknown} | null | undefined)?.goal_outcomes;
}

/**
 * One block per published goal, in the publisher's rank order, each with its landed count and
 * outcome lines. Null when the status page carries no `goal_outcomes` list (not published yet,
 * no status page, or not readable); an empty list is a view with no goals.
 */
export function thisWeekOf(summary: FleetSummary): WeekView | null {
  const list = listOf(summary);
  if (!Array.isArray(list)) {
    return null;
  }
  const goals: WeekGoal[] = [];
  let since: string | null = null;
  for (const [index, raw] of list.entries()) {
    const entry = raw && typeof raw === 'object' ? (raw as GoalOutcomes) : null;
    const name = text(entry?.goal);
    if (!entry || !name) {
      continue;
    }
    since ??= dayOf(entry.since);
    const outcomes: WeekOutcomeRow[] = [];
    for (const [i, o] of (Array.isArray(entry.outcomes) ? entry.outcomes : []).entries()) {
      const line = o && typeof o === 'object' ? text(o.text) : null;
      if (line) {
        outcomes.push({
          key: `${index}:${i}`,
          text: plainTitle(line, UNTITLED_OUTCOME),
          url: safeBoardUrl(text(o.ref)) ?? boardUrlIn(line),
          date: dayOf(o.at),
        });
      }
    }
    goals.push({key: `${index}:${name}`, name, count: countOf(entry.landed_count), outcomes});
  }
  return {since: since ? `since ${since}` : null, goals};
}
