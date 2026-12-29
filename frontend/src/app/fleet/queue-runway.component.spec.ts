import {provideZonelessChangeDetection} from '@angular/core';
import {TestBed} from '@angular/core/testing';

import {type FleetSummary} from './fleet.model';
import {QueueRunwayComponent} from './queue-runway.component';
import {type QueueRunway, queueRunwayOf} from './queue-runway.model';

const NOW = Date.parse('2026-12-08T12:00:00Z') / 1000;

async function render(block: QueueRunway | null, now = NOW): Promise<HTMLElement> {
  TestBed.configureTestingModule({providers: [provideZonelessChangeDetection()]});
  const fixture = TestBed.createComponent(QueueRunwayComponent);
  const summary: FleetSummary = {generated_epoch: NOW, queue_runway: block};
  fixture.componentRef.setInput('runway', queueRunwayOf(summary, now));
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

const text = (root: HTMLElement, id: string): string =>
  root.querySelector(`[data-testid="${id}"]`)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('QueueRunwayComponent', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shows the balance, the clear-by day, W against C and, apart, the host steps', async () => {
    const root = await render({
      computed_epoch: NOW - 60,
      workable_queue: 40,
      yield_per_percent: 1.5,
      capacity: 52.4,
      balance: 12.4,
      clear_by_state: 'clear',
      host_steps_waiting: 3,
      inputs: {weekly_percent_left: 35},
      unknown: {},
    });

    expect(root.querySelector('h2')?.textContent).toBe('Queue runway');
    expect(text(root, 'runway-balance')).toBe('Balance +12 merges of quota to spare this week');
    expect(root.querySelector('[data-testid="runway-balance"] dd')?.className).toContain(
      'text-status-success'
    );
    expect(text(root, 'runway-clear-by')).toBe('Clear by Now the queue is empty');
    expect(text(root, 'runway-w')).toBe('W 40');
    expect(text(root, 'runway-c')).toBe('C 52');
    expect(text(root, 'runway-basis')).toBe('35% of the weekly quota left × 1.5 merges per 1%');
    expect(text(root, 'runway-host-steps')).toBe(
      '3 host steps waiting for hands, not counted in the runway'
    );
    expect(text(root, 'runway-computed')).toBe('Computed 1m ago');
    expect(root.querySelector('[data-testid="runway-reason"]')).toBeNull();
  });

  it('shows unknown values as "unknown" with the reason, and a stale block in warning', async () => {
    const reason = "a home's backlog is unreadable";
    const root = await render({
      computed_epoch: NOW - 3600,
      workable_queue: null,
      yield_per_percent: 1.2,
      capacity: 79.4,
      balance: null,
      clear_by_epoch: null,
      clear_by_state: 'unknown',
      host_steps_waiting: null,
      unknown: {workable_queue: reason, host_steps_waiting: reason, balance: reason},
    });

    expect(text(root, 'runway-balance')).toBe('Balance unknown');
    expect(text(root, 'runway-clear-by')).toBe('Clear by unknown');
    expect(text(root, 'runway-w')).toBe('W unknown');
    expect(text(root, 'runway-c')).toBe('C 79');
    expect(text(root, 'runway-host-steps')).toContain('unknown host steps waiting');
    expect(
      Array.from(root.querySelectorAll('[data-testid="runway-reason"]')).map(r => r.textContent)
    ).toEqual([`Unknown: ${reason}`]);
    const computed = root.querySelector('[data-testid="runway-computed"]');
    expect(computed?.textContent?.trim()).toBe(
      'Stale: computed 1h ago, older than the 15-minute refresh window'
    );
    expect(computed?.className).toContain('text-status-warning');
  });

  it('has no computed line when nothing was published, only the reason', async () => {
    const root = await render(null);

    expect(root.querySelector('[data-testid="runway-computed"]')).toBeNull();
    expect(text(root, 'runway-reason')).toBe(
      'Unknown: the fleet publisher has not published the queue runway'
    );
  });
});
