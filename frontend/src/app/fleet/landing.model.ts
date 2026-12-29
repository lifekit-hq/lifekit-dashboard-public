// View builders for the landing page (Now / Needs you / Next / Delivered, the status strip).
// Everything degrades without the fields a summary may lack (started_at, landed_at, priority):
// a missing field is a gap in the row, never an invented value.

import {formatRelativeTime} from '@lifekit-hq/core/format';

import {
  type AskView,
  type FleetSummary,
  homeLabel,
  isDatedStart,
  itemKey,
  type LandedView,
  onlyTerminalInFlight,
  plainTitle,
  recordBoardUrl,
  STALE_AFTER_SECONDS,
} from './fleet.model';

const MS_PER_SECOND = 1000;
const ISO_DAY_LENGTH = 'YYYY-MM-DD'.length;
const DISPLAY_ZONE = 'Europe/London';

/** The number on the Calls badge: every open call, any day. 0 hides it. */
export function badgeCount(asks: readonly AskView[]): number {
  return asks.length;
}

export interface CallsView {
  /** Emergency calls first, then the oldest hold first; calls with options before owed ones. */
  open: AskView[];
}

function ageOf(ask: AskView): number {
  return ask.ageDays ?? 0;
}

export function callsOf(asks: readonly AskView[]): CallsView {
  const open = [...asks].sort(
    (a, b) =>
      Number(b.emergency) - Number(a.emergency) ||
      Number(a.owed) - Number(b.owed) ||
      ageOf(b) - ageOf(a)
  );
  return {open};
}

export type HomeState = 'working' | 'idle' | 'off';

export interface HomeStatus {
  id: string;
  label: string;
  state: HomeState;
  /** Epoch seconds the home last published, null when it never has. */
  seen: number | null;
  /** "3 min ago"; the status line reads state and last seen only, never a count. */
  seenText: string | null;
  /** Published and fresh but invalid (it cannot read a child, say): drawn by its state, marked, never off. */
  incomplete: boolean;
}

function remoteState(state: string | undefined): HomeState {
  return state === 'working' || state === 'idle' ? state : 'off';
}

// One entry per home the publisher knows. A summary without homes[] is the single legacy home.
// A home that did not publish or has been quiet past the stale limit is off. A fresh home that is invalid
// (bar finished work waiting on validation) keeps its working or idle state and is marked incomplete.
export function homesOf(summary: FleetSummary, nowEpoch: number): HomeStatus[] {
  const working = new Set(
    (summary.active_children ?? []).filter(c => c.state === 'working').map(c => c.home_id ?? '')
  );
  const homes = summary.homes?.length
    ? summary.homes.map(h => ({
        id: h.id,
        ok: h.published !== false,
        incomplete: h.published !== false && h.valid === false && !onlyTerminalInFlight(h),
        seen: h.remote
          ? (h.last_seen_epoch ?? null)
          : (h.generated_epoch ?? summary.generated_epoch),
        key: h.id,
        // The PC publishes no items: the publisher states whether it is working, idle or off,
        // and the age rule below still turns it off when it has been quiet too long.
        remote: h.remote ? remoteState(h.state) : null,
      }))
    : [
        {
          id: 'fm-vps',
          ok: true,
          incomplete: summary.valid === false,
          seen: summary.generated_epoch,
          key: '',
          remote: null,
        },
      ];
  return homes.map(h => {
    const quiet = h.seen === null || nowEpoch - h.seen > STALE_AFTER_SECONDS;
    const state: HomeState =
      !h.ok || quiet ? 'off' : (h.remote ?? (working.has(h.key) ? 'working' : 'idle'));
    return {
      id: h.id,
      label: homeLabel(h.id) ?? h.id,
      state,
      seen: h.seen,
      incomplete: state !== 'off' && h.incomplete,
      seenText: h.seen
        ? formatRelativeTime(h.seen * MS_PER_SECOND, nowEpoch * MS_PER_SECOND)
        : null,
    };
  });
}

export interface NextItem {
  key: string;
  title: string;
  home: string | null;
  note: string | null;
  boardUrl: string | null;
}

export interface NextGroup {
  label: string;
  items: NextItem[];
}

export interface NextView {
  groups: NextGroup[];
  total: number;
}

const DAY_FORMAT = new Intl.DateTimeFormat('en-GB', {
  timeZone: DISPLAY_ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

function dayLabel(date: string): string {
  const ms = Date.parse(`${date}T12:00:00Z`);
  return Number.isNaN(ms) ? date : DAY_FORMAT.format(new Date(ms));
}

const READY = 'Ready, by priority';
const WAITING = 'Waiting on another task';

// What runs next from queued[]: dated starts by day, then the ready items by priority (the feed
// order stands while the publisher sends no priority), then those waiting on another task. Items
// held for any other reason are Later's, not Next's.
export function nextOf(summary: FleetSummary): NextView {
  const dated = new Map<string, NextItem[]>();
  const ready: {item: NextItem; priority: number}[] = [];
  const waiting: NextItem[] = [];
  const asks = new Set((summary.decisions_open ?? []).map(d => itemKey(d.home_id, d.id)));
  for (const q of summary.queued ?? []) {
    const key = itemKey(q.home_id, q.id);
    if (asks.has(key)) {
      continue;
    }
    const item: NextItem = {
      key,
      title: plainTitle(q.title_plain ?? q.title, 'Untitled task'),
      home: homeLabel(q.home_id),
      note: null,
      boardUrl: recordBoardUrl(q),
    };
    if (isDatedStart(q) && q.hold_until) {
      const day = q.hold_until.slice(0, ISO_DAY_LENGTH);
      dated.set(day, [...(dated.get(day) ?? []), item]);
    } else if (q.hold_bucket || q.hold_kind) {
      continue;
    } else if (q.blocked_by_ids?.length) {
      waiting.push(item);
    } else {
      ready.push({item, priority: q.priority ?? Number.POSITIVE_INFINITY});
    }
  }
  const groups: NextGroup[] = [...dated.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, items]) => ({label: dayLabel(day), items}));
  if (ready.length) {
    // Array.sort is stable: equal priorities keep the feed's order.
    groups.push({
      label: READY,
      items: ready.sort((a, b) => a.priority - b.priority).map(r => r.item),
    });
  }
  if (waiting.length) {
    groups.push({label: WAITING, items: waiting});
  }
  return {groups, total: groups.reduce((n, g) => n + g.items.length, 0)};
}

/** Delivered: the newest first by landed time when the feed has it, else the feed's order. */
export function deliveredOf(landed: readonly LandedView[]): LandedView[] {
  return landed
    .map((row, index) => ({row, index}))
    .sort((a, b) => (b.row.at ?? 0) - (a.row.at ?? 0) || a.index - b.index)
    .map(x => x.row);
}
