import {
  accountReadout,
  accountsOf,
  burnDownOf,
  type QuotaPayload,
  type QuotaRow,
  type QuotaSnapshot,
  type QuotaWindow,
  splitAccounts,
  unusedAtResetOf,
  weekForecast,
} from './quota.model';

const HOUR = 3600;

/** A value a test has already established is there. */
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('expected a value');
  }
  return value;
}

const RESET_ISO = '2026-10-19T06:00:00Z';
const RESET = Date.parse(RESET_ISO) / 1000;
const START = RESET - 7 * 24 * HOUR;
// Five days and six hours into the week: 75% of it.
const NOW = START + 126 * HOUR;

const win = (used: number | null, resets: string | null = RESET_ISO): QuotaWindow => ({
  percent_used: used,
  resets_at: resets,
});

function row(slot: number | null, ts: number, week: number | null): QuotaRow {
  return {
    ts,
    slot,
    five_hour: win(week === null ? null : 10, week === null ? null : '2026-10-17T15:10:00Z'),
    seven_day: week === null ? win(null, null) : win(week),
    fable_week: win(week === null ? null : 3),
  };
}

function snapshot(over: Partial<QuotaSnapshot> = {}): QuotaSnapshot {
  return {
    generated_epoch: NOW,
    stale: false,
    windows: {
      seven_day: {
        percent_remaining: 22,
        burn_multiple: 1.04,
        reserve_percent_points: -3,
        resets_at: RESET,
      },
    },
    runway_seconds: 40_000,
    projected_exhausted_at: NOW + 40_000,
    runway_status: 'projected_exhaustion',
    limiting_window: 'seven_day',
    ...over,
  };
}

describe('accountsOf', () => {
  it('groups by slot and reads the newest sample of each', () => {
    const accounts = accountsOf(
      [row(2, NOW - HOUR, 40), row(1, NOW - HOUR, 70), row(1, NOW, 78), row(null, NOW, 99)],
      null
    );

    expect(accounts.map(a => a.slot)).toEqual([1, 2]);
    expect(accounts[0].used).toBe(78);
    expect(accounts[0].window).toEqual({start: START, end: RESET});
    expect(accounts[0].burn).toBeCloseTo(78 / 75, 5);
  });

  it('forecasts the run-out as the used share carried on at the rate so far', () => {
    const [account] = accountsOf([row(1, NOW, 78)], null);

    // 75% of the week gave 78%, so 100% lands at 75/78 of the way... after 5.25 / 0.78 days.
    expect(account.exhaustedAt).toBe(Math.round(START + (126 * HOUR) / 0.78));
    expect(account.endUsed).toBe(100);
  });

  it('says it lasts when the pace stays under the allowance', () => {
    const [account] = accountsOf([row(1, NOW, 30)], null);

    expect(account.exhaustedAt).toBeNull();
    expect(account.endUsed).toBeCloseTo(40, 5);
    expect(accountReadout(account)).toContain('lasts to');
  });

  it('takes the gauge projection when its numbers are this account', () => {
    const [account] = accountsOf([row(1, NOW, 78)], snapshot({projected_exhausted_at: NOW + 1000}));

    expect(account.exhaustedAt).toBe(NOW + 1000);
  });

  it('ignores a snapshot that is stale or another account', () => {
    const own = Math.round(START + (126 * HOUR) / 0.78);

    expect(
      accountsOf([row(1, NOW, 78)], snapshot({stale: true, projected_exhausted_at: 5}))[0]
        .exhaustedAt
    ).toBe(own);
    expect(
      accountsOf([row(1, NOW, 50)], snapshot({projected_exhausted_at: 5}))[0].exhaustedAt
    ).not.toBe(5);
  });

  it('keeps an account whose newest sample is unreadable as unreadable, never zero', () => {
    const accounts = accountsOf([row(3, NOW - HOUR, 60), row(3, NOW, null), row(1, NOW, 20)], null);
    const split = splitAccounts(accounts);

    expect(split.unreadable).toEqual([3]);
    expect(split.readable.map(a => a.slot)).toEqual([1]);
    expect(accounts[1].used).toBeNull();
    expect(accountReadout(accounts[1])).toBe('unreadable');
  });
});

describe('burnDownOf', () => {
  const rows = [row(1, START + HOUR, 5), row(1, NOW - HOUR, 77), row(1, NOW, 78)];

  it('has nothing to draw when no account can be read', () => {
    expect(burnDownOf([], [], false)).toBeNull();
    expect(
      burnDownOf(accountsOf([row(3, NOW, null)], null), [row(3, NOW, null)], false)
    ).toBeNull();
  });

  it('draws the used line, a dashed forecast, the even pace and a reset marker on an hourly week', () => {
    const accounts = accountsOf(rows, null);
    const chart = burnDownOf(accounts, rows, false);

    expect(chart).not.toBeNull();
    const {spec} = must(chart);
    expect(spec.dates).toHaveLength(169);
    expect(spec.markers).toEqual([{index: 168, label: expect.stringContaining('Resets')}]);
    const used = must(spec.series.find(s => s.label === 'Slot 1'));
    expect(used.values[1]).toBe(5);
    expect(used.values[125]).toBe(77);
    expect(used.values[126]).toBe(78);
    expect(used.values[2]).toBeNull();
    const forecast = must(spec.series.find(s => s.dashed));
    expect(forecast.values[126]).toBe(78);
    expect(forecast.values.filter(v => v !== null)).toHaveLength(2);
    const ideal = must(spec.series.find(s => s.label === 'Even pace'));
    expect(ideal.values[0]).toBe(0);
    expect(ideal.values[84]).toBe(50);
    expect(ideal.values[168]).toBe(100);
    expect(must(chart).readAt).toBe(NOW);
  });

  it('labels one tick a day and leaves the rest empty', () => {
    const {spec} = must(burnDownOf(accountsOf(rows, null), rows, false));

    expect(must(spec.labels).filter(l => l !== '')).toHaveLength(8);
    expect(spec.titles).toHaveLength(169);
  });

  it('adds last week only when asked, laid on the same axis', () => {
    const lastWeek = [
      {...row(1, START - 100 * HOUR, 60), seven_day: win(60, '2026-10-12T06:00:00Z')},
    ];
    const all = [...lastWeek, ...rows];
    const accounts = accountsOf(all, null);

    expect(must(burnDownOf(accounts, all, false)).spec.series.some(s => s.faint)).toBe(false);
    const withHistory = must(must(burnDownOf(accounts, all, true)).spec.series.find(s => s.faint));
    expect(withHistory.values.filter(v => v !== null)).toEqual([60]);
  });

  it('draws no line or forecast for an account whose week resets days later', () => {
    const later = '2026-10-22T06:00:00Z';
    const other = [row(2, NOW - HOUR, 30), row(2, NOW, 31)].map(r => ({
      ...r,
      seven_day: win(r.seven_day.percent_used, later),
    }));
    const all = [...rows, ...other];
    const accounts = accountsOf(all, null);

    expect(accounts.filter(a => a.readable)).toHaveLength(2);
    const {spec} = must(burnDownOf(accounts, all, false));
    expect(spec.series.map(s => s.label)).toEqual(['Slot 1', 'Forecast', 'Even pace']);
    expect(spec.series.some(s => s.label.includes('2'))).toBe(false);
  });

  it('carries no account name in any label', () => {
    const {spec} = must(burnDownOf(accountsOf(rows, null), rows, true));

    expect(JSON.stringify(spec)).not.toMatch(/@|acct|key/i);
  });
});

describe('weekForecast', () => {
  it('is null without a usable feed and the highest account end otherwise', () => {
    expect(weekForecast(null)).toBeNull();
    const payload = (rows: QuotaRow[]): QuotaPayload => ({
      schema: 'fleet-quota.v1',
      status: 'ok',
      now: NOW,
      days: 8,
      history_stale: false,
      rows,
      snapshot: null,
    });
    expect(weekForecast({...payload([]), status: 'stale'})).toBeNull();
    expect(weekForecast(payload([]))).toBeNull();
    // 126 h in, 90% used: runs out before the reset, so the week ends at 100.
    expect(weekForecast(payload([row(1, NOW, 90)]))).toBe(100);
    // 126 h in, 30% used: carried on evenly, the week ends at 40%.
    expect(weekForecast(payload([row(1, NOW, 30)]))).toBeCloseTo(40, 0);
  });
});

describe('unusedAtResetOf', () => {
  const WEEK = 7 * 24 * HOUR;
  const resetIso = (end: number): string => new Date(end * 1000).toISOString();
  const sample = (slot: number | null, ts: number, used: number | null, end: number): QuotaRow => ({
    ts,
    slot,
    five_hour: win(null, null),
    seven_day: used === null ? win(null, null) : win(used, resetIso(end)),
    fable_week: win(null, null),
  });

  it('is what the last sample before each completed reset left of 100, oldest reset first', () => {
    const rows = [
      sample(1, RESET - WEEK - HOUR, 70, RESET - WEEK),
      sample(1, RESET - WEEK - 2 * HOUR, 60, RESET - WEEK),
      sample(1, RESET - HOUR, 92.5, RESET),
      sample(1, RESET + 5 * HOUR, 10, RESET + WEEK),
    ];

    const spec = must(unusedAtResetOf(rows, RESET + 6 * HOUR));

    expect(spec.series).toHaveLength(1);
    expect(spec.series[0]).toMatchObject({
      kind: 'bars',
      label: 'Unused at reset',
      values: [30, 7.5],
    });
    expect(spec.dates).toEqual([resetIso(RESET - WEEK), resetIso(RESET)]);
    expect(spec.band).toBeNull();
  });

  it('leaves out a week still running, one whose history stops short of its reset, and unreadable samples', () => {
    const rows = [
      sample(1, NOW, 40, RESET),
      sample(1, RESET - WEEK - 20 * HOUR, 50, RESET - WEEK),
      sample(1, RESET - HOUR, null, RESET),
      sample(null, RESET - HOUR, 20, RESET),
    ];

    expect(unusedAtResetOf(rows, NOW)).toBeNull();
    expect(unusedAtResetOf([], NOW)).toBeNull();
  });

  it('draws one series per account slot and a gap where a slot has no reading for a reset', () => {
    const rows = [
      sample(1, RESET - WEEK - HOUR, 70, RESET - WEEK),
      sample(1, RESET - HOUR, 100, RESET),
      sample(2, RESET - HOUR, 55, RESET),
    ];

    const spec = must(unusedAtResetOf(rows, RESET + HOUR));

    expect(spec.series.map(s => [s.label, s.values])).toEqual([
      ['Slot 1', [30, 0]],
      ['Slot 2', [null, 45]],
    ]);
  });
});
