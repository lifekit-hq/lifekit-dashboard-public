// The Overview: one row per domain with what is running now, queued next, waiting on the owner
// and done this week, read from the publisher's status page (`records`, both homes' backlogs)
// and the summary's open calls. A domain with no feed behind it is an explicit "no data source"
// row, never left out. Every number is a count of records the feed carries: a record it does not
// carry is a gap that this page names, not a zero.
import {type FleetSummary, mayMissItems, recordBoardUrl} from '../fleet/fleet.model';
import type {StatusRecord} from '../fleet/status-page.model';
import type {QuotaPayload} from '../health/quota.model';
import {accountsOf, weekForecast} from '../health/quota.model';

const SECONDS_PER_DAY = 86_400;
const MS_PER_SECOND = 1000;
const WEEK_DAYS = 7;
const DATE_LENGTH = 10;
const NEXT_TITLE_LIMIT = 72;

export interface DomainDef {
  id: string;
  label: string;
  /** What the dashboard does not know about the domain; shown under the row. */
  gap: string;
  /** Set when no feed carries the domain at all (the row says so). */
  noSource?: string;
  /** Why the numbers cover tasks only, when the domain has a feed but not its own measures. */
  partial?: string;
}

const CLIP_CHANNEL_GAP =
  'Uploads, postable clips, failures, queue and egress health are not published per channel.';

/** The rows, in the order the owner reads them. */
export const DOMAINS: readonly DomainDef[] = [
  {
    id: 'focus-area',
    label: 'Focus area',
    gap: 'No backlog or status feed carries this domain.',
    noSource: 'No focus-area work is published to the fleet feed.',
  },
  {
    id: 'finance-sentry',
    label: 'finance-sentry',
    gap: 'Backlog records only; no product health or ledger numbers.',
  },
  {id: 'basket', label: 'basket', gap: 'Backlog records only; no scrape or price-run health.'},
  {
    id: 'stack',
    label: 'lifekit-stack and host',
    gap: 'Backlog records only; host health sits on Grafana, not here.',
  },
  {id: 'dashboard', label: 'dashboard', gap: 'Backlog records only.'},
  {
    id: 'devclaw',
    label: 'devclaw',
    gap: 'Backlog records only; no intake failure numbers per repo.',
  },
  {
    id: 'clip',
    label: 'clip',
    gap: 'Backlog records only; the daily clip summaries are not in the fleet feed.',
  },
  {
    id: 'clip-channel-a',
    label: 'clip · channel A',
    gap: CLIP_CHANNEL_GAP,
    noSource: CLIP_CHANNEL_GAP,
  },
  {
    id: 'clip-channel-b',
    label: 'clip · channel B',
    gap: CLIP_CHANNEL_GAP,
    noSource: CLIP_CHANNEL_GAP,
  },
  {
    id: 'clip-channel-c',
    label: 'clip · channel C',
    gap: CLIP_CHANNEL_GAP,
    noSource: CLIP_CHANNEL_GAP,
  },
  {
    id: 'fitness',
    label: 'fitness and wger',
    gap: 'Task records that name wger or fitness only; no workout or routine data.',
    partial: 'tasks only',
  },
  {id: 'backstage', label: 'Backstage', gap: 'Backlog records only; no instance health.'},
  {
    id: 'policy',
    label: 'fleet-policy and decisions',
    gap: 'Backlog records and open calls; no policy rule health.',
  },
  {
    id: 'other',
    label: 'Other work',
    gap: 'Records with no project the page can place (firstmate, memory, no repo).',
  },
];

const REPO_DOMAIN: Record<string, string> = {
  'finance-sentry': 'finance-sentry',
  basket: 'basket',
  'lifekit-stack': 'stack',
  'lifekit-dashboard': 'dashboard',
  devclaw: 'devclaw',
  clip: 'clip',
  backstage: 'backstage',
  'fleet-policy': 'policy',
};

const FITNESS = /\bwger\b|\bfitness\b|\bworkout/i;
const HOST_STEPS = /^host steps?\b/i;

/** The domain a record belongs to; the fitness check comes first because those tasks live in lifekit-stack. */
export function domainOf(record: {repo?: string | null; title?: string | null}): string {
  if (FITNESS.test(record.title ?? '')) {
    return 'fitness';
  }
  const repo = record.repo ?? null;
  if (repo !== null && REPO_DOMAIN[repo]) {
    return REPO_DOMAIN[repo];
  }
  return HOST_STEPS.test(record.title ?? '') ? 'stack' : 'other';
}

export interface OverviewItem {
  id: string;
  title: string;
  boardUrl?: string | null;
}

export interface OverviewCell {
  /** How many the feed carries, or null where the feed cannot say (a gap, never a zero). */
  count: number | null;
  /** The first item worth naming, or null when the cell is empty. */
  lead: string | null;
  /** The lead's board address, when its record has one. */
  leadBoardUrl: string | null;
}

export interface OverviewRow {
  id: string;
  label: string;
  gap: string;
  /** The reason there is no feed, else null. */
  noSource: string | null;
  partial: string | null;
  running: OverviewCell;
  queued: OverviewCell;
  waiting: OverviewCell;
  done: OverviewCell;
}

export interface OverviewQuota {
  /** Percent of the weekly allowance used, or null without a reading. */
  used: number | null;
  forecast: number | null;
  text: string;
}

export interface OverviewView {
  rows: OverviewRow[];
  quota: OverviewQuota;
  /** Set when the publisher sent no records (the status page is missing). */
  unavailable: boolean;
}

function clip(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

function cell(items: readonly OverviewItem[], mayBeLow: boolean): OverviewCell {
  return {
    count: items.length === 0 && mayBeLow ? null : items.length,
    lead: items.length ? clip(items[0].title, NEXT_TITLE_LIMIT) : null,
    leadBoardUrl: items[0]?.boardUrl ?? null,
  };
}

/** Lower number first (priority 0 before 1); a record without one goes last. */
function byPriority(a: StatusRecord, b: StatusRecord): number {
  return (a.priority ?? Number.MAX_SAFE_INTEGER) - (b.priority ?? Number.MAX_SAFE_INTEGER);
}

function itemOf(r: StatusRecord): OverviewItem {
  return {id: r.id, title: r.title ?? r.id, boardUrl: recordBoardUrl(r)};
}

/** The UTC date a week before `nowEpoch`, as the feed writes dates (YYYY-MM-DD). */
function weekAgo(nowEpoch: number): string {
  return new Date((nowEpoch - WEEK_DAYS * SECONDS_PER_DAY) * MS_PER_SECOND)
    .toISOString()
    .slice(0, DATE_LENGTH);
}

/** The pair a call and a record share. */
const keyOf = (home: string | null | undefined, id: string): string => `${home ?? ''}\u0000${id}`;

/**
 * The rows. A call is placed by the record it names (same home and id); a call with no record
 * goes to "fleet-policy and decisions", where the decision trail lives, so every open call is on
 * exactly one row. A record held on the captain's word counts as waiting too, once.
 */
export function rowsOf(summary: FleetSummary, nowEpoch: number): OverviewRow[] {
  const records = summary.status_page?.records ?? [];
  const since = weekAgo(nowEpoch);
  const recordDomain = new Map<string, string>();
  for (const r of records) {
    recordDomain.set(keyOf(r.home_id, r.id), domainOf(r));
  }
  const running = new Map<string, StatusRecord[]>();
  const queued = new Map<string, StatusRecord[]>();
  const done = new Map<string, StatusRecord[]>();
  const waiting = new Map<string, OverviewItem[]>();
  const push = <T>(map: Map<string, T[]>, domain: string, value: T): void => {
    map.set(domain, [...(map.get(domain) ?? []), value]);
  };
  const called = new Set<string>();
  for (const d of summary.decisions_open ?? []) {
    const key = keyOf(d.home_id, d.id);
    called.add(key);
    push(waiting, recordDomain.get(key) ?? 'policy', {
      id: d.id,
      title: d.title_plain ?? d.summary ?? d.id,
    });
  }
  for (const r of records) {
    const domain = domainOf(r);
    if (r.state === 'in_flight') {
      push(running, domain, r);
    } else if (r.state === 'queued') {
      push(queued, domain, r);
    } else if (r.state === 'done' && (r.closed ?? '') >= since) {
      push(done, domain, r);
    } else if (
      r.state === 'held' &&
      r.hold?.owner === 'captain' &&
      !called.has(keyOf(r.home_id, r.id))
    ) {
      push(waiting, domain, itemOf(r));
    }
  }
  const items = (map: Map<string, StatusRecord[]>, id: string): OverviewItem[] =>
    (map.get(id) ?? []).slice().sort(byPriority).map(itemOf);
  const summaryLow = mayMissItems(summary);
  const recordsLow = !Array.isArray(summary.status_page?.records) || summaryLow;
  return DOMAINS.map(def => ({
    id: def.id,
    label: def.label,
    gap: def.gap,
    noSource: def.noSource ?? null,
    partial: def.partial ?? null,
    running: cell(items(running, def.id), recordsLow),
    queued: cell(items(queued, def.id), recordsLow),
    waiting: cell(waiting.get(def.id) ?? [], summaryLow),
    done: cell(items(done, def.id), recordsLow),
  }));
}

const PERCENT = 100;

/** The weekly allowance: the highest used share of the readable accounts and the forecast at reset. */
export function quotaOf(payload: QuotaPayload | null): OverviewQuota {
  if (!payload) {
    return {used: null, forecast: null, text: 'Allowance unavailable'};
  }
  const used = accountsOf(payload.rows, payload.snapshot)
    .map(a => a.used)
    .filter((v): v is number => v !== null);
  if (!used.length || payload.status === 'empty') {
    return {used: null, forecast: null, text: 'No allowance reading yet'};
  }
  const top = Math.max(...used);
  const forecast = weekForecast(payload);
  return {
    used: top,
    forecast,
    text: `${Math.round(top)}% used${
      forecast === null ? '' : `, forecast ${Math.round(Math.min(forecast, PERCENT))}% at reset`
    }`,
  };
}

export function overviewOf(
  summary: FleetSummary,
  quota: QuotaPayload | null,
  nowEpoch: number
): OverviewView {
  const records = summary.status_page?.records;
  return {
    rows: rowsOf(summary, nowEpoch),
    quota: quotaOf(quota),
    unavailable: !Array.isArray(records),
  };
}
