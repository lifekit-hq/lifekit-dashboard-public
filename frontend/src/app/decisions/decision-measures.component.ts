import {ChangeDetectionStrategy, Component, input} from '@angular/core';
import {CardComponent} from '@lifekit-hq/ui';

import {type DecisionMeasuresView, type MeasureWeekView} from './decision-measures.model';

// The Calls page's measures strip (decision-measures.model.ts): "Reached you this week N / 10 ·
// took the recommendation X of Y · reversed R", then one cell per origin of those calls, then last
// week and the target. It reads the fleet summary, so it refreshes with the rest of the page. A
// value the publisher could not read says "unknown" and why, never 0.
@Component({
  selector: 'lkd-decision-measures',
  imports: [CardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = measures();
    @let w = v.thisWeek;
    <section id="calls-measures" aria-label="Calls this week" class="flex flex-col gap-cmn-3">
      <cmn-card>
        <p class="text-cmn-sm text-text-primary" data-testid="measures-headline">
          Reached you this week
          <span [class]="reachedTone(w)" class="font-headline font-semibold">{{ w.reached }}</span>
          <span class="text-text-secondary"> · </span>took the recommendation
          <span class="font-headline font-semibold">{{ w.picked }}</span>
          <span class="text-text-secondary"> · </span>reversed
          <span class="font-headline font-semibold">{{ w.reversed }}</span>
        </p>
        @if (w.period) {
          <p class="text-cmn-xs text-text-secondary" data-testid="measures-period">
            {{ w.period }}
          </p>
        }
        @if (w.origins.length) {
          <ul
            class="m-0 mt-cmn-3 grid list-none grid-cols-2 gap-cmn-2 p-0 sm:grid-cols-4"
            aria-label="Calls this week by origin"
          >
            @for (cell of w.origins; track cell.group + cell.label) {
              <li class="flex flex-col" data-testid="measures-origin">
                <span class="text-cmn-xs text-text-secondary"
                  >{{ cell.group }} {{ cell.label }}</span
                >&ngsp;
                <span class="font-headline text-cmn-lg font-semibold">{{ cell.count }}</span>
              </li>
            }
          </ul>
        }
        <div
          class="mt-cmn-3 flex flex-col gap-cmn-1 border-t border-border-default pt-cmn-3 text-cmn-xs text-text-secondary"
          role="status"
        >
          <p data-testid="measures-last-week">Last week: {{ lastWeek(v.lastWeek) }}</p>
          @if (v.target) {
            <p data-testid="measures-target">{{ v.target }}</p>
          }
          @for (gap of gaps(v); track gap) {
            <p data-testid="measures-gap">{{ gap }}</p>
          }
        </div>
      </cmn-card>
    </section>
  `,
})
export class DecisionMeasuresComponent {
  public readonly measures = input.required<DecisionMeasuresView>();

  protected reachedTone(week: MeasureWeekView): string {
    if (week.underTarget === null) {
      return 'text-text-secondary';
    }
    return week.underTarget ? 'text-status-success' : 'text-status-warning';
  }

  protected lastWeek(week: MeasureWeekView): string {
    return `reached you ${week.reached} · took the recommendation ${week.picked} · reversed ${week.reversed}`;
  }

  /** Every line saying why a figure is missing, each once. */
  protected gaps(view: DecisionMeasuresView): string[] {
    const lines = [view.thisWeek.gap, view.lastWeek.gap, ...view.reasons].filter(
      (line): line is string => line !== null
    );
    return [...new Set(lines)];
  }
}
