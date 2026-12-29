import {provideZonelessChangeDetection} from '@angular/core';
import {TestBed} from '@angular/core/testing';

import {type FleetSummary} from './fleet.model';
import fixture from './testing/fleet-summary-status-page.json';
import {ThisWeekComponent} from './this-week.component';
import {thisWeekOf, type WeekView} from './this-week.model';

async function render(week: WeekView | null): Promise<HTMLElement> {
  TestBed.configureTestingModule({providers: [provideZonelessChangeDetection()]});
  const view = TestBed.createComponent(ThisWeekComponent);
  view.componentRef.setInput('week', week);
  await view.whenStable();
  return view.nativeElement as HTMLElement;
}

describe('ThisWeekComponent', () => {
  it('renders one block per goal in rank order with its count and linked outcome lines', async () => {
    const root = await render(thisWeekOf(fixture as unknown as FleetSummary));

    const goals = Array.from(root.querySelectorAll('[data-testid="week-goal"]'));
    expect(
      goals.map(g => g.querySelector('[data-testid="week-goal-name"]')?.textContent?.trim())
    ).toEqual(['Focus area', 'Finance', 'Basket']);
    expect(
      goals.map(g => g.querySelector('[data-testid="week-goal-count"]')?.textContent?.trim())
    ).toEqual(['2', '1', '0']);
    expect(root.querySelector('[data-testid="week-since"]')?.textContent).toContain('Sat 10 Oct');

    const link = goals[0].querySelector('a') as HTMLAnchorElement;
    expect(link.textContent?.trim()).toBe('Two review sessions done, with written feedback');
    expect(link.getAttribute('href')).toBe('https://github.com/example-owner/focus-area/issues/41');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    // A ref that is not an address stays plain text.
    expect(goals[1].querySelector('a')).toBeNull();
    expect(goals[1].textContent).toContain('October rent and utilities categorised');
  });

  it('shows a silent goal as 0 in the same place, with a line saying nothing landed', async () => {
    const root = await render(thisWeekOf(fixture as unknown as FleetSummary));

    const basket = root.querySelectorAll('[data-testid="week-goal"]')[2];
    expect(basket.querySelector('[data-testid="week-goal-count"]')?.textContent?.trim()).toBe('0');
    expect(basket.querySelector('[data-testid="week-goal-empty"]')?.textContent).toContain(
      'Nothing landed in the last 7 days.'
    );
    expect(basket.querySelectorAll('[data-testid="week-outcome"]').length).toBe(0);
  });

  it('says the publisher has not published goal outcomes when the key is missing', async () => {
    const root = await render(null);

    expect(root.querySelector('[data-testid="week-missing"]')?.textContent?.trim()).toBe(
      'The publisher has not published goal outcomes yet.'
    );
    expect(root.querySelector('[data-testid="week-goal"]')).toBeNull();
    expect(root.querySelector('h2')?.textContent).toContain('This week');
  });
});
