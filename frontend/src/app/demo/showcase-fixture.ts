/* eslint-disable @typescript-eslint/no-magic-numbers -- every number here is invented data, not logic */
import {type MetricsRow} from '../health/health.model';

// Invented data for the showcase and the hosted demo: a small fleet of coding agents working on
// four made-up projects. Nothing here comes from a real machine, person or repository. Every time
// is relative to `nowMs`, so the pages read as just published on whichever clock they run on;
// the screenshots pin that clock (`SHOWCASE_NOW`) so they do not change with the day.

export const SHOWCASE_NOW = Date.parse('2026-12-16T12:00:00Z');

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86_400;
// A reserved domain (RFC 2606): no real organisation's pull requests are linked.
const REPO = 'https://example.com/demo';

const sec = (nowMs: number): number => Math.floor(nowMs / 1000);
const iso = (epoch: number): string => new Date(epoch * 1000).toISOString();
const dateOf = (epoch: number): string => iso(epoch).slice(0, 10);

const ask = (
  id: string,
  home: string,
  project: string,
  ageDays: number,
  question: string,
  options: {label: string; recommended?: boolean}[],
  extra: {detail?: string; reason?: string} = {}
) => ({
  id,
  home_id: home,
  project,
  summary: question,
  hold_age_days: ageDays,
  ...(extra.reason ? {reason: extra.reason} : {}),
  ask: {
    question,
    options: options.map((o, i) => ({id: String.fromCharCode(97 + i), ...o})),
    free_text_allowed: true,
    ...(extra.detail ? {detail: extra.detail} : {}),
  },
});

const child = (
  id: string,
  home: string,
  repo: string,
  name: string,
  startedAgo: number,
  now: number
) => ({
  id,
  home_id: home,
  state: 'working',
  repo,
  name,
  since_epoch: now - startedAgo,
  started_at: now - startedAgo - 5 * MINUTE,
});

const rec = (
  id: string,
  home: string,
  title: string,
  state: string,
  repo: string | null,
  extra: Record<string, unknown> = {}
) => ({
  id,
  home_id: home,
  title,
  state,
  repo,
  kind: 'ship',
  priority: null,
  blocked: false,
  closed: null,
  pr_url: null,
  hold: null,
  ...extra,
});

const project = (
  repo: string,
  counts: {in_flight: number; queued: number; held: number},
  landed: {title: string; closed: string; pr: number},
  open: number,
  now: number
) => ({
  repo,
  name: repo,
  github: null,
  ...counts,
  last_landed: {
    id: `${repo}-last`,
    home_id: 'fm-vps',
    title: landed.title,
    closed: landed.closed,
    pr_url: `${REPO}/${repo}/pull/${landed.pr}`,
  },
  open_prs: open,
  open_prs_as_of: now - 5 * MINUTE,
  plan_url: null,
});

const measures = (
  week: string,
  from: string,
  to: string,
  complete: boolean,
  reached: number,
  answered: number,
  picked: number,
  reversals: number
) => ({
  read: true,
  reason: null,
  week,
  from,
  to,
  complete,
  recorded: true,
  reached_him: reached,
  reached_him_by_actor: {
    agent: Math.round(reached * 0.3),
    scout: reached - Math.round(reached * 0.3),
  },
  reached_him_by_home: {
    firstmate: Math.round(reached * 0.4),
    'fm-vps': reached - Math.round(reached * 0.4),
  },
  answered,
  picked_recommendation: picked,
  recommendation_pick_rate: Math.round((picked / answered) * 10_000) / 10_000,
  reversals,
});

const statusPage = (now: number) => ({
  schema: 'fleet-status-page.v1',
  generated_epoch: now - 60,
  records: [
    rec(
      'ledger-csv-import',
      'fm-vps',
      'CSV import for bank statements',
      'in_flight',
      'ledger-app',
      {priority: 1}
    ),
    rec('trail-offline-maps', 'fm-vps', 'Offline map tiles', 'in_flight', 'trail-notes', {
      priority: 1,
    }),
    rec('docs-search', 'firstmate', 'Search across versions', 'in_flight', 'docs-site'),
    rec('ops-weekly-scout', 'firstmate', 'Dependency changes this week', 'in_flight', 'ops-bot', {
      kind: 'scout',
    }),
    rec('q1', 'fm-vps', 'Show a warning before a large import', 'queued', 'ledger-app', {
      priority: 1,
    }),
    rec('q2', 'fm-vps', 'Group notes by trail', 'queued', 'trail-notes', {priority: 2}),
    rec('q3', 'firstmate', 'Add a changelog page', 'queued', 'docs-site', {priority: 2}),
    rec('q4', 'firstmate', 'Alert when a job runs twice', 'queued', 'ops-bot', {priority: 3}),
    rec('q5', 'fm-vps', 'Export a year to CSV', 'queued', 'ledger-app', {
      priority: 3,
      blocked: true,
    }),
    rec('h1', 'fm-vps', 'Multi-currency totals', 'held', 'ledger-app', {
      hold: {kind: 'captain', owner: 'captain', until: null, reason: 'Waiting for your word'},
    }),
    rec('h2', 'firstmate', 'Pager integration', 'held', 'ops-bot', {
      hold: {
        kind: 'external',
        owner: 'external',
        until: null,
        reason: 'When the on-call rota exists',
      },
    }),
    // The Overview groups records by repository into the owner's fixed areas, so these four
    // carry the names of those areas; the tasks themselves are invented.
    rec('o1', 'fm-vps', "Categorise last month's card statement", 'in_flight', 'finance-sentry'),
    rec('o2', 'fm-vps', 'Flag duplicate charges', 'queued', 'finance-sentry', {priority: 2}),
    rec('o3', 'fm-vps', 'Import the savings account feed', 'done', 'finance-sentry', {
      closed: dateOf(now - 2 * DAY),
    }),
    rec('o4', 'fm-vps', 'Shorten the log retention window', 'in_flight', 'lifekit-stack'),
    rec('o5', 'fm-vps', 'Add a low disk alert', 'queued', 'lifekit-stack', {priority: 2}),
    rec('o6', 'firstmate', 'Re-read a pull request after a force push', 'in_flight', 'devclaw'),
    rec('o7', 'firstmate', 'Stop a session that reports done twice', 'done', 'devclaw', {
      closed: dateOf(now - DAY),
    }),
    rec('o8', 'fm-vps', 'Show the forecast on the Now page', 'queued', 'lifekit-dashboard', {
      priority: 3,
    }),
    rec('o9', 'fm-vps', 'Group calls by project', 'done', 'lifekit-dashboard', {
      closed: dateOf(now - 3 * DAY),
    }),
    rec('l1', 'fm-vps', 'Show the running balance on each row', 'done', 'ledger-app', {
      closed: dateOf(now - 55 * MINUTE),
      pr_url: `${REPO}/ledger-app/pull/212`,
    }),
  ],
  projects: [
    project(
      'ledger-app',
      {in_flight: 1, queued: 3, held: 1},
      {title: 'Show the running balance on each row', closed: dateOf(now), pr: 212},
      2,
      now
    ),
    project(
      'trail-notes',
      {in_flight: 1, queued: 1, held: 1},
      {title: 'Keep notes when the sync fails', closed: dateOf(now), pr: 96},
      1,
      now
    ),
    project(
      'docs-site',
      {in_flight: 1, queued: 1, held: 0},
      {title: 'Fix broken anchors in the install guide', closed: dateOf(now), pr: 58},
      0,
      now
    ),
    project(
      'ops-bot',
      {in_flight: 1, queued: 1, held: 1},
      {title: 'Retry failed webhook posts three times', closed: dateOf(now - DAY), pr: 31},
      1,
      now
    ),
  ],
  box_dashboard: null,
  queue: {
    count: 5,
    held: 3,
    top: [
      {
        id: 'q1',
        home_id: 'fm-vps',
        title: 'Show a warning before a large import',
        repo: 'ledger-app',
        priority: 1,
        blocked: false,
      },
      {
        id: 'q2',
        home_id: 'fm-vps',
        title: 'Group notes by trail',
        repo: 'trail-notes',
        priority: 2,
        blocked: false,
      },
      {
        id: 'q3',
        home_id: 'firstmate',
        title: 'Add a changelog page',
        repo: 'docs-site',
        priority: 2,
        blocked: false,
      },
      {
        id: 'q4',
        home_id: 'firstmate',
        title: 'Alert when a job runs twice',
        repo: 'ops-bot',
        priority: 3,
        blocked: false,
      },
      {
        id: 'q5',
        home_id: 'fm-vps',
        title: 'Export a year to CSV',
        repo: 'ledger-app',
        priority: 3,
        blocked: true,
      },
    ],
    throughput: {
      days: 7,
      from: dateOf(now - 6 * DAY),
      to: dateOf(now),
      days_with_data: 7,
      merged_prs: 46,
      runs: 58,
    },
  },
  intake: {waiting: 3, running: 1, done_24h: 6, failed_24h: 0},
  stalled: [],
  stalled_sources: {
    backlog: {read: true, reason: null},
    github: {read: true, reason: null},
  },
  items: [],
  item_sources: {},
  pipeline: [],
  goal_outcomes: [
    {
      goal: 'Ledger app',
      since: iso(now - 7 * DAY),
      landed_count: 4,
      outcomes: [
        {
          text: 'Running balance shown on every row',
          kind: 'pr',
          ref: `${REPO}/ledger-app/pull/212`,
          at: iso(now - 55 * MINUTE),
        },
        {
          text: "Bank statement dates import in the bank's own format",
          kind: 'pr',
          ref: `${REPO}/ledger-app/pull/209`,
          at: iso(now - 30 * HOUR),
        },
      ],
    },
    {
      goal: 'Trail notes',
      since: iso(now - 7 * DAY),
      landed_count: 2,
      outcomes: [
        {
          text: 'Notes survive a failed sync',
          kind: 'pr',
          ref: `${REPO}/trail-notes/pull/96`,
          at: iso(now - 5 * HOUR),
        },
        {
          text: 'Dark map style',
          kind: 'pr',
          ref: `${REPO}/trail-notes/pull/94`,
          at: iso(now - 2 * DAY),
        },
      ],
    },
    {
      goal: 'Docs site',
      since: iso(now - 7 * DAY),
      landed_count: 1,
      outcomes: [
        {
          text: 'Install guide anchors fixed',
          kind: 'pr',
          ref: `${REPO}/docs-site/pull/58`,
          at: iso(now - 9 * HOUR),
        },
      ],
    },
    {goal: 'Ops bot', since: iso(now - 7 * DAY), landed_count: 0, outcomes: []},
  ],
  how_it_works: [
    {id: 'queue-to-merge', title: 'A task from queue to merge', url: null},
    {id: 'calls', title: 'How a question reaches you', url: null},
  ],
  follow_ups: [],
  decision_measures: {
    read: true,
    reason: null,
    source: 'policy register',
    target: {
      measure: 'reached_him',
      under_per_week: 10,
      by: dateOf(now + 14 * DAY),
      decision: '0017',
    },
    this_week: measures(
      '2026-W51',
      dateOf(now - 2 * DAY),
      dateOf(now + 4 * DAY),
      false,
      8,
      5,
      4,
      0
    ),
    last_week: measures(
      '2026-W50',
      dateOf(now - 9 * DAY),
      dateOf(now - 3 * DAY),
      true,
      12,
      10,
      7,
      1
    ),
  },
  errors: [],
});

/** What GET /api/fleet answers. */
export const showcaseSummary = (nowMs: number): object => {
  const now = sec(nowMs);
  return {
    schema: 'fm-secondmate-home-summary.v1',
    generated_epoch: now - 90,
    published_epoch: now - 60,
    valid: true,
    homes: [
      {id: 'firstmate', published: true, valid: true, generated_epoch: now - 150, state: 'running'},
      {id: 'fm-vps', published: true, valid: true, generated_epoch: now - 90, state: 'running'},
      {
        id: 'pc',
        published: true,
        remote: true,
        valid: true,
        state: 'idle',
        last_seen_epoch: now - 4 * MINUTE,
      },
    ],
    active_children: [
      child(
        'ledger-csv-import',
        'fm-vps',
        'ledger-app',
        'Ship: CSV import for bank statements',
        41 * MINUTE,
        now
      ),
      child(
        'trail-offline-maps',
        'fm-vps',
        'trail-notes',
        'Ship: offline map tiles',
        2 * HOUR + 10 * MINUTE,
        now
      ),
      child(
        'docs-search',
        'firstmate',
        'docs-site',
        'Ship: search across versions',
        18 * MINUTE,
        now
      ),
      child(
        'ops-weekly-scout',
        'firstmate',
        'ops-bot',
        'Scout: dependency changes this week',
        6 * MINUTE,
        now
      ),
    ],
    decisions_open: [
      ask(
        'ledger-rounding',
        'fm-vps',
        'ledger-app',
        3,
        'Round each line item or only the invoice total?',
        [
          {label: 'Round each line item, then sum', recommended: true},
          {label: 'Round only the total'},
        ],
        {
          reason:
            "[P1 emergency=2026-12-16] rec=a opts: a=Round each line item, then sum; b=Round only the total - Invoices that disagree by a cent fail the customer's audit.",
        }
      ),
      ask(
        'trail-tile-source',
        'fm-vps',
        'trail-notes',
        2,
        'Which map tile source should offline mode download from?',
        [
          {label: 'Open community tiles, attribution on the map', recommended: true},
          {label: 'A paid tile provider with an offline licence'},
          {label: 'Skip offline maps for now'},
        ],
        {
          detail: [
            'The offline map tiles task needs a tile source before it can finish.',
            '1. Open community tiles: free, rate limited, needs an attribution line. Recommended.',
            '2. A paid provider: allows bulk download, costs about 20 USD a month.',
            '3. Skip: the task closes and the app stays online-only.',
          ].join('\n'),
        }
      ),
      ask(
        'docs-versions',
        'firstmate',
        'docs-site',
        1,
        'Keep the docs for the last three releases or the last five?',
        [{label: 'The last three', recommended: true}, {label: 'The last five'}]
      ),
      ask('ops-nightly', 'firstmate', 'ops-bot', 5, 'Move the nightly backup check to 04:00?', [
        {label: 'Move it to 04:00', recommended: true},
        {label: 'Leave it at 02:00'},
      ]),
      ask(
        'ledger-export-name',
        'fm-vps',
        'ledger-app',
        0.4,
        'Name the new export job ledger-export or statements-export?',
        [{label: 'ledger-export', recommended: true}, {label: 'statements-export'}]
      ),
    ],
    landed: [
      {
        id: 'l1',
        home_id: 'fm-vps',
        project: 'ledger-app',
        title: 'Show the running balance on each row',
        pr_url: `${REPO}/ledger-app/pull/212`,
        landed_at: now - 55 * MINUTE,
      },
      {
        id: 'l2',
        home_id: 'fm-vps',
        project: 'trail-notes',
        title: 'Keep notes when the sync fails',
        pr_url: `${REPO}/trail-notes/pull/96`,
        landed_at: now - 5 * HOUR,
      },
      {
        id: 'l3',
        home_id: 'firstmate',
        project: 'docs-site',
        title: 'Fix broken anchors in the install guide',
        pr_url: `${REPO}/docs-site/pull/58`,
        landed_at: now - 9 * HOUR,
      },
      {
        id: 'l4',
        home_id: 'firstmate',
        project: 'ops-bot',
        title: 'Retry failed webhook posts three times',
        pr_url: `${REPO}/ops-bot/pull/31`,
        landed_at: now - 1 * DAY - 2 * HOUR,
      },
      {
        id: 'l5',
        home_id: 'fm-vps',
        project: 'ledger-app',
        title: "Import dates in the bank's own format",
        pr_url: `${REPO}/ledger-app/pull/209`,
        landed_at: now - 1 * DAY - 6 * HOUR,
      },
      {
        id: 'l6',
        home_id: 'fm-vps',
        project: 'trail-notes',
        title: 'Add a dark map style',
        pr_url: `${REPO}/trail-notes/pull/94`,
        landed_at: now - 2 * DAY,
      },
    ],
    holds: [
      {
        id: 'h1',
        home_id: 'fm-vps',
        project: 'ledger-app',
        title: 'Multi-currency totals',
        restart: {kind: 'captain_word'},
      },
      {
        id: 'h2',
        home_id: 'firstmate',
        project: 'ops-bot',
        title: 'Pager integration',
        restart: {kind: 'event', text: 'When the on-call rota exists'},
      },
      {
        id: 'h3',
        home_id: 'fm-vps',
        project: 'trail-notes',
        title: 'Share a trail by link',
        restart: {kind: 'date'},
      },
    ],
    queued: [
      {
        id: 'q1',
        home_id: 'fm-vps',
        title: 'Show a warning before a large import',
        repo: 'ledger-app',
        priority: 1,
      },
      {
        id: 'q2',
        home_id: 'fm-vps',
        title: 'Group notes by trail',
        repo: 'trail-notes',
        priority: 2,
      },
      {
        id: 'q3',
        home_id: 'firstmate',
        title: 'Add a changelog page',
        repo: 'docs-site',
        priority: 2,
      },
      {
        id: 'q4',
        home_id: 'firstmate',
        title: 'Alert when a job runs twice',
        repo: 'ops-bot',
        priority: 3,
      },
      {
        id: 'q5',
        home_id: 'fm-vps',
        title: 'Export a year to CSV',
        repo: 'ledger-app',
        priority: 3,
        blocked_by_ids: ['ledger-csv-import'],
      },
      {
        id: 'q6',
        home_id: 'firstmate',
        title: 'Weekly dependency scout',
        hold_bucket: 'dated',
        hold_until: dateOf(now + 3 * DAY),
      },
    ],
    counts: {holds: 3},
    queue_runway: {
      schema: 'fleet-queue-runway.v1',
      computed_epoch: now - 2 * MINUTE,
      workable_queue: 38,
      yield_per_percent: 0.902,
      capacity: 44.2,
      balance: 6.2,
      clear_by_epoch: now + 5 * DAY,
      clear_by_state: 'forecast',
      host_steps_waiting: 4,
      inputs: {
        merges_7d: 46,
        quota_used_percent_7d: 51,
        weekly_percent_left: 49,
        weekly_resets_at: now + 2 * DAY + 18 * HOUR,
        quota_exhausted_at: null,
        merges_per_day: 6.6,
        intake_7d: 31,
        intake_per_day: 4.4,
      },
      unknown: {},
    },
    scheduled: [
      {
        kind: 'timer',
        name: 'fleet-publisher',
        owner: 'fleet-publisher.service',
        owner_kind: 'unit',
        schedule: 'every minute',
        next_run_epoch: now + 30,
        last_run_epoch: now - 30,
        last_result: 'success',
        state: 'live',
      },
      {
        kind: 'timer',
        name: 'weekly-dependency-scout',
        owner: 'scout.service',
        owner_kind: 'unit',
        schedule: 'Mondays 09:00',
        next_run_epoch: now + 3 * DAY,
        last_run_epoch: now - 4 * DAY,
        last_result: 'success',
        state: 'live',
      },
      {
        kind: 'timer',
        name: 'backup-check',
        owner: 'backup.service',
        owner_kind: 'unit',
        schedule: 'daily 02:00',
        next_run_epoch: now + 14 * HOUR,
        last_run_epoch: now - 10 * HOUR,
        last_result: 'success',
        state: 'live',
      },
    ],
    status_page: statusPage(now),
  };
};

// ---- the allowance ------------------------------------------------------------------------------

const window = (used: number | null, resets: number | null) => ({
  percent_used: used,
  resets_at: resets === null ? null : iso(resets),
});

/** What GET /api/fleet/quota answers: two accounts, this week and the one before it, hourly. */
export const showcaseQuota = (nowMs: number): object => {
  const now = sec(nowMs);
  const reset = now + 2 * DAY + 18 * HOUR;
  const weekStart = reset - 7 * DAY;
  const row = (slot: number, ts: number, week: number, windowReset: number) => ({
    ts,
    slot,
    five_hour: window(Math.round(15 + 25 * Math.abs(Math.sin(ts / 9000))), windowReset),
    seven_day: window(week, ts >= weekStart ? reset : weekStart),
    fable_week: window(Math.round(week / 12), ts >= weekStart ? reset : weekStart),
  });
  const rows = [];
  // Last week, faded behind the burn-down: slot 1 ended at 87%, slot 2 at 52%.
  for (let i = 0; i < 168; i += 1) {
    const ts = weekStart - 7 * DAY + i * HOUR;
    rows.push(row(1, ts, Math.round(i * 0.52), now + 3 * HOUR));
    rows.push(row(2, ts, Math.round(i * 0.31), now + 3 * HOUR));
  }
  const hours = Math.floor((now - weekStart) / HOUR);
  for (let i = 0; i <= hours; i += 1) {
    const ts = weekStart + i * HOUR;
    rows.push(row(1, ts, Math.round(i * 0.5), now + 3 * HOUR));
    rows.push(row(2, ts, Math.round(i * 0.28), now + 3 * HOUR));
  }
  return {
    schema: 'fleet-quota.v1',
    status: 'ok',
    now,
    days: 36,
    history_stale: false,
    rows,
    snapshot: null,
  };
};

// ---- the daily numbers --------------------------------------------------------------------------

/**
 * What GET /api/fleet/metrics answers: 36 days, two homes, a plain weekly rhythm. The allowance
 * reading is the week's used share as it grows from the Saturday reset, 51% by Wednesday noon,
 * which is where the quota feed's first account stands.
 */
export const showcaseMetrics = (nowMs: number): object => {
  const today = dateOf(sec(nowMs));
  const rows: MetricsRow[] = [];
  for (let back = 35; back >= 0; back -= 1) {
    const day = Date.parse(`${today}T00:00:00Z`) - back * DAY * 1000;
    const date = new Date(day).toISOString().slice(0, 10);
    const weekday = new Date(day).getUTCDay();
    const quiet = weekday === 0 || weekday === 6;
    for (const [i, home] of ['firstmate', 'fm-vps'].entries()) {
      const wave = Math.sin(back * 0.9 + i * 2);
      const runs = Math.max(1, Math.round((quiet ? 2 : 5) + 1.4 * wave + i));
      const firstPass = Math.min(
        runs,
        Math.round(runs * (0.62 + 0.14 * wave + (35 - back) * 0.003))
      );
      rows.push({
        date,
        home,
        partial: back === 0,
        runs,
        first_pass_runs: firstPass,
        fix_rounds: Math.max(
          0,
          Math.round(runs * (0.78 - 0.1 * wave - (35 - back) * 0.004) * 10) / 10
        ),
        merged_prs: Math.max(0, runs - (quiet ? 1 : 0)),
        weighted_tokens: Math.round((900_000 + 280_000 * wave) * runs),
        stall_task_hours: Math.max(0, Math.round((2.4 + 1.9 * wave + (quiet ? -1 : 0)) * 10) / 10),
        asks_new: {
          t0: Math.round(2 + wave),
          t1: Math.round(1.6 + 0.8 * wave),
          t2: back % 4 === 0 ? 1 : 0,
          untiered: 0,
        },
        ask_answer_hours_median: Math.round((9 + 6 * wave + (quiet ? 12 : 0)) * 10) / 10,
        allowance_week_pct: Math.round((((weekday + 1) % 7) + 0.5) * 11.4),
        five_hour_peak_pct: Math.round(48 + 20 * wave),
        peak_workers: 3 + (back % 3),
        mem_available_min: 5_200_000 + Math.round(900_000 * wave),
        swap_used_max: 180_000,
        psi_some_max: 3,
      });
    }
  }
  return {schema: 'fleet-metrics-daily.v1', days: 36, rows};
};

// ---- the register and the journal ---------------------------------------------------------------

const taken = (
  id: string,
  minutesAgo: number,
  ruling: string,
  subject: string,
  outcome: string,
  home: string | null,
  now: number
) => ({
  id,
  ts: now - minutesAgo * MINUTE,
  ruling,
  subject,
  outcome,
  line: `${outcome} ${subject} (${ruling})`,
  home_id: home,
});

/** What GET /api/fleet/taken answers: what the fleet did under a standing ruling instead of asking. */
export const showcaseTaken = (nowMs: number): object => {
  const now = sec(nowMs);
  return {
    schema: 'fleet-taken.v1',
    status: 'ok',
    generated_epoch: now - 120,
    items: [
      taken('p8-1', 55, 'P8', 'ledger-app#212', 'merged', 'fm-vps', now),
      taken('p8-2', 300, 'P8', 'trail-notes#96', 'merged', 'fm-vps', now),
      taken('p9-1', 540, 'P9', 'docs-site#58', 'merged', 'firstmate', now),
      taken('p2-1', 900, 'P2', 'ops-bot worker', 'restarted', null, now),
      taken(
        'q3-1',
        1700,
        'Q3',
        'Which label should the new filter carry?',
        'self-answered',
        'fm-vps',
        now
      ),
      taken('p11-1', 2900, 'P11', 'ledger-app branch cleanup', 'deleted', 'fm-vps', now),
    ],
  };
};

/** What GET /api/fleet/journal answers: fourteen days, oldest first. */
export const showcaseJournal = (nowMs: number): object => {
  const today = Date.parse(`${dateOf(sec(nowMs))}T00:00:00Z`);
  const days = Array.from({length: 14}, (_, i) => {
    const back = 13 - i;
    const wave = Math.sin(i * 1.3);
    return {
      date: new Date(today - back * DAY * 1000).toISOString().slice(0, 10),
      merged_prs_by_repo: {
        'demo/ledger-app': Math.round(3 + wave),
        'demo/trail-notes': Math.round(2 + wave),
        'demo/docs-site': 1,
      },
      decisions_owner: Math.round(2 + wave),
      decisions_taken_for_owner: {total: 4, by_ruling: {P8: 3, Q3: 1}},
      failed_tasks: back === 4 ? 1 : 0,
      red_ci_runs: Math.round(1 + wave),
      stalled_task_hours: Math.round((2.4 + wave) * 10) / 10,
      fleet_weighted_tokens: 5_600_000 + Math.round(900_000 * wave),
      devclaw_sessions: Math.round(7 + 2 * wave),
      openclaw_runs: Math.round(12 + 3 * wave),
      openclaw_errors: 0,
    };
  });
  return {
    schema: 'fleet-journal.v1',
    status: 'ok',
    days,
    retro: null,
  };
};

export const SHOWCASE_SCREENS = {schema: 'fleet-screens.v1', status: 'empty', items: []};
