import {provideZonelessChangeDetection} from '@angular/core';
import {TestBed} from '@angular/core/testing';

import {type FleetSummary} from '../fleet/fleet.model';
import statusPage from '../fleet/testing/fleet-summary-status-page.json';
import {DecisionMeasuresComponent} from './decision-measures.component';
import {decisionMeasuresOf} from './decision-measures.model';

async function render(summary: unknown): Promise<HTMLElement> {
  TestBed.configureTestingModule({providers: [provideZonelessChangeDetection()]});
  const fixture = TestBed.createComponent(DecisionMeasuresComponent);
  fixture.componentRef.setInput('measures', decisionMeasuresOf(summary as FleetSummary));
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

const text = (root: HTMLElement, id: string): string =>
  root.querySelector(`[data-testid="${id}"]`)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('DecisionMeasuresComponent', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('reads "Reached you this week N / 10 · took the recommendation X of Y · reversed R"', async () => {
    const root = await render(statusPage);

    expect(text(root, 'measures-headline')).toBe(
      'Reached you this week 7 / 10 · took the recommendation 3 of 4 · reversed 1'
    );
    expect(text(root, 'measures-period')).toBe('2026-W50, 7 Dec to 13 Dec, so far');
    expect(root.querySelector('[data-testid="measures-headline"] span')?.className).toContain(
      'text-status-success'
    );
  });

  it('draws one cell per origin', async () => {
    const root = await render(statusPage);
    const cells = Array.from(root.querySelectorAll('[data-testid="measures-origin"]')).map(c =>
      c.textContent?.replace(/\s+/g, ' ').trim()
    );

    expect(cells).toEqual(['Filed by agent 1', 'Filed by lifekit-vps 6', 'From vps 7']);
  });

  it('shows last week and the target', async () => {
    const root = await render(statusPage);

    expect(text(root, 'measures-last-week')).toBe(
      'Last week: reached you 12 / 10 · took the recommendation 6 of 9 · reversed 2'
    );
    expect(text(root, 'measures-target')).toBe(
      'Target: under 10 calls a week by 21 Dec 2026 (decision 0017)'
    );
    expect(root.querySelector('[data-testid="measures-gap"]')).toBeNull();
  });

  it('warns when this week is at or over the target', async () => {
    const root = await render({
      status_page: {
        decision_measures: {
          read: true,
          target: {under_per_week: 10},
          this_week: {
            read: true,
            recorded: true,
            reached_him: 11,
            answered: 1,
            picked_recommendation: 1,
            reversals: 0,
          },
        },
      },
    });

    expect(root.querySelector('[data-testid="measures-headline"] span')?.className).toContain(
      'text-status-warning'
    );
  });

  it('says unknown and why, never 0, when the key is missing', async () => {
    const root = await render({status_page: {}});

    expect(text(root, 'measures-headline')).toBe(
      'Reached you this week unknown · took the recommendation unknown · reversed unknown'
    );
    expect(root.querySelector('[data-testid="measures-origin"]')).toBeNull();
    const gaps = Array.from(root.querySelectorAll('[data-testid="measures-gap"]')).map(g =>
      g.textContent?.trim()
    );
    expect(gaps).toEqual([
      'This week is unknown: the fleet publisher has not published the decision measures',
      'Last week is unknown: the fleet publisher has not published the decision measures',
    ]);
  });
});
