import {provideZonelessChangeDetection} from '@angular/core';
import {TestBed} from '@angular/core/testing';

import {type FleetSummary} from './fleet.model';
import {scheduledOf, type ScheduledView} from './scheduled.model';
import {ScheduledSectionComponent} from './scheduled-section.component';
import fixture from './testing/fleet-summary-scheduled.json';

const NOW = 1_000_060;

async function render(scheduled: ScheduledView | null): Promise<HTMLElement> {
  TestBed.configureTestingModule({providers: [provideZonelessChangeDetection()]});
  const view = TestBed.createComponent(ScheduledSectionComponent);
  view.componentRef.setInput('scheduled', scheduled);
  view.componentRef.setInput('unavailable', 'Unavailable: not published.');
  await view.whenStable();
  return view.nativeElement as HTMLElement;
}

describe('ScheduledSectionComponent', () => {
  it('lists the fixture by next run with owner, last result and age', async () => {
    const root = await render(scheduledOf(fixture as unknown as FleetSummary, NOW));

    const rows = Array.from(root.querySelectorAll('[data-testid="scheduled-row"]'));
    expect(rows.length).toBe(5);
    expect(rows[0].textContent).toContain('lifekit-fleet-publisher.timer');
    expect(rows[0].textContent).toContain('success · ran 1m ago');
    expect(rows[0].textContent).toContain('in 1m');
    expect(rows[1].textContent).toContain('morning-brief');
  });

  it('flags failed and missing entries with their line, and opens the group', async () => {
    const root = await render(scheduledOf(fixture as unknown as FleetSummary, NOW));

    const flagged = Array.from(root.querySelectorAll('[data-testid="scheduled-row"][data-flag]'));
    expect(flagged.map(r => r.getAttribute('data-flag'))).toEqual(['failed', 'unknown', 'missing']);
    expect(flagged[0].querySelector('[data-testid="scheduled-how"]')?.textContent).toContain(
      'Last run failed: error'
    );
    expect(root.textContent).toContain('5 · 3 to look at');
  });

  it('has no write controls', async () => {
    const root = await render(scheduledOf(fixture as unknown as FleetSummary, NOW));

    const section = root.querySelector('section[aria-label="Scheduled"]') as HTMLElement;
    expect(section.querySelectorAll('cmn-button, a, input, form').length).toBe(0);
    expect(section.textContent).not.toMatch(/\b(pause|run now)\b/i);
  });

  it('says unavailable when there is no list', async () => {
    const root = await render(null);

    expect(root.querySelector('[data-testid="unavailable"]')?.textContent).toContain(
      'Unavailable: not published.'
    );
    expect(root.querySelector('[data-testid="scheduled-row"]')).toBeNull();
  });
});
