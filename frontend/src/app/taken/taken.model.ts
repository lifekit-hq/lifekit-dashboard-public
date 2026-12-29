import {homeLabel, STALE_AFTER_SECONDS} from '../fleet/fleet.model';
import {sinceText} from '../screens/screens.model';

/** One action the fleet took under a standing ruling instead of asking (GET /api/fleet/taken). */
export interface TakenAction {
  /** The publisher's stable id (`p16-<hex>`). */
  id: string;
  /** Epoch seconds the action was taken. */
  ts: number;
  /** The standing ruling it was taken under: `P8`, `Q3`, `Tier 1`. */
  ruling: string;
  subject: string;
  outcome: string;
  /** `<outcome> <subject> (<ruling>)`, the action in one line. */
  line: string;
  home_id: string | null;
}

export interface TakenPayload {
  schema: string;
  status: 'ok' | 'empty';
  /** Epoch seconds the publisher wrote the feed; null when nothing is published. */
  generated_epoch: number | null;
  items: TakenAction[];
}

/** Whether a response body has the feed's shape. */
export function isTakenPayload(payload: unknown): payload is TakenPayload {
  const p = payload as Partial<TakenPayload> | null;
  return !!p && typeof p === 'object' && Array.isArray(p.items) && typeof p.status === 'string';
}

/** The publisher's outcome words in plain ones; an outcome not listed here is shown as sent. */
const OUTCOME_WORDS: Record<string, string> = {
  blocked: 'message held back',
  'thread-ask': 'asked in the thread',
  'self-answered': 'answered itself',
  'denied-channel': 'channel refused',
  'refused-ruled': 'refused under the rule',
  'refused-repeat': 'repeat refused',
  'file-failed': 'filing failed',
  'captain-pushback': 'captain pushed back',
  leak: 'leak caught',
  filed: 'filed',
  answered: 'answered',
  taken: 'done',
  self: 'decided itself',
};

/** An outcome in plain words (`blocked` reads "message held back"). */
export function outcomeText(outcome: string): string {
  return OUTCOME_WORDS[outcome] ?? outcome;
}

/** A ruling's file part (before any `#`): a name with an extension such as `.md`. */
const FILE_NAME = /\.[A-Za-z][A-Za-z0-9]*$/;

/**
 * The rule's short name, no file path: `agent-behavior.md#P16` reads `P16`, a file alone
 * (`system/decision-matrix.md`) reads its name without the extension, and anything after a `;` is
 * dropped. A ruling that is not a file (`P8`, `lifekit-hq/lifekit-stack#804 Q2`) stays as sent.
 */
export function ruleName(ruling: string): string {
  const text = ruling.split(';')[0].trim();
  const at = text.indexOf('#');
  const file = (at >= 0 ? text.slice(0, at) : text).trim();
  if (!FILE_NAME.test(file)) {
    return text;
  }
  const anchor = at >= 0 ? text.slice(at + 1).trim() : '';
  return anchor || (file.split('/').pop() ?? file).replace(FILE_NAME, '');
}

/** The rule as shown beside an outcome; empty when it only repeats the outcome (`self-answered`). */
export function ruleText(item: Pick<TakenAction, 'ruling' | 'outcome'>): string {
  const rule = ruleName(item.ruling);
  return rule === item.outcome ? '' : rule;
}

/** The line under a subject: what happened, under which rule, where, and how long ago. */
export function metaLine(item: TakenAction, nowEpoch: number): string {
  return [
    outcomeText(item.outcome),
    ruleText(item),
    homeLabel(item.home_id),
    sinceText(item.ts, nowEpoch),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** One entry of the list: a single line, or several of one rule and outcome on one day. */
export interface TakenGroup {
  key: string;
  items: TakenAction[];
}

const MS_PER_SECOND = 1000;
const LONDON_DAY = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/London'});

/**
 * Folds repeats of one rule with one outcome on one day (Europe/London) into one group, placed at
 * its newest line; order otherwise stays as published (newest first). A lone line is a group of one.
 */
export function groupTaken(items: TakenAction[]): TakenGroup[] {
  const groups = new Map<string, TakenGroup>();
  for (const item of items) {
    const day = LONDON_DAY.format(new Date(item.ts * MS_PER_SECOND));
    const key = `${day}|${ruleName(item.ruling)}|${item.outcome}`;
    const group = groups.get(key);
    if (group) {
      group.items.push(item);
    } else {
      groups.set(key, {key, items: [item]});
    }
  }
  return [...groups.values()];
}

/**
 * The feed is older than the publisher's rhythm allows (the same limit as a quiet home): the
 * numbers are still shown, with a line saying so. Null when it is fresh or its age is unknown.
 */
export function staleText(generatedEpoch: number | null, nowEpoch: number): string | null {
  if (generatedEpoch === null || nowEpoch - generatedEpoch <= STALE_AFTER_SECONDS) {
    return null;
  }
  return `Last updated ${sinceText(generatedEpoch, nowEpoch)}; this list may be out of date.`;
}
