import {homeLabel} from '../fleet/fleet.model';

export type ScreenStatus = 'changed' | 'added' | 'removed';

export interface ScreenImage {
  name: string;
  status: ScreenStatus;
  /** An image file name under the item, null for an added screen. */
  before: string | null;
  /** An image file name under the item, null for a removed screen. */
  after: string | null;
}

/** One open or recently merged pull request that changes screen baselines (docs/SCREEN-CHANGES.md). */
export interface ScreenChange {
  id: string;
  home_id: string;
  repo: string;
  pr: number;
  title: string;
  url: string | null;
  /** Epoch seconds the change was opened or last updated. */
  ts: number;
  /** Absent in feeds from before the publisher wrote it: open. */
  state?: 'open' | 'merged';
  /** Epoch seconds it merged, with `state` merged. */
  merged_epoch?: number | null;
  screens: ScreenImage[];
}

export interface ScreensPayload {
  schema: string;
  status: 'ok' | 'empty';
  items: ScreenChange[];
}

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86_400;

/** The pull request as the captain says it: `lifekit-dashboard#212`. */
export function prRef(item: Pick<ScreenChange, 'repo' | 'pr'>): string {
  return `${item.repo}#${item.pr}`;
}

/** `/api/fleet/screens/<id>/<file>`: the backend serves only images the feed lists. */
export function imageUrl(itemId: string, file: string): string {
  return `/api/fleet/screens/${encodeURIComponent(itemId)}/${encodeURIComponent(file)}`;
}

/** `fleet-phone-light` as `fleet phone light`: the baseline's own name, spaced. */
export function screenLabel(name: string): string {
  return name.replace(/[-_]+/g, ' ').trim();
}

/** How long ago, for a row's meta line; empty for a time in the future or missing. */
export function sinceText(ts: number, nowEpoch: number): string {
  const seconds = nowEpoch - ts;
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '';
  }
  if (seconds < HOUR) {
    return `${Math.max(1, Math.floor(seconds / MINUTE))} min ago`;
  }
  if (seconds < DAY) {
    return `${Math.floor(seconds / HOUR)} h ago`;
  }
  return `${Math.floor(seconds / DAY)} d ago`;
}

/** The line under a title: where it is, how many screens, and how long ago. */
export function metaLine(item: ScreenChange, nowEpoch: number): string {
  const count = item.screens.length;
  const mergedAt = item.state === 'merged' ? item.merged_epoch : null;
  return [
    homeLabel(item.home_id),
    `${count} ${count === 1 ? 'screen' : 'screens'}`,
    mergedAt ? `merged ${sinceText(mergedAt, nowEpoch)}`.trim() : sinceText(item.ts, nowEpoch),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Whether a response body has the feed's shape. */
export function isScreensPayload(payload: unknown): payload is ScreensPayload {
  const p = payload as Partial<ScreensPayload> | null;
  return !!p && typeof p === 'object' && Array.isArray(p.items) && typeof p.status === 'string';
}
