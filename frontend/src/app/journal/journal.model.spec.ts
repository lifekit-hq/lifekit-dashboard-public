import {
  dayLabel,
  isJournalPayload,
  type JournalRow,
  journalRowsOf,
  UNAVAILABLE,
} from './journal.model';

const base: JournalRow = {
  date: '2026-11-18',
  merged_prs_by_repo: {},
  decisions_owner: 0,
  decisions_taken_for_owner: {total: 0, by_ruling: {}},
  failed_tasks: 0,
  red_ci_runs: 0,
  stalled_task_hours: 0,
  fleet_weighted_tokens: 0,
  devclaw_sessions: 0,
  openclaw_runs: 0,
  openclaw_errors: 0,
};

describe('journal model', () => {
  it('keeps a real zero as 0 and an unreadable value as unavailable', () => {
    const [view] = journalRowsOf({
      schema: 'fleet-journal.v1',
      status: 'ok',
      days: [{...base, failed_tasks: UNAVAILABLE}],
      retro: null,
    });
    const by = Object.fromEntries(view.cells.map(c => [c.key, c.cell]));
    expect(by['failed']).toMatchObject({text: 'unavailable', unavailable: true});
    expect(by['redci']).toMatchObject({text: '0', unavailable: false});
    expect(by['merged']).toMatchObject({text: '0', unavailable: false});
  });

  it('has no side-hustle column', () => {
    const [view] = journalRowsOf({
      schema: 'fleet-journal.v1',
      status: 'ok',
      days: [base],
      retro: null,
    });
    expect(view.cells.find(c => c.key === 'clip')).toBeUndefined();
  });

  it('returns the newest 14 days newest first', () => {
    const days = Array.from({length: 20}, (_, n) => ({
      ...base,
      date: `2026-10-${String(n + 1).padStart(2, '0')}`,
    }));
    const rows = journalRowsOf({schema: 's', status: 'ok', days, retro: null});
    expect(rows.length).toBe(14);
    expect(rows[0].date).toBe('2026-10-20');
    expect(rows[13].date).toBe('2026-10-07');
  });

  it('words a UTC date and tells a payload from junk', () => {
    expect(dayLabel('2026-11-18')).toBe('Wed 18 Nov');
    expect(dayLabel('nope')).toBe('nope');
    expect(isJournalPayload({status: 'ok', days: []})).toBe(true);
    expect(isJournalPayload({status: 'ok'})).toBe(false);
    expect(isJournalPayload(null)).toBe(false);
  });
});
