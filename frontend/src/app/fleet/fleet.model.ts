// Types and helpers for GET /api/fleet, the fleet publisher's home summary
// (lifekit-stack scripts/fleet-publisher), passed through by the backend. Only
// the fields the page shows are typed; everything else is ignored. Fields the
// fleet snapshot adds later (ask, title_plain, restart, open_url) are optional:
// while a summary lacks them the page falls back to what it has. Every decisions_open item is a
// call for the captain; its question is ask.question, else the item's own summary.
//
// The publisher merges several fleet homes into one summary: every item carries the home_id it
// came from and homes[] says how each home published. Ids are per home, so an item is
// (home_id, id), never the id alone. A summary without home_id is the single legacy home.

import {formatAge, formatRelativeTime} from '@lifekit-hq/core/format';

import {type QueueRunway} from './queue-runway.model';
import {type StatusPage} from './status-page.model';

export interface FleetChild {
  id: string;
  home_id?: string;
  name?: string;
  title_plain?: string;
  kind?: string;
  state: string;
  repo?: string;
  project?: string;
  doing?: string;
  open_url?: string | null;
  board_url?: string | null;
  // Some summaries carry when the state began; shown as the state's age.
  since_epoch?: number;
  state_epoch?: number;
  // When the task was dispatched (epoch seconds or ISO-8601), once the publisher joins the ledger.
  started_at?: number | string | null;
}

export interface FleetAskOption {
  id?: string;
  label: string;
  recommended?: boolean;
}

// The decision contract's payload (lifekit-stack docs/decision-contract.md): present only when
// the thing the fleet waits on is the captain's answer.
export interface FleetAsk {
  question: string;
  options?: FleetAskOption[];
  free_text_allowed?: boolean;
  // The call's full question text: each bundled item with its recommendation (fleet-policy#27).
  detail?: string | null;
  // An https address for the call, such as its board.
  link?: string | null;
}

export interface FleetDecision {
  id: string;
  home_id?: string;
  summary?: string;
  // The call's full text; the board address can live only here.
  question?: string | null;
  title_plain?: string;
  project?: string;
  reason?: string;
  verb?: string;
  ask?: FleetAsk | null;
  board_url?: string | null;
  hold_bucket?: string | null;
  hold_until?: string | null;
  hold_age_days?: number | null;
}

// One backlog item the fleet has queued. The ones in a hold bucket (dated, aged, blocked) feed
// the Later panel.
export interface FleetQueued {
  id: string;
  home_id?: string;
  title?: string;
  title_plain?: string;
  repo?: string | null;
  hold_reason?: string | null;
  hold_bucket?: string | null;
  hold_until?: string | null;
  blocked_reason?: string | null;
  hold_kind?: string | null;
  // The backlog line's `(priority: N)`, once the publisher parses it; lower reads first.
  priority?: number | null;
  blocked_by_ids?: string[] | null;
  open_url?: string | null;
  board_url?: string | null;
}

export interface FleetLanded {
  id: string;
  home_id?: string;
  title?: string;
  title_plain?: string;
  project?: string;
  pr_url?: string | null;
  report_url?: string | null;
  completion?: {date?: string; verb?: string} | null;
  // When it landed (epoch seconds or ISO-8601), once the publisher joins the ledger.
  landed_at?: number | string | null;
}

export type RestartKind = 'proposals' | 'captain_word' | 'date' | 'after_work' | 'event';

export interface FleetHold {
  id: string;
  home_id?: string;
  title?: string;
  title_plain?: string;
  project?: string;
  restart?: {kind?: string; text?: string} | null;
}

// How one home published: an unpublished home's items are missing from the lists. The PC is a
// remote home: state and last seen only, no counts and no items of its own.
export interface FleetHome {
  id: string;
  published?: boolean;
  valid?: boolean;
  reason?: string | null;
  remote?: boolean;
  /** A remote home's own state: working, idle or off. */
  state?: string;
  last_seen_epoch?: number | null;
  /** Why the home is invalid; absent until the publisher passes it through. */
  invalidity?: {kind: string; ids: string[]};
  generated_epoch?: number;
}

// One entry of the summary's `scheduled` list (scheduled.model.ts words it).
export interface FleetScheduled {
  kind?: string | null;
  name?: string | null;
  owner?: string | null;
  owner_kind?: string | null;
  schedule?: string | null;
  next_run_epoch?: number | null;
  last_run_epoch?: number | null;
  last_result?: string | null;
  script?: string | null;
  // live, disabled, missing or unknown.
  state?: string | null;
  stale_seconds?: number | null;
  expires_epoch?: number | null;
  id?: string | null;
  home_id?: string | null;
}

export interface FleetSummary {
  generated_epoch: number;
  published_epoch?: number;
  valid?: boolean;
  reason?: string;
  homes?: FleetHome[];
  active_children?: FleetChild[];
  decisions_open?: FleetDecision[];
  landed?: FleetLanded[];
  holds?: FleetHold[];
  queued?: FleetQueued[];
  counts?: {holds?: number};
  contributions?: {complete?: boolean} | null;
  // The living status page's sections; null until the publisher builds them (status-page.model.ts).
  status_page?: StatusPage | null;
  // The fleet's timers, cron rows and standing intents; [] when the publisher could not build it.
  scheduled?: FleetScheduled[] | null;
  // What the weekly quota still buys against the open queue; null when it could not be built.
  queue_runway?: QueueRunway | null;
}

export type FleetColumn = 'working' | 'idle' | 'blocked' | 'needs-you';

// The summary is stale once nothing has refreshed it for this long; the main home publishes about
// every 7.6 minutes by design and the fleet-summary-stale alert fires at 900 s.
const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;
// Epoch seconds stay below this until the year 5138; a larger number is milliseconds.
const MS_EPOCH_FLOOR = 100_000_000_000;
const STALE_AFTER_MINUTES = 15;
export const STALE_AFTER_SECONDS = STALE_AFTER_MINUTES * SECONDS_PER_MINUTE;

export function columnOf(state: string): FleetColumn {
  switch (state) {
    case 'working':
      return 'working';
    case 'blocked':
    case 'failed':
      return 'blocked';
    case 'needs-decision':
    case 'needs-you':
      return 'needs-you';
    default:
      // idle, paused, done and anything new: not doing work, not asking.
      return 'idle';
  }
}

export function stateSince(child: FleetChild): number | null {
  const since = child.since_epoch ?? child.state_epoch;
  return typeof since === 'number' ? since : null;
}

// Lavish boards, PRs and reports are served over http(s); any other scheme
// (javascript:, data:) renders as plain text instead of a link.
export function safeBoardUrl(url: string | null | undefined): string | null {
  if (!url) {
    return null;
  }
  try {
    const {protocol} = new URL(url);
    return protocol === 'https:' || protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

// An address written into a call's text. It ends at white space or a quote/bracket; the
// punctuation a sentence puts after it is not part of it.
const ADDRESS_IN_TEXT = /https?:\/\/[^\s<>"'`]+/g;
const ADDRESS_TAIL = /[.,;:!?)\]}…]+$/;
// An address the publisher cut short ends in an ellipsis; it goes nowhere, so it is never a link.
const CUT_ADDRESS = /(?:…|\.{3})$/;
// A closing "- Board <address>" clause: the card's Open board button already carries the address.
const BOARD_CLAUSE = /(?:\s*[-–—,;:]\s*|\s+)Board\s+https?:\/\/[^\s<>"'`]*$/i;
// A Lavish review board (the box's tailnet name or loopback) beats any other address in a text.
const LAVISH_BOARD = /^https?:\/\/(?:[^/]+\.ts\.net|127\.0\.0\.1|localhost):4387(?:[/?#]|$)/;

export interface TextPart {
  text: string;
  /** Set when the part is an http(s) address: the full address, to render as a link. */
  href: string | null;
}

/** A text split into plain parts and addresses; every address is kept whole, never shortened. */
export function linkSegments(text: string | null | undefined): TextPart[] {
  const source = text ?? '';
  const parts: TextPart[] = [];
  let at = 0;
  const push = (value: string, href: string | null): void => {
    if (value) {
      parts.push({text: value, href});
    }
  };
  for (const match of source.matchAll(ADDRESS_IN_TEXT)) {
    if (CUT_ADDRESS.test(match[0])) {
      continue;
    }
    const address = match[0].replace(ADDRESS_TAIL, '');
    const href = safeBoardUrl(address);
    push(source.slice(at, match.index), null);
    push(address, href);
    at = match.index + address.length;
  }
  push(source.slice(at), null);
  return parts;
}

/** A task record's board address: its open_url, else the publisher's board_url. */
export function recordBoardUrl(r: {
  open_url?: string | null;
  board_url?: string | null;
}): string | null {
  return safeBoardUrl(r.open_url) ?? safeBoardUrl(r.board_url);
}

/** The board address a call's texts carry: a Lavish board first, else the first http(s) address. */
export function boardUrlIn(...texts: (string | null | undefined)[]): string | null {
  const found = texts.flatMap(t => linkSegments(t).flatMap(p => (p.href ? [p.href] : [])));
  return found.find(url => LAVISH_BOARD.test(url)) ?? found[0] ?? null;
}

// The publisher's report_url is relative to the published summary (/api/fleet); the backend
// serves the copied reports at /api/reports/<id>/report.md.
export function reportHref(url: string | null | undefined): string | null {
  const match = /^(?:\.\/)?reports\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})\/report\.md$/.exec(url ?? '');
  return match ? `/api/reports/${match[1]}/report.md` : safeBoardUrl(url);
}

// The captain's names for the homes; any other home shows its id.
const HOME_LABELS: Record<string, string> = {firstmate: 'main', 'fm-vps': 'vps', pc: 'pc'};

export function homeLabel(homeId: string | null | undefined): string | null {
  return homeId ? (HOME_LABELS[homeId] ?? homeId) : null;
}

/** The label of a known home, by its id or its label, or null for any other id (a task id, say). */
export function knownHomeLabel(id: string): string | null {
  if (Object.hasOwn(HOME_LABELS, id)) {
    return HOME_LABELS[id];
  }
  return Object.values(HOME_LABELS).includes(id) ? id : null;
}

/** An item's identity: its home plus its id, so equal ids in two homes stay two items. */
export function itemKey(homeId: string | null | undefined, id: string): string {
  return `${homeId ?? ''}/${id}`;
}

// The small line under a title: which home, then which project.
function metaOf(homeId: string | undefined, project: string | null | undefined): string | null {
  return [homeLabel(homeId), project].filter(Boolean).join(' · ') || null;
}

// Captain-facing text carries no ids, task kinds or status words. A summary that predates
// title_plain still has the raw titles; this strips the usual noise from them.
const COMMIT_PREFIX =
  /^(?:feat|fix|chore|docs|refactor|test|ci|build|perf|style)(?:\([^)]*\))?!?:\s*/i;
const KIND_PREFIX =
  /^(?:ship|scout|build|task|working|blocked|done|idle|paused|needs[- ]decision|decision|fyi)\s*[:\-–—]\s*/i;
const ISSUE_PREFIX = /^[\w.-]+#\d+[^:]{0,40}:\s*/;
const RUN_ID = /\s*(?:·\s*)?\brun:\s*\S+/gi;
const ULID = /\b[0-9A-HJKMNP-TV-Z]{26}\b/g;
// Web addresses and the publisher's report paths (data/<id>/report.md): the links live in their own fields.
const ADDRESS = /\s*\(?\bhttps?:\/\/[^\s)]+\)?/gi;
const REPORT_PATH = /\s*\(?(?:\S*\/)?data\/[\w.-]+\/[\w./-]*\.md\b\)?/gi;

export function plainTitle(raw: string | null | undefined, fallback = ''): string {
  let title = (raw ?? '')
    .replace(RUN_ID, '')
    .replace(ULID, '')
    .replace(ADDRESS, '')
    .replace(REPORT_PATH, '')
    .trim();
  for (const prefix of [COMMIT_PREFIX, KIND_PREFIX, ISSUE_PREFIX]) {
    title = title.replace(prefix, '');
  }
  if (/(?:…|\.\.\.)$/.test(title)) {
    // Cut off by the producer: drop the dangling word rather than show half of it.
    title = title.replace(/(?:…|\.\.\.)$/, '');
    title = title.slice(0, Math.max(title.lastIndexOf(' '), 0));
  }
  title = title.replace(/[\s,;:(\-–—]+$/, '').trim();
  if (!title) {
    return fallback;
  }
  return title.charAt(0).toUpperCase() + title.slice(1);
}

/** The router link to a call's own page; a legacy item without a home is addressed by id alone. */
export function askRoute(ask: Pick<AskView, 'homeId' | 'id'>): string[] {
  return ask.homeId ? ['/decisions', ask.homeId, ask.id] : ['/decisions', ask.id];
}

export interface AskView {
  id: string;
  key: string;
  homeId: string | null;
  home: string | null;
  title: string;
  project: string | null;
  meta: string | null;
  // The question as published: the call card shows it whole, its addresses linked.
  question: string;
  // The row's label (Needs you, Calls): the question without its web addresses and report paths,
  // else the call's own title.
  label: string;
  options: {label: string; recommended: boolean}[];
  // The call's own reason line, when the publisher sends one; shown under the question.
  reason: string | null;
  // The ask's full text (ask.detail), line breaks kept; null when the publisher sends none.
  detail: string | null;
  // The hold carries the P1 emergency marker: due now.
  emergency: boolean;
  // A call with options is a pick; one without is owed: it asks for the captain's own words.
  owed: boolean;
  // The structured board address (board_url, ask.link), else one written into the call's text.
  boardUrl: string | null;
  // The ask's own http(s) address (ask.link), shown as a link even when Open board holds it too.
  link: string | null;
  ageDays: number | null;
}

export type AskVerbVariant = 'error' | 'info' | 'neutral';

/**
 * The one word a call's row leads with. An emergency says so; any other call is read here and
 * answered elsewhere, since the page sends no answers.
 */
export function askVerb(ask: Pick<AskView, 'emergency'>): {
  label: string;
  variant: AskVerbVariant;
} {
  return ask.emergency
    ? {label: 'Emergency', variant: 'error'}
    : {label: 'Review', variant: 'neutral'};
}

/** How long a call has waited, in a word for a row's value: "Today", "1 day", "3 days"; "" when unknown. */
export function askWaited(ageDays: number | null): string {
  if (ageDays === null) {
    return '';
  }
  const whole = Math.floor(ageDays);
  if (whole < 1) {
    return 'Today';
  }
  return `${whole} ${whole === 1 ? 'day' : 'days'}`;
}

// The hold class the policy layer stamps on a hold's reason (backend FleetWatch.EmergencyMarker).
const EMERGENCY_MARKER = '[P1 emergency=';

export function isEmergencyReason(reason: string | null | undefined): boolean {
  return !!reason && reason.includes(EMERGENCY_MARKER);
}

// The fleet-policy call format every call reason carries: "[Tier 2 ...] [P1 monday=<date>] rec=<id>
// opts: <id>=<label>; <id>=<label> - <free reason>". The markers, rec and opts are machine text.
const POLICY_MARKERS = /\[(?:Tier|P1)\s[^\]]*\]\s*/g;
const DECODED_CALL = /^rec=(.*?)(?: opts: (.*?))?(?: - (.*))?$/s;

interface DecodedReason {
  options: AskView['options'];
  reason: string | null;
}

function decodeReason(reason: string | null | undefined): DecodedReason {
  const text = (reason ?? '').replace(POLICY_MARKERS, '').trim();
  const match = DECODED_CALL.exec(text);
  if (!match) {
    return {options: [], reason: text || null};
  }
  const rec = match[1].trim();
  const listed = (match[2] ?? '')
    .split(';')
    .map(entry => {
      const at = entry.indexOf('=');
      return at > 0
        ? {id: entry.slice(0, at).trim(), label: entry.slice(at + 1).trim()}
        : {id: '', label: ''};
    })
    .filter(o => o.id && o.label);
  const options = listed.length
    ? listed.map(o => ({label: o.label, recommended: o.id === rec}))
    : rec
      ? [{label: rec, recommended: true}]
      : [];
  // The recommended option reads first.
  options.sort((a, b) => Number(b.recommended) - Number(a.recommended));
  return {options, reason: match[3]?.trim() || null};
}

function withoutBoardClause(reason: string | null): string | null {
  return reason?.replace(BOARD_CLAUSE, '').trim() || null;
}

const FALLBACK_QUESTION = 'Needs your call';

// Every decisions_open item is a call for the captain: the publisher lists only what is
// captain-actionable (dated, blocked and parked holds are not in it). The question is the
// producer's ask.question when it emits one, else the item's summary.
export function asksOf(summary: FleetSummary): AskView[] {
  return (summary.decisions_open ?? []).map(d => {
    const asked = d.ask?.question?.trim();
    const question = asked || plainTitle(d.summary, FALLBACK_QUESTION);
    const options = (d.ask?.options ?? [])
      .filter(o => o.label?.trim())
      .map(o => ({
        label: o.label.trim(),
        recommended: o.recommended === true,
      }))
      // The recommended option reads first, as the contract's body does.
      .sort((a, b) => Number(b.recommended) - Number(a.recommended));
    const decoded = decodeReason(d.reason);
    // The publisher's own ask wins; the decoded call is only the fallback for a call without one.
    const shown = d.ask ? options : decoded.options;
    const homeId = d.home_id ?? null;
    const texts = [question, d.title_plain, d.summary, decoded.reason];
    // The structured address wins; else one written in the call's text. The short title and the
    // cut reason can lose it, so the full question is read too, a Lavish board first.
    const askLink = safeBoardUrl(d.ask?.link);
    const boardUrl =
      safeBoardUrl(d.board_url) ?? askLink ?? boardUrlIn(...texts, d.question, d.reason);
    const detail = typeof d.ask?.detail === 'string' ? d.ask.detail.trim() : '';
    return {
      id: d.id,
      key: itemKey(d.home_id, d.id),
      homeId,
      home: homeLabel(homeId),
      title: plainTitle(d.title_plain ?? d.summary, question),
      project: d.project ?? null,
      meta: metaOf(d.home_id, d.project),
      question,
      label: plainTitle(question) || plainTitle(d.title_plain ?? d.summary, FALLBACK_QUESTION),
      options: shown,
      reason: boardUrl !== null ? withoutBoardClause(decoded.reason) : decoded.reason,
      detail: detail || null,
      emergency: isEmergencyReason(d.reason),
      owed: shown.length === 0,
      boardUrl,
      link: askLink,
      ageDays: typeof d.hold_age_days === 'number' ? d.hold_age_days : null,
    };
  });
}

export interface WorkingView {
  id: string;
  key: string;
  title: string;
  project: string | null;
  meta: string | null;
  href: string | null;
  boardUrl: string | null;
  age: string | null;
  // A plain word for where the work is, from `doing`.
  phase: string;
  // The home the task runs in, for the row's chip.
  home: string | null;
}

// `doing` is the worker's own words ("harness busy", "validating (running)"); the captain reads a
// plain phase. Anything unknown is just "working".
export function phaseOf(doing: string | null | undefined): string {
  const text = (doing ?? '').toLowerCase();
  if (/merg/.test(text)) {
    return 'waiting to merge';
  }
  if (/valid|review|check|test|verify/.test(text)) {
    return 'in review';
  }
  return 'working';
}

// A feed time as epoch seconds: seconds or milliseconds as a number, or an ISO-8601 string.
export function epochOf(value: number | string | null | undefined): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > MS_EPOCH_FLOOR ? Math.floor(value / MS_PER_SECOND) : value;
  }
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : Math.floor(ms / MS_PER_SECOND);
  }
  return null;
}

export function workingOf(summary: FleetSummary, nowEpoch: number): WorkingView[] {
  return (summary.active_children ?? [])
    .filter(c => columnOf(c.state) === 'working')
    .map(c => {
      const since = epochOf(c.started_at) ?? stateSince(c);
      const project = c.project ?? c.repo ?? null;
      return {
        id: c.id,
        key: itemKey(c.home_id, c.id),
        title: plainTitle(c.title_plain ?? c.name, 'Untitled task'),
        project,
        meta: metaOf(c.home_id, project),
        href: recordBoardUrl(c),
        boardUrl: recordBoardUrl(c),
        age: since === null ? null : formatAge(since * MS_PER_SECOND, nowEpoch * MS_PER_SECOND),
        phase: phaseOf(c.doing),
        home: homeLabel(c.home_id),
      };
    });
}

export interface LandedView {
  id: string;
  key: string;
  title: string;
  project: string | null;
  meta: string | null;
  date: string | null;
  href: string | null;
  home: string | null;
  // When it landed (epoch seconds), once the publisher joins the ledger; orders Delivered.
  at: number | null;
}

export function landedOf(summary: FleetSummary): LandedView[] {
  return (summary.landed ?? []).map(l => ({
    id: l.id,
    key: itemKey(l.home_id, l.id),
    title: plainTitle(l.title_plain ?? l.title, 'Untitled task'),
    project: l.project ?? null,
    meta: metaOf(l.home_id, l.project),
    date: l.completion?.date ?? null,
    home: homeLabel(l.home_id),
    at: epochOf(l.landed_at),
    // No link is an honest answer; it renders dimmed rather than pointing somewhere invented.
    href: safeBoardUrl(l.pr_url) ?? reportHref(l.report_url),
  }));
}

const RESTART_LABEL: Record<RestartKind, string> = {
  proposals: 'Waiting on proposals',
  captain_word: 'Waiting on your word',
  date: 'Waiting for a date',
  after_work: 'Waiting on other work',
  event: 'Waiting on an event',
};
const LATER_FALLBACK_LABEL = 'Later';
// The queued[] hold buckets that put an item in Later.
const BUCKET_LABEL = new Map([
  ['aged', 'Waiting a while'],
  ['dated', 'Back on a date'],
  ['blocked', 'Blocked'],
]);

export interface LaterItem {
  id: string;
  key: string;
  title: string;
  project: string | null;
  meta: string | null;
  note: string | null;
}

export interface LaterGroup {
  label: string;
  items: LaterItem[];
}

export interface LaterView {
  total: number;
  groups: LaterGroup[];
}

function restartLabel(kind: string | undefined): string {
  return kind && kind in RESTART_LABEL ? RESTART_LABEL[kind as RestartKind] : LATER_FALLBACK_LABEL;
}

/** A queued item with a start date: Next lists it by day; a dated one without a date is parked. */
export function isDatedStart(q: FleetQueued): boolean {
  return q.hold_bucket === 'dated' && !!q.hold_until;
}

// The group a queued item in a hold bucket belongs to, or null when it is not held.
function queuedLabel(q: FleetQueued): string | null {
  if (isDatedStart(q)) {
    return null;
  }
  if (q.hold_bucket) {
    return BUCKET_LABEL.get(q.hold_bucket) || null;
  }
  // External holds (hold_kind set, hold_bucket null) are parked like aged holds.
  if (q.hold_kind) {
    return BUCKET_LABEL.get('aged') || null;
  }
  return null;
}

function queuedNote(q: FleetQueued): string | undefined {
  const until = q.hold_until ? `Back ${q.hold_until}` : '';
  const why = q.hold_bucket === 'blocked' ? (q.blocked_reason ?? q.hold_reason) : q.hold_reason;
  return [until, why?.trim()].filter(Boolean).join(' · ') || undefined;
}

// Later = what is not a call for the captain right now, once each per home: every hold and the
// queued[] items held by date, age or a blocker. The publisher caps holds, so the holds it
// counted but did not send (counts.holds minus holds[]) count on top of what is listed.
export function laterOf(summary: FleetSummary): LaterView {
  const items = new Map<string, {label: string; item: LaterItem}>();
  const add = (
    entry: {id: string; home_id?: string; project?: string; title_plain?: string},
    label: string,
    title: string | undefined,
    note: string | undefined
  ): void => {
    const key = itemKey(entry.home_id, entry.id);
    if (!items.has(key)) {
      items.set(key, {
        label,
        item: {
          id: entry.id,
          key,
          title: plainTitle(entry.title_plain ?? title, 'Untitled task'),
          project: entry.project ?? null,
          meta: metaOf(entry.home_id, entry.project),
          note: note?.trim() || null,
        },
      });
    }
  };
  const asks = new Set((summary.decisions_open ?? []).map(d => itemKey(d.home_id, d.id)));
  for (const h of summary.holds ?? []) {
    if (!asks.has(itemKey(h.home_id, h.id))) {
      add(h, restartLabel(h.restart?.kind), h.title, h.restart?.text);
    }
  }
  for (const q of summary.queued ?? []) {
    const label = queuedLabel(q);
    if (label && !asks.has(itemKey(q.home_id, q.id))) {
      add({...q, project: q.repo ?? undefined}, label, q.title, queuedNote(q));
    }
  }

  const groups = new Map<string, LaterGroup>();
  for (const {label, item} of items.values()) {
    const group = groups.get(label) ?? {label, items: []};
    group.items.push(item);
    groups.set(label, group);
  }
  const reported = summary.counts?.holds;
  const holdsSent = summary.holds?.length ?? 0;
  const holdsUnlisted = typeof reported === 'number' ? Math.max(0, reported - holdsSent) : 0;
  return {
    total: items.size + holdsUnlisted,
    groups: [...groups.values()],
  };
}

export type HealthTone = 'ok' | 'warn';

export interface HealthLine {
  tone: HealthTone;
  text: string;
}

// Invalid only because finished work still waits on validation or merge: nothing is missing.
export function onlyTerminalInFlight(home: FleetHome): boolean {
  return (
    home.published !== false &&
    home.valid === false &&
    home.invalidity?.kind === 'terminal_in_flight'
  );
}

// A home whose items may be missing: not published, or published as incomplete.
function homeIncomplete(home: FleetHome): boolean {
  return (home.published === false || home.valid === false) && !onlyTerminalInFlight(home);
}

// The homes whose items may be missing.
export function incompleteHomes(summary: FleetSummary): string[] {
  return (summary.homes ?? [])
    .filter(homeIncomplete)
    .map(h => homeLabel(h.id) ?? '')
    .filter(Boolean);
}

// The summary was published invalid, other than only for finished work waiting on validation.
function summaryInvalid(summary: FleetSummary): boolean {
  const homes = summary.homes ?? [];
  const onlyInFlight = homes.some(onlyTerminalInFlight) && !homes.some(homeIncomplete);
  return summary.valid === false && !onlyInFlight;
}

// The summary as a whole is incomplete: published invalid, or its contribution coverage is partial.
export function summaryIncomplete(summary: FleetSummary): boolean {
  return summaryInvalid(summary) || summary.contributions?.complete === false;
}

// The summary may be missing items of `homeId` (of any home when omitted): an absent item, or an
// empty list, is then unknown rather than "nothing". Contribution coverage is not part of this:
// it says nothing about whether a home's decision list is complete (it only reaches the health line).
export function mayMissItems(summary: FleetSummary, homeId?: string | null): boolean {
  return (
    summaryInvalid(summary) ||
    (summary.homes ?? []).some(h => homeIncomplete(h) && (!homeId || h.id === homeId))
  );
}

// One line for everything diagnostic. The publisher's own reason names tasks and states, which
// are not captain-facing words, so it is never printed; homes[] names which home is incomplete.
export function healthOf(
  summary: FleetSummary,
  nowEpoch: number,
  offline: boolean,
  stalled: number
): HealthLine {
  const clauses: string[] = [];
  const quiet = Math.max(0, nowEpoch - summary.generated_epoch);
  const generatedMs = summary.generated_epoch * MS_PER_SECOND;
  const nowMs = nowEpoch * MS_PER_SECOND;
  if (offline) {
    clauses.push(`Offline, showing the update from ${formatRelativeTime(generatedMs, nowMs)}`);
  } else if (quiet > STALE_AFTER_SECONDS) {
    clauses.push(`No update for ${formatAge(generatedMs, nowMs)}`);
  }
  const homes = incompleteHomes(summary);
  if (homes.length) {
    const which = homes.length === 1 ? `${homes[0]} home is` : `${homes.join(' and ')} homes are`;
    clauses.push(`The ${which} incomplete, so some items may be missing`);
  } else if (summaryIncomplete(summary)) {
    clauses.push('The fleet summary is incomplete, so some items may be missing');
  }
  if (stalled > 0) {
    clauses.push(`${stalled} ${stalled === 1 ? 'task is' : 'tasks are'} stuck`);
  }
  return clauses.length
    ? {tone: 'warn', text: `${clauses.join('. ')}.`}
    : {tone: 'ok', text: `Up to date, updated ${formatRelativeTime(generatedMs, nowMs)}.`};
}

// Tasks that are stuck: workers blocked now, plus the publisher's stalled items (`stalledKeys`,
// as (home, id) keys). A stalled backlog item that is also a blocked worker counts once.
export function stalledCount(
  summary: FleetSummary,
  stalledKeys: ReadonlySet<string> = new Set()
): number {
  const blocked = (summary.active_children ?? []).filter(c => columnOf(c.state) === 'blocked');
  const blockedKeys = new Set(blocked.map(c => itemKey(c.home_id, c.id)));
  let extra = 0;
  for (const key of stalledKeys) {
    if (!blockedKeys.has(key)) {
      extra += 1;
    }
  }
  return blocked.length + extra;
}
