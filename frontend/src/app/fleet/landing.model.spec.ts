import {asksOf, landedOf, laterOf, workingOf} from './fleet.model';
import {badgeCount, callsOf, deliveredOf, homesOf, nextOf} from './landing.model';
import fixture from './testing/fleet-summary.json';
import twoHomes from './testing/fleet-summary-two-homes.json';

describe('the Calls badge', () => {
  const asks = asksOf({
    generated_epoch: 1,
    decisions_open: [
      {id: 'a', summary: 'A call'},
      {id: 'b', summary: 'B call', reason: '[P1 emergency=outage] disk full'},
    ],
  });

  it('marks an emergency from its hold reason and hides the marker', () => {
    expect(asks.map(a => a.emergency)).toEqual([false, true]);
    expect(asks[1].reason).toBe('disk full');
  });

  it('counts every open call, emergency or not', () => {
    expect(badgeCount(asks)).toBe(2);
    expect(badgeCount(asksOf({generated_epoch: 1, decisions_open: [{id: 'a'}]}))).toBe(1);
    expect(badgeCount([])).toBe(0);
  });
});

describe('callsOf', () => {
  const asks = asksOf({
    generated_epoch: 1,
    decisions_open: [
      {id: 'owed', summary: 'Create the account', hold_age_days: 9},
      {
        id: 'old',
        summary: 'Old pick',
        hold_age_days: 5,
        ask: {question: 'Q?', options: [{id: 'y', label: 'Yes'}]},
      },
      {
        id: 'new',
        summary: 'New pick',
        hold_age_days: 1,
        ask: {question: 'Q2?', options: [{id: 'y', label: 'Yes'}]},
      },
      {
        id: 'fire',
        summary: 'Fire',
        reason: '[P1 emergency=x]',
        ask: {question: 'Q3?', options: [{id: 'y', label: 'Yes'}]},
      },
    ],
  });

  it('lists emergencies first, then picks oldest first, then owed actions', () => {
    expect(callsOf(asks).open.map(a => a.id)).toEqual(['fire', 'old', 'new', 'owed']);
  });
});

describe('a call with no ask', () => {
  it('is owed', () => {
    const [noAsk] = asksOf({generated_epoch: 1, decisions_open: [{id: 'a', summary: 'Create it'}]});
    expect(noAsk).toMatchObject({owed: true, options: []});
  });

  it('is not owed when the ask offers options', () => {
    const [ask] = asksOf({
      generated_epoch: 1,
      decisions_open: [{id: 'a', ask: {question: 'Q?', options: [{id: 'y', label: 'Yes'}]}}],
    });
    expect(ask).toMatchObject({owed: false});
  });
});

describe('homesOf', () => {
  it('reports working, idle and off per home, with the last time each was seen', () => {
    const now = 1_000_100;
    const homes = homesOf(
      {
        generated_epoch: 1_000_000,
        active_children: [{id: 'w', home_id: 'firstmate', state: 'working'}],
        homes: [
          {id: 'firstmate', published: true, valid: true, generated_epoch: 1_000_050},
          {id: 'fm-vps', published: true, valid: true, generated_epoch: 1_000_050},
          {id: 'pc', published: true, valid: true, generated_epoch: 900_000},
        ],
      },
      now
    );
    expect(homes.map(h => [h.label, h.state])).toEqual([
      ['main', 'working'],
      ['vps', 'idle'],
      ['pc', 'off'],
    ]);
    expect(homes[2].seenText).not.toBeNull();
  });

  it("takes the published PC's own state and last seen, not the summary's time", () => {
    const homes = homesOf(
      {
        generated_epoch: 1_000_000,
        homes: [
          {id: 'fm-vps', published: true, valid: true, generated_epoch: 1_000_000},
          {
            id: 'pc',
            published: true,
            remote: true,
            valid: true,
            reason: null,
            last_seen_epoch: 999_700,
            state: 'working',
          },
          {
            id: 'pc2',
            published: true,
            remote: true,
            valid: true,
            last_seen_epoch: null,
            state: 'off',
          },
        ],
      },
      1_000_100
    );
    expect(homes.map(h => [h.label, h.state, h.seen])).toEqual([
      ['vps', 'idle', 1_000_000],
      ['pc', 'working', 999_700],
      ['pc2', 'off', null],
    ]);
    expect(homes[2].seenText).toBeNull();
  });

  it('takes a PC quiet past the stale limit, or never seen, as off however it was published', () => {
    const pc = {published: true, remote: true, valid: true, state: 'working'};
    const homes = homesOf(
      {
        generated_epoch: 1_000_000,
        homes: [
          {...pc, id: 'pc', last_seen_epoch: 999_000},
          {...pc, id: 'pc2', last_seen_epoch: null},
          {...pc, id: 'pc3', last_seen_epoch: 999_700, state: 'off'},
        ],
      },
      1_000_100
    );
    expect(homes.map(h => h.state)).toEqual(['off', 'off', 'off']);
  });

  it('takes an unpublished home as off, and a fresh invalid home as idle and incomplete', () => {
    const homes = homesOf(
      {
        generated_epoch: 1000,
        homes: [
          {id: 'fm-vps', published: false},
          {id: 'firstmate', valid: false, generated_epoch: 1000},
        ],
      },
      1010
    );
    expect(homes.map(h => [h.state, h.incomplete])).toEqual([
      ['off', false],
      ['idle', true],
    ]);
  });

  it('draws a fresh invalid home working, and a quiet invalid home off and not marked', () => {
    const invalid = {valid: false, invalidity: {kind: 'child_current_unavailable', ids: []}};
    const homes = homesOf(
      {
        generated_epoch: 1000,
        active_children: [{id: 't1', state: 'working', home_id: 'firstmate'}],
        homes: [
          {id: 'firstmate', ...invalid, generated_epoch: 1000},
          {id: 'fm-vps', ...invalid, generated_epoch: 1000 - 20 * 60},
        ],
      },
      1010
    );
    expect(homes.map(h => [h.state, h.incomplete])).toEqual([
      ['working', true],
      ['off', false],
    ]);
  });

  it('keeps a home invalid only for terminal_in_flight working or idle and complete, any other invalidity incomplete', () => {
    const inFlight = {kind: 'terminal_in_flight', ids: ['t1']};
    const homes = homesOf(
      {
        generated_epoch: 1000,
        active_children: [{id: 't1', state: 'working', home_id: 'firstmate'}],
        homes: [
          {id: 'firstmate', valid: false, invalidity: inFlight},
          {id: 'fm-vps', valid: false, invalidity: inFlight},
          {id: 'fm-lab', valid: false, invalidity: {kind: 'other', ids: []}},
          {id: 'fm-x', valid: false},
          {id: 'fm-y', published: false, valid: false, invalidity: inFlight},
        ],
      },
      1010
    );
    expect(homes.map(h => [h.state, h.incomplete])).toEqual([
      ['working', false],
      ['idle', false],
      ['idle', true],
      ['idle', true],
      ['off', false],
    ]);
  });

  it('calls a home off after 15 quiet minutes, not 5', () => {
    const summary = {generated_epoch: 1000, homes: [{id: 'fm-vps'}]};
    expect(homesOf(summary, 1000 + 14 * 60)[0].state).toBe('idle');
    expect(homesOf(summary, 1000 + 16 * 60)[0].state).toBe('off');
  });

  it('is one home for a summary without homes[], and carries no count', () => {
    const [home] = homesOf(fixture as never, 1_000_060);
    expect(home).toMatchObject({label: 'vps'});
    expect(Object.keys(home).sort()).toEqual([
      'id',
      'incomplete',
      'label',
      'seen',
      'seenText',
      'state',
    ]);
  });

  it('shows no pc home until the publisher sends one', () => {
    expect(homesOf(twoHomes as never, 1_000_060).map(h => h.label)).not.toContain('pc');
  });
});

describe('nextOf board address', () => {
  it('carries a queued item board address', () => {
    const board = 'http://dashboard-host.example.ts.net:4387/session/12b5d64c38b4ae60';
    const next = nextOf({
      generated_epoch: 1,
      queued: [
        {id: 'a', title: 'A', board_url: board},
        {id: 'b', title: 'B'},
      ],
    } as never);
    expect(next.groups[0].items.map(i => i.boardUrl)).toEqual([board, null]);
  });
});

describe('nextOf', () => {
  it('orders dated starts by day, ready items by priority, then those waiting on another task', () => {
    const next = nextOf({
      generated_epoch: 1,
      queued: [
        {id: 'r2', title: 'Ready low', priority: 5},
        {id: 'w1', title: 'Waits', blocked_by_ids: ['r1']},
        {id: 'd2', title: 'Later day', hold_bucket: 'dated', hold_until: '2026-10-21'},
        {id: 'r1', title: 'Ready high', priority: 1},
        {id: 'd1', title: 'Soon', hold_bucket: 'dated', hold_until: '2026-10-19'},
        {id: 'held', title: 'Parked', hold_kind: 'external'},
        {id: 'r0', title: 'No priority'},
      ],
    });
    expect(
      next.groups.map(g => [g.label.replace(/^(\w{3}),/, '$1'), g.items.map(i => i.title)])
    ).toEqual([
      ['Mon 19 Oct', ['Soon']],
      ['Wed 21 Oct', ['Later day']],
      ['Ready, by priority', ['Ready high', 'Ready low', 'No priority']],
      ['Waiting on another task', ['Waits']],
    ]);
    expect(next.total).toBe(6);
  });

  it('leaves a dated item with no date to Parked, never in Next', () => {
    const summary = {
      generated_epoch: 1,
      queued: [{id: 'nodate', title: 'No date given', hold_bucket: 'dated'}],
    };
    expect(nextOf(summary).total).toBe(0);
    expect(laterOf(summary).groups.flatMap(g => g.items.map(i => i.id))).toEqual(['nodate']);
  });

  it('keeps the feed order while the publisher sends no priority', () => {
    const next = nextOf({
      generated_epoch: 1,
      queued: [
        {id: 'a', title: 'First'},
        {id: 'b', title: 'Second'},
      ],
    });
    expect(next.groups[0].items.map(i => i.title)).toEqual(['First', 'Second']);
  });

  it('leaves a call, a held item and an empty queue out', () => {
    expect(nextOf({generated_epoch: 1}).total).toBe(0);
    const fromFixture = nextOf(fixture as never);
    expect(fromFixture.groups.flatMap(g => g.items.map(i => i.key))).toEqual([
      '/q-dated',
      '/q-plain',
    ]);
  });
});

describe('what the feed does not carry yet', () => {
  it('shows a working row without started_at, falling back to the state age', () => {
    const [row] = workingOf(fixture as never, 1_000_060);
    expect(row).toMatchObject({age: '11m', phase: 'working'});
  });

  it('prefers started_at, in seconds, milliseconds or ISO-8601', () => {
    const now = 1_800_000_000;
    const at = (started: number | string): string | null =>
      workingOf(
        {generated_epoch: 1, active_children: [{id: 'a', state: 'working', started_at: started}]},
        now
      )[0].age;
    expect(at(now - 3600)).toBe('1h');
    expect(at((now - 3600) * 1000)).toBe('1h');
    expect(at(new Date((now - 3600) * 1000).toISOString())).toBe('1h');
  });

  it("maps the worker's words to a plain phase", () => {
    const phase = (doing: string): string =>
      workingOf({generated_epoch: 1, active_children: [{id: 'a', state: 'working', doing}]}, 1)[0]
        .phase;
    expect(phase('harness busy')).toBe('working');
    expect(phase('validating (running)')).toBe('in review');
    expect(phase('waiting to merge')).toBe('waiting to merge');
  });

  it('orders Delivered by landed_at when present and keeps the feed order otherwise', () => {
    const rows = landedOf({
      generated_epoch: 1,
      landed: [
        {id: 'a', title: 'A'},
        {id: 'b', title: 'B', landed_at: 200},
        {id: 'c', title: 'C', landed_at: 300},
        {id: 'd', title: 'D'},
      ],
    });
    expect(deliveredOf(rows).map(r => r.id)).toEqual(['c', 'b', 'a', 'd']);
  });
});
