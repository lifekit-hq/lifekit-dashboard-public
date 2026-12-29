import {provideZonelessChangeDetection} from '@angular/core';
import {TestBed} from '@angular/core/testing';

import {type DeliveredDecisionView} from './status-page.model';
import {DecisionsDeliveredComponent} from './status-sections.component';

const decision = (id: string): DeliveredDecisionView => ({
  id,
  title: `Decision ${id}`,
  date: '2026-11-01',
  lines: [`shipped ${id}`, `changed ${id}`, `still open ${id}`],
});

async function render(decisions: DeliveredDecisionView[] | null): Promise<HTMLElement> {
  TestBed.configureTestingModule({providers: [provideZonelessChangeDetection()]});
  const fixture = TestBed.createComponent(DecisionsDeliveredComponent);
  fixture.componentRef.setInput('decisions', decisions);
  fixture.componentRef.setInput('unavailable', 'Unavailable: marks unreadable.');
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

describe('DecisionsDeliveredComponent', () => {
  it('shows each decision with its three outcome lines', async () => {
    const root = await render([decision('0016')]);

    const lines = Array.from(root.querySelectorAll('[data-testid="decision-line"]')).map(l =>
      l.textContent?.trim()
    );
    expect(lines).toEqual(['shipped 0016', 'changed 0016', 'still open 0016']);
    expect(root.textContent).toContain('Decision 0016');
  });

  it('folds past three behind a Show all', async () => {
    const root = await render(['a', 'b', 'c', 'd', 'e'].map(decision));

    expect(
      root.querySelectorAll(
        '[data-testid^="decision-"]:not([data-testid="decision-line"]):not([data-testid="decisions-toggle"])'
      ).length
    ).toBe(3);
    expect(root.querySelector('[data-testid="decisions-toggle"]')?.textContent).toContain(
      'Show all 5'
    );
  });

  it('says none yet, or unavailable, in a line', async () => {
    expect((await render([])).querySelector('[data-testid="decisions-empty"]')).not.toBeNull();
    TestBed.resetTestingModule();
    expect(
      (await render(null)).querySelector('[data-testid="unavailable"]')?.textContent
    ).toContain('Unavailable: marks unreadable.');
  });
});
