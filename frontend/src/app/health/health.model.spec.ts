import {
  axisOf,
  daysOf,
  type MetricsRow,
  oldestCallReadout,
  otherPanels,
  pressureLine,
  type Reading,
  readingOf,
  shiftDate,
  targetPanels,
  tilesOf,
} from './health.model';

function row(date: string, over: Partial<MetricsRow> = {}): MetricsRow {
  return {
    date,
    home: 'fm-vps',
    partial: false,
    runs: 10,
    first_pass_runs: 5,
    fix_rounds: 5,
    merged_prs: 2,
    weighted_tokens: 4_000_000,
    stall_task_hours: 1,
    asks_new: {t0: 0, t1: 0, t2: 4, untiered: 0},
    ask_answer_hours_median: null,
    allowance_week_pct: null,
    five_hour_peak_pct: null,
    peak_workers: 3,
    mem_available_min: null,
    swap_used_max: null,
    psi_some_max: null,
    ...over,
  };
}

/** `count` consecutive complete days ending on `end`, all built from the same row. */
function span(end: string, count: number, over: Partial<MetricsRow> = {}): MetricsRow[] {
  return Array.from({length: count}, (_, i) => row(shiftDate(end, i - count + 1), over));
}

const tile = (rows: MetricsRow[], id: string) => {
  const found = tilesOf(daysOf(rows)).find(t => t.id === id);
  if (!found) {
    throw new Error(`no tile ${id}`);
  }
  return found;
};

describe('fleet health model', () => {
  it('computes a 7-day value as sum of numerators over sum of denominators, not a mean of daily ratios', () => {
    // Daily ratios 100%, 33%, 60% would average 64.4% (met); the pooled week is 50.0% (not met).
    const rows = [
      row('2026-10-10', {runs: 1, first_pass_runs: 1}),
      row('2026-10-11', {runs: 9, first_pass_runs: 3}),
      row('2026-10-12', {runs: 10, first_pass_runs: 6}),
    ];

    expect(tile(rows, 'first-try').current).toBe('50.0%');
  });

  it('sums the homes of a day before taking ratios', () => {
    const rows = [
      ...span('2026-10-12', 3, {runs: 4, first_pass_runs: 4, fix_rounds: 0}),
      ...span('2026-10-12', 3, {home: 'firstmate', runs: 6, first_pass_runs: 0, fix_rounds: 6}),
    ];

    expect(tile(rows, 'first-try').current).toBe('40.0%');
    expect(tile(rows, 'fix-rounds').current).toBe('0.60');
  });

  it('leaves an in-progress day out of every 7-day value', () => {
    const rows = [
      ...span('2026-10-12', 3, {runs: 10, first_pass_runs: 5}),
      row('2026-10-13', {partial: true, runs: 100, first_pass_runs: 100}),
    ];

    expect(tile(rows, 'first-try').current).toBe('50.0%');
  });

  it('treats a missing reading as missing, never as zero', () => {
    const rows = span('2026-10-12', 8);

    expect(tile(rows, 'allowance').current).toBe('-');
    expect(tile(rows, 'allowance').reading).toBeNull();

    const panel = targetPanels(daysOf(rows), axisOf(daysOf(rows))).find(p => p.id === 'allowance');
    const week = panel?.series.find(s => s.label === 'Week used');
    expect(week?.values.every(v => v === null)).toBe(true);
  });

  it('does not call a window with fewer than three finished days a reading', () => {
    const rows = span('2026-10-12', 2);

    expect(tile(rows, 'first-try').current).toBe('-');
    expect(tile(rows, 'first-try').reading).toBe('fix measurement');
  });

  it('suggests tighten? when the target is met two weeks running', () => {
    const rows = span('2026-10-12', 14, {runs: 10, first_pass_runs: 8, fix_rounds: 2});

    expect(tile(rows, 'first-try').reading).toBe('tighten?');
    expect(tile(rows, 'fix-rounds').reading).toBe('tighten?');
  });

  it('has no asks tile and draws asks per day as a plain count, with no weekday target', () => {
    const rows = span('2026-10-12', 7, {asks_new: {t0: 0, t1: 0, t2: 3, untiered: 0}});
    const days = daysOf(rows);

    expect(tilesOf(days).map(t => t.id)).toEqual(['first-try', 'fix-rounds', 'allowance']);
    expect(targetPanels(days, axisOf(days)).some(p => p.id === 'asks')).toBe(false);
    const panel = otherPanels(days, axisOf(days)).find(p => p.id === 'asks');
    expect(panel?.lines).toEqual([]);
    expect(panel?.subtitle).not.toMatch(/monday/i);
  });

  it('reads the allowance as the latest reading, with no band and no verdict', () => {
    const rows = [...span('2026-10-11', 3), row('2026-10-12', {allowance_week_pct: 55})];
    const allowance = tile(rows, 'allowance');

    expect(allowance.current).toBe('55%');
    expect(allowance.target).toBeNull();
    expect(allowance.reading).toBeNull();
    expect(JSON.stringify(allowance)).not.toMatch(/adjust or act|tighten|40-70/);
    const panel = targetPanels(daysOf(rows), axisOf(daysOf(rows))).find(p => p.id === 'allowance');
    expect(panel?.band).toBeNull();
  });

  it('shows where the allowance week is heading and what is left unused at the reset', () => {
    const rows = [...span('2026-10-11', 3), row('2026-10-12', {allowance_week_pct: 55})];

    expect(tilesOf(daysOf(rows), 62.4).find(t => t.id === 'allowance')).toMatchObject({
      forecast: '62%',
      unused: '38%',
    });
    // A forecast run-out leaves nothing unused; no forecast leaves both unknown, never 100% or 0%.
    expect(tilesOf(daysOf(rows), 100).find(t => t.id === 'allowance')?.unused).toBe('0%');
    expect(tile(rows, 'allowance')).toMatchObject({forecast: '-', unused: '-'});
  });

  it('keeps the 60% and 0.8 targets and gives each a trend of its rolling week', () => {
    const rows = span('2026-10-12', 14, {runs: 10, first_pass_runs: 8, fix_rounds: 2});

    for (const [id, target] of [
      ['first-try', '> 60%'],
      ['fix-rounds', '< 0.8'],
    ] as const) {
      const t = tile(rows, id);
      expect(t.target).toBe(target);
      expect(t.trend).toHaveLength(14);
      // The first days have no full window yet; the later ones are measured.
      expect(t.trend[0]).toBeNull();
      expect(t.trend.at(-1)).not.toBeNull();
    }
    expect(tile(rows, 'first-try').trend.at(-1)).toBe(80);
    expect(tile(rows, 'allowance').trend).toEqual([]);
  });

  it('draws asks as one plain count and no longer carries the avoidable series or the tier chart', () => {
    const rows = span('2026-10-12', 7, {asks_new: {t0: 1, t1: 1, t2: 3, untiered: 2}});
    const days = daysOf(rows);
    const panels = otherPanels(days, axisOf(days));

    expect(panels.map(p => p.id)).toEqual(['asks', 'answer-time', 'tokens', 'stall']);
    const asks = panels[0];
    expect(asks.series.map(s => s.label)).toEqual(['Day', '7 days']);
    expect(asks.series[0].values.at(-1)).toBe(7);
  });

  it('charts the median answer time beside the oldest open call, the slowest home winning a day', () => {
    const rows = [
      ...span('2026-10-12', 7, {ask_answer_hours_median: 2}),
      row('2026-10-12', {home: 'firstmate', ask_answer_hours_median: 6.04}),
    ];
    const days = daysOf(rows);
    const panel = otherPanels(days, axisOf(days), {
      openCalls: {open: 2, oldestDays: 3.4},
      unusedAtReset: null,
    }).find(p => p.id === 'answer-time');

    expect(panel?.title).toBe('Median answer time');
    expect(panel?.format).toBe('hours');
    expect(panel?.series[0].values.at(-1)).toBe(6);
    expect(panel?.series[0].values.at(-2)).toBe(2);
    expect(panel?.readout).toBe('Oldest open call: 3 days.');
  });

  it.each<[string, Parameters<typeof oldestCallReadout>[0], string | null]>([
    ['no summary read yet', null, null],
    ['no open call', {open: 0, oldestDays: null}, 'No call is open.'],
    [
      'an age the feed does not give',
      {open: 2, oldestDays: null},
      '2 open, how long the oldest has waited is not published.',
    ],
    ['a call from today', {open: 1, oldestDays: 0.2}, 'Oldest open call: Today.'],
  ])('reads the oldest open call for %s', (_name, calls, expected) => {
    expect(oldestCallReadout(calls)).toBe(expected);
  });

  it('puts the unused-allowance panel after answer time and before the other counts', () => {
    const days = daysOf(span('2026-10-12', 7));
    const unused: ReturnType<typeof otherPanels>[number] = {
      ...otherPanels(days, axisOf(days))[0],
      id: 'unused-at-reset',
    };

    expect(
      otherPanels(days, axisOf(days), {openCalls: null, unusedAtReset: unused}).map(p => p.id)
    ).toEqual(['asks', 'answer-time', 'unused-at-reset', 'tokens', 'stall']);
  });

  it('folds workers and memory pressure into one line of the newest day that has a reading', () => {
    const days = daysOf([
      row('2026-10-11', {peak_workers: 9}),
      row('2026-10-12', {
        peak_workers: 4,
        swap_used_max: 524_288,
        mem_available_min: 3_145_728,
        psi_some_max: 2,
      }),
    ]);

    expect(pressureLine(days)).toBe(
      'Load on Oct 12: most workers at once 4, swap in use 0.5 GiB, lowest free memory 3.0 GiB, memory stall peak 2%.'
    );
    expect(pressureLine([])).toBeNull();
    expect(pressureLine(daysOf([row('2026-10-12', {peak_workers: null})]))).toBeNull();
  });

  it.each<[string, boolean, boolean | null, Reading]>([
    ['met now and last week', true, true, 'tighten?'],
    ['met now only', true, false, 'keep'],
    ['met now with no last week', true, null, 'keep'],
    ['missed but closing in', false, false, 'adjust or act'],
    ['missed with too little history', false, null, 'adjust or act'],
  ])('reads %s', (_name, curMet, prevMet, expected) => {
    const m = (met: boolean) => ({value: 0, met, text: ''});

    expect(readingOf(m(curMet), prevMet === null ? null : m(prevMet))).toBe(expected);
  });

  it('reads "fix measurement" for a window that cannot be measured', () => {
    expect(readingOf(null, null)).toBe('fix measurement');
  });

  it('starts the charts at the first day with data, never under a week or over thirty days', () => {
    expect(axisOf(daysOf([row('2026-10-12')]))).toHaveLength(7);
    expect(axisOf(daysOf(span('2026-10-12', 3)))[0]).toBe('2026-10-06');
    expect(axisOf(daysOf(span('2026-10-12', 12)))).toHaveLength(12);
    expect(axisOf(daysOf(span('2026-10-12', 40)))).toHaveLength(30);
    expect(axisOf([])).toEqual([]);
  });

  it('leaves the days without data empty on the axis, ending on the newest day', () => {
    const days = daysOf([row('2026-10-01'), row('2026-10-13')]);
    const dates = axisOf(days);

    expect(dates).toHaveLength(13);
    expect(dates.at(-1)).toBe('2026-10-13');
    const panel = otherPanels(days, dates).find(p => p.id === 'stall');
    const bars = panel?.series.find(s => s.kind === 'bars');
    expect(bars?.values.at(-1)).toBe(1);
    expect(bars?.values.at(-2)).toBeNull();
  });

  it('marks an in-progress day on the panel series', () => {
    const days = daysOf([...span('2026-10-12', 4), row('2026-10-13', {partial: true})]);
    const panel = targetPanels(days, axisOf(days)).find(p => p.id === 'first-try');

    expect(panel?.series[0]?.partial?.at(-1)).toBe(true);
    expect(panel?.series[0]?.partial?.at(-2)).toBe(false);
  });
});
