// The status page's `pipeline` list: one row per item type and stage of the six-stage queue model
// (lifekit-stack scripts/fleet-publisher/README.md "Pipeline view"), the store a detail of the row.
// The page reads it and never counts anything itself; it groups the rows by stage and words them.
// An unread row (`read: false`) has no numbers: it shows `-` and the publisher's reason, never 0.

import {type StatusPage, type StatusPipelineRow} from './status-page.model';

export const PIPELINE_STAGES = [
  'capture',
  'evaluate',
  'shape',
  'build',
  'deliver',
  'learn',
] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86_400;

const STAGE_LABEL: Record<PipelineStage, string> = {
  capture: 'Capture',
  evaluate: 'Evaluate',
  shape: 'Shape',
  build: 'Build',
  deliver: 'Deliver',
  learn: 'Learn',
};

// The item types in the captain's words; an unknown type shows as itself, capitalised.
const TYPE_LABEL: Record<string, string> = {
  build: 'Work',
  idea: 'Ideas',
  scout: 'Scout finds',
  clip: 'Clips',
  finance: 'Finance',
  doc: 'Documents',
  ask: 'Asks',
  alert: 'Alerts',
  ops: 'Ops jobs',
};

export const NO_VALUE = '-';

export interface PipelineRow {
  key: string;
  label: string;
  // The stores counted into the row, as a detail line.
  stores: string | null;
  // Every number is `-` when the row is unread, and when the publisher has none for it.
  count: string;
  oldest: string;
  threshold: string;
  stalled: string;
  // Set when the row was not read: the publisher's reason, or a plain line when it gave none.
  unread: string | null;
  // The row has stalled items.
  flagged: boolean;
}

export interface PipelineStageView {
  stage: PipelineStage;
  label: string;
  rows: PipelineRow[];
}

export interface PipelineView {
  stages: PipelineStageView[];
  unread: number;
  stalled: number;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** A compact length of time: `45m`, `3h`, `2d`; under a minute it is `<1m`. */
export function durationText(seconds: number): string {
  if (seconds < SECONDS_PER_MINUTE) {
    return '<1m';
  }
  if (seconds < SECONDS_PER_HOUR) {
    return `${Math.floor(seconds / SECONDS_PER_MINUTE)}m`;
  }
  if (seconds < SECONDS_PER_DAY) {
    return `${Math.floor(seconds / SECONDS_PER_HOUR)}h`;
  }
  return `${Math.floor(seconds / SECONDS_PER_DAY)}d`;
}

function numberOf(value: number | null | undefined): string {
  return isCount(value) ? String(value) : NO_VALUE;
}

function labelOf(type: string | null | undefined, id: string): string {
  const key = text(type) ?? id.split(':')[0];
  return TYPE_LABEL[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

function rowOf(item: StatusPipelineRow): PipelineRow {
  // Only an explicit `read: false` is unread; a row read as empty is `read: true`, count 0.
  const unread = item.read === false;
  const stores = (item.stores ?? []).map(s => text(s)).filter((s): s is string => !!s);
  return {
    key: item.id,
    label: labelOf(item.type, item.id),
    stores: stores.length ? stores.join(', ') : null,
    count: unread ? NO_VALUE : numberOf(item.count),
    oldest: unread || !isCount(item.oldest_age_s) ? NO_VALUE : durationText(item.oldest_age_s),
    threshold: isCount(item.threshold_s) ? durationText(item.threshold_s) : NO_VALUE,
    stalled: unread ? NO_VALUE : numberOf(item.stalled),
    unread: unread ? (text(item.reason) ?? 'Not read, no reason published') : null,
    flagged: !unread && isCount(item.stalled) && item.stalled > 0,
  };
}

/**
 * The pipeline rows grouped by the six stages in stage order, each stage always listed (a stage the
 * publisher sent no row for has an empty `rows`), rows within a stage in the publisher's order.
 * Null when the publisher did not send the list, or sent it empty; a row with no id or a stage
 * outside the six is skipped.
 */
export function pipelineOf(page: StatusPage | null | undefined): PipelineView | null {
  const list = page?.pipeline;
  if (!Array.isArray(list) || !list.length) {
    return null;
  }
  const byStage = new Map<string, PipelineRow[]>();
  let unread = 0;
  let stalled = 0;
  for (const item of list) {
    const stage = text(item?.stage)?.toLowerCase();
    if (!item?.id || !stage || !(PIPELINE_STAGES as readonly string[]).includes(stage)) {
      continue;
    }
    const row = rowOf(item);
    byStage.set(stage, [...(byStage.get(stage) ?? []), row]);
    unread += row.unread ? 1 : 0;
    stalled += row.flagged && isCount(item.stalled) ? item.stalled : 0;
  }
  return {
    stages: PIPELINE_STAGES.map(stage => ({
      stage,
      label: STAGE_LABEL[stage],
      rows: byStage.get(stage) ?? [],
    })),
    unread,
    stalled,
  };
}

/** What the section says when the list is not there. */
export function pipelineUnavailable(page: StatusPage | null | undefined): string {
  return page
    ? 'Unavailable: the fleet publisher has not published the queue list.'
    : 'Unavailable: the fleet publisher has not published the status page.';
}
