import {type FleetSummary} from './fleet.model';
import {scheduledOf, scheduledUnavailable} from './scheduled.model';
import fixture from './testing/fleet-summary-scheduled.json';

const NOW = 1_000_060;
const summary = fixture as unknown as FleetSummary;

describe('scheduledOf', () => {
  it('sorts by next run, soonest first, then the rest by name', () => {
    const view = scheduledOf(summary, NOW);

    expect(view?.rows.map(r => r.title)).toEqual([
      'lifekit-fleet-publisher.timer',
      'morning-brief',
      'ledger-sync',
      'lifekit-backup.timer',
      'weekly-digest',
    ]);
  });

  it('words the owner, last result, age and next run', () => {
    const [publisher, brief] = scheduledOf(summary, NOW)?.rows ?? [];

    expect(publisher.meta).toBe('lifekit-fleet-publisher.service · success · ran 1m ago');
    expect(publisher.next).toBe('in 1m');
    expect(publisher.flag).toBeNull();
    expect(publisher.how).toBeNull();
    expect(brief.meta).toContain('Kit · error · ran ');
    expect(brief.next).toBe('in 1h');
  });

  it('flags failed, missing and unread entries with a line saying why', () => {
    const rows = scheduledOf(summary, NOW)?.rows ?? [];
    const by = (title: string) => rows.find(r => r.title === title);

    expect(by('morning-brief')?.flag).toBe('failed');
    expect(by('morning-brief')?.how).toBe('Last run failed: error');
    expect(by('lifekit-backup.timer')?.flag).toBe('missing');
    expect(by('lifekit-backup.timer')?.how).toContain('not installed');
    expect(by('lifekit-backup.timer')?.meta).toContain('no owner · no result · never ran');
    expect(by('ledger-sync')?.flag).toBe('unknown');
    expect(by('ledger-sync')?.how).toBe('Not read for 2h');
    expect(by('ledger-sync')?.meta).toContain('Ledger');
    expect(by('weekly-digest')?.flag).toBeNull();
    expect(by('weekly-digest')?.next).toBe('disabled');
    expect(scheduledOf(summary, NOW)?.flagged).toBe(3);
  });

  it('is null, with its reason, when the list is absent or empty', () => {
    const absent = {...summary, scheduled: undefined};
    const empty = {...summary, scheduled: []};

    expect(scheduledOf(absent, NOW)).toBeNull();
    expect(scheduledOf(empty, NOW)).toBeNull();
    expect(scheduledUnavailable(absent)).toContain('has not published');
    expect(scheduledUnavailable(empty)).toContain('could not build');
  });
});
