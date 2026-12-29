// Types and view builders for the living status page's sections: the summary's `status_page`
// (schema fleet-status-page.v1, lifekit-stack scripts/fleet-publisher/README.md "Status page
// sections"). Every value is the publisher's; the page only words and orders it. `status_page`
// is null until the publisher builds it (or when its helper fails), and any part of it may be
// missing or null when its source could not be read: that section then says it is unavailable,
// with the publisher's errors line, and the rest of the page carries on.

import {formatRelativeTime} from '@lifekit-hq/core/format';

import {type DecisionMeasures} from '../decisions/decision-measures.model';
import {
  type FleetHome,
  type FleetSummary,
  homeLabel,
  itemKey,
  knownHomeLabel,
  onlyTerminalInFlight,
  plainTitle,
  recordBoardUrl,
  safeBoardUrl,
} from './fleet.model';

// The publisher's stalled state (decision 0016): when the item's state last changed and the
// threshold its queue crossed, both as the publisher sends them (epoch seconds and seconds, or
// text it already worded). The page words them and never judges them.
export interface StatusStalledMark {
  since?: number | string | null;
  threshold?: number | string | null;
  owner?: string | null;
}

export interface StatusStalledItem {
  id: string;
  home_id?: string | null;
  title?: string | null;
  // Where the item lives: an issue URL when it has one; else its id (backlog, job or thread).
  url?: string | null;
  // Which queue: issue, backlog, job or thread (shown as given).
  source?: string | null;
  since?: number | string | null;
  threshold?: number | string | null;
  // The publisher's own line when it could not read the item's age ("thread records not reachable").
  note?: string | null;
}

export interface StatusStalledGroup {
  owner: string;
  count?: number;
  items?: StatusStalledItem[] | null;
}

export interface StatusHold {
  kind?: string | null;
  // captain, external or firstmate.
  owner?: string | null;
  until?: string | null;
  reason?: string | null;
}

export interface StatusRecord {
  id: string;
  home_id?: string;
  title?: string | null;
  // queued, held, in_flight or done.
  state?: string;
  repo?: string | null;
  kind?: string | null;
  priority?: number | null;
  blocked?: boolean;
  open_url?: string | null;
  board_url?: string | null;
  closed?: string | null;
  pr_url?: string | null;
  hold?: StatusHold | null;
  stalled?: StatusStalledMark | null;
}

export interface StatusLastLanded {
  id: string;
  home_id?: string;
  title?: string | null;
  closed?: string | null;
  pr_url?: string | null;
}

export interface StatusProject {
  repo: string | null;
  name: string;
  github?: string | null;
  in_flight?: number;
  queued?: number;
  held?: number;
  last_landed?: StatusLastLanded | null;
  open_prs?: number | null;
  open_prs_as_of?: number | null;
  plan_url?: string | null;
}

export interface StatusQueueItem {
  id: string;
  home_id?: string;
  title?: string | null;
  repo?: string | null;
  priority?: number | null;
  blocked?: boolean;
  open_url?: string | null;
  board_url?: string | null;
  stalled?: StatusStalledMark | null;
}

export interface StatusThroughput {
  days?: number;
  from?: string;
  to?: string;
  days_with_data?: number;
  merged_prs?: number;
  runs?: number;
}

export interface StatusQueue {
  count?: number;
  held?: number;
  top?: StatusQueueItem[];
  throughput?: StatusThroughput | null;
}

export interface StatusIntake {
  waiting: number;
  running: number;
  done_24h: number;
  failed_24h?: number;
}

export interface StatusWorkflow {
  id: string;
  title: string;
  url?: string | null;
}

// An accepted decision whose items have all closed, with the publisher's 3-line outcome
// (shipped, changed, still open). `delivered` on the page is null when its mark file could not be
// read, and absent in older publisher output.
export interface StatusDelivered {
  id: string;
  title?: string | null;
  date?: string | null;
  delivered_epoch?: number | null;
  lines?: string[] | null;
  items?:
    {ref: string; title?: string | null; url?: string | null; closed_at?: string | null}[] | null;
}

// One open item of a low-volume queue with no record of its own (decision 0019's item envelope):
// finance items, needs-you decisions, jobq jobs and doc-door documents. `id` is
// `<store>:<native id>`, `since` the item's own time (epoch, null when it has none).
export interface StatusItem {
  id: string;
  source?: string | null;
  kind?: string | null;
  title?: string | null;
  owner?: string | null;
  class?: string | null;
  store?: string | null;
  // The item in its store: a URL when it has one, else its native id.
  ref?: string | null;
  since?: number | null;
  acceptance?: string | null;
  // A jobq job's queue stage (queued, running); other sources carry `state` instead.
  stage?: string | null;
  state?: string | null;
}

// One entry of `status_page.pipeline`. Counts are null when the row is unread, and `threshold_s`
// and `stalled` are also null when no rule governs the row.
export interface StatusPipelineRow {
  id: string;
  type?: string | null;
  stage?: string | null;
  owner?: string | null;
  stores?: string[] | null;
  count?: number | null;
  oldest_age_s?: number | null;
  threshold_s?: number | null;
  read?: boolean | null;
  reason?: string | null;
  stalled?: number | null;
}

// Whether the publisher could read a source, and why not when it could not.
export interface StatusSourceRead {
  read?: boolean | null;
  reason?: string | null;
  open?: number | null;
}

export type StatusSources = Record<string, StatusSourceRead | null | undefined>;

// The page header's plain link to the Grafana box dashboard, where the host and quota series
// live (lifekit-stack scripts/fleet-publisher/README.md "Status page sections", `box_dashboard`).
export interface StatusBoxDashboard {
  title?: string | null;
  link?: string | null;
}

export interface StatusPage {
  schema?: string;
  generated_epoch?: number;
  records?: StatusRecord[] | null;
  projects?: StatusProject[] | null;
  queue?: StatusQueue | null;
  intake?: StatusIntake | null;
  // Absent in older publisher output: no stalled items.
  stalled?: StatusStalledGroup[] | null;
  // Per stalled source, whether it was read: an unread one contributed nothing, which is not
  // "nothing stalled". Absent in older publisher output; null when the stalled file is unread.
  stalled_sources?: StatusSources | null;
  // Absent in older publisher output: no items, and no item sources to report. A null
  // `item_sources` means the publisher could not read its items at all.
  items?: StatusItem[] | null;
  item_sources?: StatusSources | null;
  // One row per item type and stage of the six-stage queue model (pipeline.model.ts words it).
  // Absent in older publisher output.
  pipeline?: StatusPipelineRow[] | null;
  how_it_works?: StatusWorkflow[] | null;
  follow_ups?: string[] | null;
  delivered?: StatusDelivered[] | null;
  // Absent in older publisher output, null when the host has no Grafana address.
  box_dashboard?: StatusBoxDashboard | null;
  // Decision 0017's measures for this week and the last (decisions/decision-measures.model.ts).
  // Absent in older publisher output.
  decision_measures?: DecisionMeasures | null;
  errors?: string[] | null;
}

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
// The status page's freshness rule: a home older than this renders as stale, not as current.
const FRESH_FOR_MINUTES = 10;
export const FRESH_FOR_SECONDS = FRESH_FOR_MINUTES * SECONDS_PER_MINUTE;

function relative(epoch: number, nowEpoch: number): string {
  return formatRelativeTime(epoch * MS_PER_SECOND, nowEpoch * MS_PER_SECOND);
}

// What a section says when its part of the status page is missing: the publisher's errors when
// it sent any, else why there is nothing.
export function unavailableText(page: StatusPage | null | undefined): string {
  if (!page) {
    return 'Unavailable: the fleet publisher has not published the status page.';
  }
  const errors = (page.errors ?? []).filter(e => e?.trim());
  return errors.length
    ? `Unavailable: ${errors.join('; ')}.`
    : 'Unavailable: the publisher sent nothing for this part.';
}

// ---- 1 Freshness ------------------------------------------------------------------------------

export type FreshnessTone = 'ok' | 'warn' | 'off';

export interface FreshnessChip {
  id: string;
  label: string;
  tone: FreshnessTone;
  // "valid", "invalid", "stale", "not published", or a remote home's own state.
  status: string;
  // "3 min ago", from the home's own published (or, for the PC, last seen) time.
  when: string | null;
  // The invalidity reason in short words, never a task id.
  reason: string | null;
  // The publisher's own reason as given, kept for a tap or tooltip.
  detail: string | null;
}

// The publisher's invalidity kinds (firstmate's fm-fleet-snapshot.sh), each with the words it
// shows and a phrase of the raw reason it writes, for a reason that comes without its kind.
const INVALIDITY_WORDS: readonly {kind: string; marker: string; words: string}[] = [
  {
    kind: 'terminal_in_flight',
    marker: 'terminal child state',
    words: 'finished work waiting to merge',
  },
  {
    kind: 'unowned_current',
    marker: 'no in-flight backlog item',
    words: 'running work missing from the backlog',
  },
  {
    kind: 'orphan_in_flight',
    marker: 'has no child metadata',
    words: 'started work with no worker record',
  },
  {kind: 'missing_backlog', marker: 'missing structured backlog', words: 'backlog missing'},
  {
    kind: 'unstructured_current',
    marker: 'unstructured current backlog',
    words: 'backlog row unreadable',
  },
];
const BLIND_KIND = 'child_current_unavailable';
// The raw reasons that name the children whose state the home cannot read.
const BLIND_REASON = /^(?:child current state unavailable:|cannot see:?)\s*(.*)$/;

// "cannot see pc, vps" when every unseen child is a home; task ids are counted, never shown.
function cannotSee(ids: readonly string[]): string {
  const labels = ids.map(knownHomeLabel);
  if (labels.length && labels.every(l => l !== null)) {
    return `cannot see ${labels.join(', ')}`;
  }
  if (!ids.length) {
    return 'cannot see a worker';
  }
  return ids.length === 1 ? 'cannot see 1 worker' : `cannot see ${ids.length} workers`;
}

/**
 * Short words for the publisher's invalidity kinds, never a task id; the raw reason stays in
 * `detail` behind the tap. The kind decides; a reason sent without a known kind is read by its
 * wording; anything else reads as a generic problem.
 */
export function plainReason(
  raw: string | null,
  kind?: string | null,
  ids?: readonly string[] | null
): string | null {
  if (raw === null && !kind) {
    return null;
  }
  const text = (raw ?? '').trim().toLowerCase();
  const blind = BLIND_REASON.exec(text);
  const byKind = INVALIDITY_WORDS.find(k => k.kind === kind);
  if (byKind) {
    return byKind.words;
  }
  if (kind === BLIND_KIND || blind) {
    const named = ids?.length ? ids : (blind?.[1] ?? '').split(',');
    return cannotSee(named.map(id => id.trim()).filter(Boolean));
  }
  return (
    INVALIDITY_WORDS.find(k => text.includes(k.marker))?.words ?? 'publisher reports a problem'
  );
}

function homeChip(home: FleetHome, fallbackEpoch: number, nowEpoch: number): FreshnessChip {
  const label = homeLabel(home.id) ?? home.id;
  if (home.remote) {
    // The PC has no summary of its own here: its state and when it was last seen. Off is normal;
    // a state older than the freshness limit (or never seen) is stale, as for every other home.
    const seen = home.last_seen_epoch ?? null;
    const state = home.state ?? 'off';
    const stale = state !== 'off' && (seen === null || nowEpoch - seen > FRESH_FOR_SECONDS);
    return {
      id: home.id,
      label,
      tone: state === 'off' ? 'off' : stale ? 'warn' : 'ok',
      status: stale ? `${state}, stale` : state,
      when: seen === null ? null : `seen ${relative(seen, nowEpoch)}`,
      reason: null,
      detail: null,
    };
  }
  const reason = home.reason?.trim() || null;
  if (home.published === false) {
    return {
      id: home.id,
      label,
      tone: 'off',
      status: 'not published',
      when: null,
      reason: plainReason(reason, home.invalidity?.kind, home.invalidity?.ids),
      detail: reason,
    };
  }
  const seen = home.generated_epoch ?? fallbackEpoch;
  const stale = nowEpoch - seen > FRESH_FOR_SECONDS;
  const valid = home.valid !== false;
  // Finished work waiting on validation or merge is invalid by the letter, with nothing missing.
  const settled = valid || onlyTerminalInFlight(home);
  const status = [valid ? 'valid' : 'invalid', stale ? 'stale' : ''].filter(Boolean).join(', ');
  return {
    id: home.id,
    label,
    tone: settled && !stale ? 'ok' : 'warn',
    status,
    when: relative(seen, nowEpoch),
    reason: valid ? null : plainReason(reason, home.invalidity?.kind, home.invalidity?.ids),
    detail: valid ? null : reason,
  };
}

/** One chip per home, the PC included; a summary without homes[] is the single legacy home. */
export function freshnessOf(summary: FleetSummary, nowEpoch: number): FreshnessChip[] {
  const homes: FleetHome[] = summary.homes?.length
    ? summary.homes
    : [
        {
          id: 'fm-vps',
          published: true,
          valid: summary.valid,
          reason: summary.reason ?? null,
          generated_epoch: summary.generated_epoch,
        },
      ];
  return homes.map(h => homeChip(h, summary.generated_epoch, nowEpoch));
}

// ---- 5 Projects -------------------------------------------------------------------------------

export interface ProjectRow {
  key: string;
  name: string;
  // The records without a repo: shown apart so the record can be fixed at its source.
  noProject: boolean;
  href: string | null;
  inFlight: number;
  queued: number;
  held: number;
  lastLanded: {title: string; closed: string | null; href: string | null} | null;
  // null when the publisher could not count them (no clone, gh skipped): unknown, never 0.
  openPrs: number | null;
  planUrl: string | null;
  // For "no project" only: the open records that lack a repo.
  records: {key: string; title: string; home: string | null}[];
}

export function projectsOf(page: StatusPage | null | undefined): ProjectRow[] | null {
  if (!page || !Array.isArray(page.projects)) {
    return null;
  }
  const orphans = (page.records ?? [])
    .filter(r => !r.repo && r.state !== 'done')
    .map(r => ({
      key: itemKey(r.home_id, r.id),
      title: plainTitle(r.title, r.id),
      home: homeLabel(r.home_id),
    }));
  return page.projects.map(p => {
    const noProject = p.repo === null;
    const landed = p.last_landed ?? null;
    return {
      key: p.repo ?? '',
      name: p.name,
      noProject,
      href: p.github ? `https://github.com/${p.github}` : null,
      inFlight: p.in_flight ?? 0,
      queued: p.queued ?? 0,
      held: p.held ?? 0,
      lastLanded: landed
        ? {
            title: plainTitle(landed.title, landed.id),
            closed: landed.closed ?? null,
            href: safeBoardUrl(landed.pr_url),
          }
        : null,
      openPrs: typeof p.open_prs === 'number' ? p.open_prs : null,
      planUrl: safeBoardUrl(p.plan_url),
      records: noProject ? orphans : [],
    };
  });
}

// ---- 6 Queue ----------------------------------------------------------------------------------

export interface QueueRow {
  key: string;
  title: string;
  home: string | null;
  repo: string | null;
  blocked: boolean;
  boardUrl: string | null;
}

export interface QueueView {
  count: number;
  held: number;
  // Held records that are open calls: Needs you lists them, Parked does not.
  heldCalls: string | null;
  top: QueueRow[];
  eta: string;
}

/**
 * When the open queue would clear at the last 7 days' pace: merged PRs per day with data. An
 * estimate, so it reads in whole days and says when there is nothing to go on. `count` is the
 * ready items; `blocked` is how many more wait on another task (null when the records that say
 * so were not published, which the line then admits).
 */
export function etaOf(
  count: number,
  throughput: StatusThroughput | null | undefined,
  blocked: number | null = null
): string {
  if (count === 0) {
    return blocked !== null && blocked > 0
      ? `Nothing ready: ${blocked} wait${blocked === 1 ? 's' : ''} on another task.`
      : 'Nothing queued.';
  }
  const merged = throughput?.merged_prs ?? 0;
  const days = throughput?.days_with_data ?? 0;
  if (days <= 0) {
    return 'No ETA: no throughput recorded in the last 7 days.';
  }
  if (merged <= 0) {
    return 'No ETA: nothing merged in the last 7 days.';
  }
  const perDay = merged / days;
  const eta = Math.ceil(count / perDay);
  const pace = `${Number(perDay.toFixed(1))} merged a day`;
  const text = eta <= 1 ? `About a day at ${pace}` : `About ${eta} days at ${pace}`;
  if (blocked === null) {
    return `${text}, if nothing is blocked.`;
  }
  return blocked > 0 ? `${text}, counting the ${count} ready.` : `${text}.`;
}

/** The held records that are open calls, worded; null when none are (the two counts agree). */
export function heldCallsOf(summary: FleetSummary): string | null {
  const asks = new Set((summary.decisions_open ?? []).map(d => itemKey(d.home_id, d.id)));
  const n = (summary.status_page?.records ?? []).filter(
    r => r.hold && asks.has(itemKey(r.home_id, r.id))
  ).length;
  if (n === 0) {
    return null;
  }
  return n === 1 ? '1 held item is a call above' : `${n} held items are calls above`;
}

export function queueOf(summary: FleetSummary): QueueView | null {
  const page = summary.status_page;
  const queue = page?.queue;
  if (!queue || typeof queue.count !== 'number') {
    return null;
  }
  const records = page?.records;
  const blocked = Array.isArray(records)
    ? records.filter(r => r.state === 'queued' && r.blocked === true).length
    : null;
  const ready = Math.max(0, queue.count - (blocked ?? 0));
  return {
    count: queue.count,
    held: queue.held ?? 0,
    heldCalls: heldCallsOf(summary),
    top: (queue.top ?? []).map(q => ({
      key: itemKey(q.home_id, q.id),
      title: plainTitle(q.title, q.id),
      home: homeLabel(q.home_id),
      repo: q.repo ?? null,
      blocked: q.blocked === true,
      boardUrl: recordBoardUrl(q),
    })),
    eta: etaOf(ready, queue.throughput, blocked),
  };
}

// ---- 8 Parked ---------------------------------------------------------------------------------

const OWNER_LABEL: Record<string, string> = {
  captain: 'Waiting on you',
  external: 'Waiting on someone outside',
  firstmate: 'Firstmate restarts it',
};
const OWNER_ORDER = ['captain', 'external', 'firstmate'];

export interface ParkedItem {
  key: string;
  title: string;
  meta: string | null;
  // The restart condition: until when, and why.
  note: string | null;
}

export interface ParkedGroup {
  owner: string;
  label: string;
  items: ParkedItem[];
}

/** Every held record by who restarts it; the open calls are Needs you's, not Parked's. */
export function parkedOf(summary: FleetSummary): ParkedGroup[] | null {
  const records = summary.status_page?.records;
  if (!Array.isArray(records)) {
    return null;
  }
  const asks = new Set((summary.decisions_open ?? []).map(d => itemKey(d.home_id, d.id)));
  const groups = new Map<string, ParkedGroup>();
  for (const r of records) {
    const key = itemKey(r.home_id, r.id);
    if (!r.hold || asks.has(key)) {
      continue;
    }
    const owner = r.hold.owner && r.hold.owner in OWNER_LABEL ? r.hold.owner : 'firstmate';
    const group = groups.get(owner) ?? {owner, label: OWNER_LABEL[owner], items: []};
    const until = r.hold.until ? `Until ${r.hold.until}` : '';
    group.items.push({
      key,
      title: plainTitle(r.title, r.id),
      meta: [homeLabel(r.home_id), r.repo].filter(Boolean).join(' · ') || null,
      note: [until, r.hold.reason?.trim()].filter(Boolean).join(' · ') || null,
    });
    groups.set(owner, group);
  }
  return OWNER_ORDER.filter(o => groups.has(o)).map(o => groups.get(o) as ParkedGroup);
}

// ---- 9 Intake ---------------------------------------------------------------------------------

export interface IntakeView {
  waiting: number;
  running: number;
  done: number;
  failed: number;
}

export function intakeOf(page: StatusPage | null | undefined): IntakeView | null {
  const intake = page?.intake;
  if (!intake) {
    return null;
  }
  return {
    waiting: intake.waiting,
    running: intake.running,
    done: intake.done_24h,
    failed: intake.failed_24h ?? 0,
  };
}

// ---- 10 How it works --------------------------------------------------------------------------

/** The workflow owner pages that exist; one with no page yet is left out, never guessed. */
export function howItWorksOf(
  page: StatusPage | null | undefined
): {id: string; title: string; url: string}[] | null {
  if (!page || !Array.isArray(page.how_it_works)) {
    return null;
  }
  return page.how_it_works
    .map(w => ({id: w.id, title: w.title, url: safeBoardUrl(w.url)}))
    .filter((w): w is {id: string; title: string; url: string} => w.url !== null);
}

// ---- Box dashboard ---------------------------------------------------------------------------

export interface BoxDashboardLink {
  title: string;
  href: string;
}

/**
 * The header's link to the Grafana box dashboard, labelled by its published title; null (nothing
 * shown) when the publisher sent none or its link is not an https address.
 */
export function boxDashboardOf(page: StatusPage | null | undefined): BoxDashboardLink | null {
  const link = page?.box_dashboard?.link;
  if (typeof link !== 'string' || !link.startsWith('https://') || safeBoardUrl(link) === null) {
    return null;
  }
  const title = page?.box_dashboard?.title;
  const label = typeof title === 'string' ? title.replace(/\s+/g, ' ').trim() : '';
  return {title: label || link, href: link};
}

// ---- Delivered decisions ----------------------------------------------------------------------

// A delivered decision's outcome is three lines: shipped, changed, still open.
const OUTCOME_LINES = 3;

export interface DeliveredDecisionView {
  id: string;
  title: string;
  /** The decision's date, as published. */
  date: string | null;
  /** The outcome in the publisher's own three lines: shipped, changed, still open. */
  lines: string[];
}

/**
 * The decisions the publisher marked delivered, newest first, each with its outcome lines. Null when
 * the publisher could not read its marks (`delivered: null`); an older publisher that sends no
 * `delivered` at all has delivered none the page can show, so it is an empty list, not unavailable.
 */
export function deliveredDecisionsOf(
  page: StatusPage | null | undefined
): DeliveredDecisionView[] | null {
  if (!page || page.delivered === null) {
    return null;
  }
  if (!Array.isArray(page.delivered)) {
    return [];
  }
  return [...page.delivered]
    .sort((a, b) => (b.delivered_epoch ?? 0) - (a.delivered_epoch ?? 0))
    .map(d => ({
      id: d.id,
      title: d.title?.trim() || d.id,
      date: d.date ?? null,
      lines: (d.lines ?? []).filter(l => typeof l === 'string' && l.trim()).slice(0, OUTCOME_LINES),
    }));
}

// ---- 8b Stalled -------------------------------------------------------------------------------

const STALLED_OWNER_LABEL: Record<string, string> = {
  dev: 'Dev',
  ops: 'Ops',
  finance: 'Finance',
  life: 'Life',
  firstmate: 'Firstmate',
};
const STALLED_OWNER_ORDER = ['dev', 'ops', 'finance', 'life', 'firstmate'];
const SECONDS_PER_HOUR = 3600;
const HOURS_PER_DAY = 24;
const HOURS_AS_HOURS_BELOW_DAYS = 3;

export interface StalledRow {
  key: string;
  title: string;
  meta: string | null;
  // "No change for 9 days, past 7 days": how long, and the threshold it crossed.
  how: string | null;
  // The item where it lives; null when only an id is known (shown as text).
  href: string | null;
}

export interface StalledGroup {
  owner: string;
  label: string;
  items: StalledRow[];
}

function durationText(seconds: number): string {
  const hours = Math.floor(seconds / SECONDS_PER_HOUR);
  if (hours < 1) {
    const minutes = Math.max(1, Math.floor(seconds / SECONDS_PER_MINUTE));
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  }
  if (hours < HOURS_PER_DAY * HOURS_AS_HOURS_BELOW_DAYS && hours % HOURS_PER_DAY !== 0) {
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  }
  const days = Math.floor(hours / HOURS_PER_DAY);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

function sinceSeconds(since: number | string | null | undefined, nowEpoch: number): number | null {
  const epoch =
    typeof since === 'number'
      ? since
      : typeof since === 'string' && since.trim()
        ? Date.parse(since) / MS_PER_SECOND
        : NaN;
  return Number.isFinite(epoch) ? Math.max(0, nowEpoch - epoch) : null;
}

function stalledHow(
  mark: {since?: number | string | null; threshold?: number | string | null},
  nowEpoch: number
): string | null {
  const age = sinceSeconds(mark.since, nowEpoch);
  const threshold =
    typeof mark.threshold === 'number' && mark.threshold > 0
      ? durationText(mark.threshold)
      : typeof mark.threshold === 'string' && mark.threshold.trim()
        ? mark.threshold.trim()
        : null;
  const parts = [
    age === null ? '' : `No change for ${durationText(age)}`,
    threshold === null ? '' : `past ${threshold}`,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

function stalledRow(item: StatusStalledItem, nowEpoch: number): StalledRow {
  return {
    key: itemKey(item.home_id, item.id),
    title: plainTitle(item.title, item.id),
    meta: [homeLabel(item.home_id), item.source].filter(Boolean).join(' · ') || null,
    how: stalledHow(item, nowEpoch) ?? item.note?.trim() ?? null,
    href: safeBoardUrl(item.url),
  };
}

/**
 * The publisher's stalled items by owner, in its owner order, never computed here. The
 * `stalled[]` section is the source; a publisher that sends only `records[].stalled` or
 * `queue.top[].stalled` still shows those, each item once. Missing keys, or a section with no items, are no stalled items (null).
 */
export function stalledOf(
  page: StatusPage | null | undefined,
  nowEpoch: number
): StalledGroup[] | null {
  if (!page) {
    return null;
  }
  const groups = new Map<string, StalledGroup>();
  const add = (owner: string | null | undefined, row: StalledRow): void => {
    const name = owner && owner.trim() ? owner.trim() : 'firstmate';
    const group = groups.get(name) ?? {
      owner: name,
      label: STALLED_OWNER_LABEL[name] ?? name,
      items: [],
    };
    group.items.push(row);
    groups.set(name, group);
  };
  if (Array.isArray(page.stalled)) {
    for (const g of page.stalled) {
      for (const item of g?.items ?? []) {
        add(g.owner, stalledRow(item, nowEpoch));
      }
    }
  } else {
    const seen = new Set<string>();
    const marked = [
      ...(page.records ?? []).filter(r => r.state !== 'done'),
      ...(page.queue?.top ?? []),
    ];
    for (const r of marked) {
      const key = itemKey(r.home_id, r.id);
      if (!r.stalled || seen.has(key)) {
        continue;
      }
      seen.add(key);
      add(
        r.stalled.owner,
        stalledRow(
          {
            id: r.id,
            home_id: r.home_id,
            title: r.title,
            source: 'backlog',
            ...r.stalled,
          },
          nowEpoch
        )
      );
    }
  }
  const known = STALLED_OWNER_ORDER.filter(o => groups.has(o));
  const others = [...groups.keys()].filter(o => !STALLED_OWNER_ORDER.includes(o)).sort();
  const out = [...known, ...others].map(o => groups.get(o) as StalledGroup);
  return out.length ? out : null;
}

// ---- Unread sources --------------------------------------------------------------------------

/**
 * One "<source> not read: <reason>" line per source the publisher marks `read: false`, in its
 * key order. A source that was read, or a missing sources map, adds no line.
 */
export function unreadSourcesOf(sources: StatusSources | null | undefined): string[] {
  if (!sources || typeof sources !== 'object') {
    return [];
  }
  return Object.entries(sources)
    .filter(([, s]) => s?.read === false)
    .map(([name, s]) => {
      const reason = s?.reason?.trim() || 'no reason given';
      return `${name.replace(/_/g, ' ')} not read: ${reason}`;
    });
}

// A sources map the publisher sent as null means it could not read that file at all, which is
// the section's Unavailable line, never "nothing found".
function sourceLines(page: StatusPage, sources: StatusSources | null | undefined): string[] {
  return sources === null ? [unavailableText(page)] : unreadSourcesOf(sources);
}

// ---- Open items -------------------------------------------------------------------------------

export interface ItemRow {
  key: string;
  title: string;
  // The store that owns the item (finance-db, needs-you, jobq, doc-door).
  store: string | null;
  // Its stage in that store: a job's queue stage, else the item's own open state.
  stage: string | null;
  // "3 days ago", from the item's own time; null when it has none.
  since: string | null;
  // The item where it lives, when its ref is a link.
  href: string | null;
}

export interface ItemGroup {
  owner: string;
  label: string;
  items: ItemRow[];
}

export interface ItemsView {
  // Null when the publisher sent no items list (an older publisher, or an unread file).
  groups: ItemGroup[] | null;
  unread: string[];
}

function ownerLabel(owner: string): string {
  return owner.charAt(0).toUpperCase() + owner.slice(1);
}

/**
 * The publisher's open items by owner (owners alphabetical, oldest item first within one), with a
 * line for each item source it could not read (the Unavailable line when `item_sources` is null).
 * Null when the page carries neither.
 */
export function itemsOf(page: StatusPage | null | undefined, nowEpoch: number): ItemsView | null {
  if (!page) {
    return null;
  }
  const unread = sourceLines(page, page.item_sources);
  if (!Array.isArray(page.items)) {
    return unread.length ? {groups: null, unread} : null;
  }
  const groups = new Map<string, {since: number; row: ItemRow}[]>();
  for (const item of page.items) {
    if (!item?.id) {
      continue;
    }
    const owner = item.owner?.trim() || 'unowned';
    const since = typeof item.since === 'number' && Number.isFinite(item.since) ? item.since : null;
    const list = groups.get(owner) ?? [];
    list.push({
      since: since ?? Number.POSITIVE_INFINITY,
      row: {
        key: item.id,
        title: plainTitle(item.title, item.id),
        store: item.store?.trim() || null,
        stage: item.stage?.trim() || item.state?.trim() || null,
        since: since === null ? null : relative(since, nowEpoch),
        href: safeBoardUrl(item.ref),
      },
    });
    groups.set(owner, list);
  }
  return {
    groups: [...groups.keys()].sort().map(owner => ({
      owner,
      label: ownerLabel(owner),
      items: (groups.get(owner) ?? []).sort((a, b) => a.since - b.since).map(e => e.row),
    })),
    unread,
  };
}

/** The lines for every stalled source the publisher could not read, or its Unavailable line. */
export function stalledUnreadOf(page: StatusPage | null | undefined): string[] {
  return page ? sourceLines(page, page.stalled_sources) : [];
}

/** The keys of every stalled item the page lists, for the health sentence's count. */
export function stalledKeys(page: StatusPage | null | undefined): Set<string> {
  const keys = new Set<string>();
  for (const g of stalledOf(page, 0) ?? []) {
    for (const row of g.items) {
      keys.add(row.key);
    }
  }
  return keys;
}
