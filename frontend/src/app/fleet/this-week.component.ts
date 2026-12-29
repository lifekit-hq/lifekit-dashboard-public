import {ChangeDetectionStrategy, Component, input} from '@angular/core';
import {CardComponent} from '@lifekit-hq/ui';

import {WEEK_MISSING_TEXT, type WeekView} from './this-week.model';

// This week: what landed for each ranked goal in the last 7 days, in the goals' rank order, the
// first block on the home (phone width first). Each goal shows its name and landed count in the
// same place, a silent week as 0, then its outcome lines with their links. No fleet internals: the
// publisher already left the machine's own work out. Without a published list, one line says so.
@Component({
  selector: 'lkd-this-week',
  imports: [CardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section id="this-week" aria-label="This week" class="flex flex-col gap-cmn-3">
      <h2 class="flex items-baseline gap-cmn-2 font-headline text-cmn-lg font-semibold">
        <span class="text-text-primary">This week</span>
        @if (week()?.since; as since) {
          <span class="text-cmn-xs font-normal text-text-secondary" data-testid="week-since">{{
            since
          }}</span>
        }
      </h2>
      @if (week(); as w) {
        @if (w.goals.length) {
          <cmn-card padding="none">
            <ol class="m-0 flex list-none flex-col p-0">
              @for (goal of w.goals; track goal.key) {
                <li
                  class="flex min-w-0 flex-col gap-cmn-2 border-b border-border-default px-cmn-4 py-cmn-3 last:border-b-0"
                  data-testid="week-goal"
                >
                  <p class="flex min-w-0 items-baseline gap-cmn-3">
                    <span
                      class="min-w-0 flex-1 break-words text-cmn-md font-semibold text-text-primary"
                      data-testid="week-goal-name"
                      >{{ goal.name }}</span
                    >
                    <span class="shrink-0 text-cmn-sm text-text-secondary">
                      <span
                        [class.text-text-primary]="goal.count !== '0'"
                        class="text-cmn-lg font-semibold tabular-nums"
                        data-testid="week-goal-count"
                        >{{ goal.count }}</span
                      >
                      landed
                    </span>
                  </p>
                  @if (goal.outcomes.length) {
                    <ul class="m-0 flex list-none flex-col gap-cmn-1 p-0">
                      @for (o of goal.outcomes; track o.key) {
                        <li
                          class="flex min-w-0 items-baseline gap-cmn-3 text-cmn-sm text-text-primary"
                          data-testid="week-outcome"
                        >
                          <span class="min-w-0 flex-1 break-words">
                            @if (o.url) {
                              <a
                                [href]="o.url"
                                class="underline underline-offset-2"
                                rel="noopener noreferrer"
                                target="_blank"
                                >{{ o.text }}</a
                              >
                            } @else {
                              {{ o.text }}
                            }
                          </span>
                          @if (o.date) {
                            <span class="shrink-0 text-cmn-xs text-text-secondary">{{
                              o.date
                            }}</span>
                          }
                        </li>
                      }
                    </ul>
                  } @else {
                    <p class="text-cmn-sm text-text-secondary" data-testid="week-goal-empty">
                      Nothing landed in the last 7 days.
                    </p>
                  }
                </li>
              }
            </ol>
          </cmn-card>
        } @else {
          <p class="text-cmn-sm text-text-secondary" data-testid="week-no-goals">
            The publisher listed no ranked goals.
          </p>
        }
      } @else {
        <p class="text-cmn-sm text-text-secondary" data-testid="week-missing">
          {{ missing }}
        </p>
      }
    </section>
  `,
})
export class ThisWeekComponent {
  public readonly week = input.required<WeekView | null>();

  protected readonly missing = WEEK_MISSING_TEXT;
}
