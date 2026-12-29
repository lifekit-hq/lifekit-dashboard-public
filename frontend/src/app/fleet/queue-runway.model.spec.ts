import {type FleetSummary} from './fleet.model';
import {type QueueRunway, queueRunwayOf, UNKNOWN} from './queue-runway.model';

const NOW = Date.parse('2026-12-08T12:00:00Z') / 1000;
const MINUTE = 60;

// The lifekit-stack reference point (PR 969's live run): W 110, r 1.203, C 79.4, balance -30.6.
const REFERENCE: QueueRunway = {
  schema: 'fleet-queue-runway.v1',
  computed_epoch: NOW - 2 * MINUTE,
  workable_queue: 110,
  yield_per_percent: 1.203,
  capacity: 79.4,
  balance: -30.6,
  clear_by_epoch: 1798159769,
  clear_by_state: 'forecast',
  host_steps_waiting: 28,
  inputs: {
    merges_7d: 140,
    quota_used_percent_7d: 116.4,
    weekly_percent_left: 66,
    weekly_resets_at: 1797228000,
    quota_exhausted_at: 1796997000,
    merges_per_day: 20,
    intake_7d: 70,
    intake_per_day: 10,
  },
  unknown: {},
};

const summary = (block: unknown): FleetSummary => {
  const value: FleetSummary = {generated_epoch: NOW, queue_runway: block as QueueRunway | null};
  return value;
};

const view = (block: Partial<QueueRunway> | null | undefined, now = NOW) =>
  queueRunwayOf(
    summary(block === null || block === undefined ? block : {...REFERENCE, ...block}),
    now
  );

describe('queueRunwayOf', () => {
  it('words the reference block: items carried over, the clear-by day, W against C', () => {
    const v = view({});

    expect(v.published).toBe(true);
    expect(v.balance).toEqual({
      value: '31',
      note: 'items carried into next week',
      unknown: false,
      tone: 'short',
    });
    expect(v.clearBy).toEqual({value: 'Fri 25 Dec', note: 'forecast, UK time', unknown: false});
    expect(v.workable.value).toBe('110');
    expect(v.capacity.value).toBe('79');
    expect(v.basis).toBe('66% of the weekly quota left × 1.2 merges per 1%');
    expect(v.hostSteps).toEqual({
      value: '28',
      note: 'host steps waiting for hands',
      unknown: false,
    });
    expect(v.reasons).toEqual([]);
    expect(v.stale).toBe(false);
    expect(v.computed).toBe('Computed 2m ago');
  });

  it('reads a positive balance as merges to spare, and a zero one as even', () => {
    expect(view({balance: 12.4}).balance).toMatchObject({
      value: '+12',
      note: 'merges of quota to spare this week',
      tone: 'spare',
    });
    expect(view({balance: 0.2}).balance).toMatchObject({value: '0', tone: 'even'});
  });

  it('words the other clear-by states', () => {
    expect(view({clear_by_state: 'clear'}).clearBy).toMatchObject({value: 'Now', unknown: false});
    expect(
      view({clear_by_state: 'not_within_horizon', clear_by_epoch: null}).clearBy
    ).toMatchObject({value: 'Not within 8 weeks', unknown: false});
    expect(view({clear_by_state: 'unknown', clear_by_epoch: null}).clearBy).toMatchObject({
      value: UNKNOWN,
      unknown: true,
    });
    // A forecast with no time is not a date.
    expect(view({clear_by_epoch: null}).clearBy.value).toBe(UNKNOWN);
  });

  it('shows a null field as unknown with the publisher reason, never as 0', () => {
    const reason = 'the quota history is unreadable';
    const v = view({
      yield_per_percent: null,
      capacity: null,
      balance: null,
      clear_by_epoch: null,
      clear_by_state: 'unknown',
      inputs: {...REFERENCE.inputs, weekly_percent_left: null},
      unknown: {
        yield_per_percent: reason,
        capacity: reason,
        balance: reason,
        clear_by_epoch: reason,
      },
    });

    expect(v.balance).toMatchObject({value: UNKNOWN, unknown: true, tone: 'unknown'});
    expect(v.capacity).toMatchObject({value: UNKNOWN, unknown: true});
    expect(v.clearBy.value).toBe(UNKNOWN);
    expect(v.basis).toBeNull();
    // W and the host steps are still known.
    expect(v.workable.value).toBe('110');
    expect(v.hostSteps.value).toBe('28');
    expect(v.reasons).toEqual([reason]);
  });

  it('keeps the yield in the basis when only the percent left is unknown', () => {
    expect(view({inputs: {weekly_percent_left: null}}).basis).toBe(
      'unknown of the weekly quota left × 1.2 merges per 1%'
    );
  });

  it('reads a value of the wrong type as unknown', () => {
    const v = view({
      workable_queue: '110' as unknown as number,
      host_steps_waiting: Number.NaN,
    });
    expect(v.workable.value).toBe(UNKNOWN);
    expect(v.hostSteps.value).toBe(UNKNOWN);
  });

  it('reads everything as unknown when the publisher sent no block', () => {
    for (const block of [null, undefined, 'nope', [1, 2]]) {
      const v = queueRunwayOf(summary(block), NOW);
      expect(v.published).toBe(false);
      for (const figure of [v.balance, v.clearBy, v.workable, v.capacity, v.hostSteps]) {
        expect(figure.value).toBe(UNKNOWN);
      }
      expect(v.basis).toBeNull();
      expect(v.reasons).toEqual(['the fleet publisher has not published the queue runway']);
      // Not stale: there is no block to be old.
      expect(v.stale).toBe(false);
    }
  });

  it('says a block older than the 15-minute refresh window is stale', () => {
    expect(view({computed_epoch: NOW - 15 * MINUTE}).stale).toBe(false);
    const old = view({computed_epoch: NOW - 40 * MINUTE});
    expect(old.stale).toBe(true);
    expect(old.computed).toBe('Stale: computed 40m ago, older than the 15-minute refresh window');
    // The numbers stay on the card.
    expect(old.workable.value).toBe('110');
  });

  it('treats a block with no computed time as stale', () => {
    const v = view({computed_epoch: null});
    expect(v.stale).toBe(true);
    expect(v.computed).toBe('Stale: computed at an unknown time');
  });
});
