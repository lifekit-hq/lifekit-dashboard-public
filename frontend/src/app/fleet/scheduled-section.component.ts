import {ChangeDetectionStrategy, Component, input} from '@angular/core';
import {DisclosureRowComponent} from '@lifekit-hq/ui';

import {type ScheduledView} from './scheduled.model';

// The Scheduled group: what the fleet runs on a schedule, soonest next run first, each row with its
// owner, last result and how long ago it ran. A failed, missing or unread entry carries a line
// saying why, as the Stalled group's items do, and the group opens when one does. Read only: there
// are no pause or run-now controls, those stay in OpenClaw's own UI.
@Component({
  selector: 'lkd-scheduled',
  imports: [DisclosureRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section id="fleet-scheduled" aria-label="Scheduled" class="flex flex-col gap-cmn-3">
      @if (scheduled(); as s) {
        <cmn-disclosure-row
          [open]="s.flagged > 0"
          [sublabel]="s.rows.length + (s.flagged ? ' · ' + s.flagged + ' to look at' : '')"
          label="Scheduled"
        >
          <ul class="flex flex-col gap-cmn-1 pb-cmn-2">
            @for (row of s.rows; track row.key) {
              <li
                [attr.data-flag]="row.flag"
                class="flex min-w-0 items-start gap-cmn-3 text-cmn-sm text-text-primary"
                data-testid="scheduled-row"
              >
                <span class="min-w-0 flex-1">
                  <span class="break-words">{{ row.title }}</span>
                  <span class="block text-cmn-xs text-text-secondary">{{ row.meta }}</span>
                  @if (row.how) {
                    <span class="block text-cmn-xs text-text-secondary" data-testid="scheduled-how">
                      {{ row.how }}
                    </span>
                  }
                </span>
                <span class="shrink-0 text-right text-cmn-xs text-text-secondary">
                  {{ row.next }}
                </span>
              </li>
            }
          </ul>
        </cmn-disclosure-row>
      } @else {
        <cmn-disclosure-row [open]="false" label="Scheduled" sublabel="-">
          <p class="pb-cmn-2 text-cmn-xs text-text-secondary" data-testid="unavailable">
            {{ unavailable() }}
          </p>
        </cmn-disclosure-row>
      }
    </section>
  `,
})
export class ScheduledSectionComponent {
  public readonly scheduled = input.required<ScheduledView | null>();
  public readonly unavailable = input('');
}
