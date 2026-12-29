import {ChangeDetectionStrategy, Component, input} from '@angular/core';
import {CardComponent} from '@lifekit-hq/ui';

import {type BalanceTone, type QueueRunwayView} from './queue-runway.model';

const BALANCE_TONE: Record<BalanceTone, string> = {
  spare: 'text-status-success',
  short: 'text-status-warning',
  even: 'text-text-primary',
  unknown: 'text-text-secondary',
};

// The Queue runway card (queue-runway.model.ts): the balance, the clear-by date and the workable
// queue W against the capacity C, then, apart from them, the host steps waiting for hands, which
// do not clear with quota. It reads the fleet summary, so it refreshes with the rest of the page.
// Unknown values read "unknown" with the publisher's reason below; an old block says it is stale.
@Component({
  selector: 'lkd-queue-runway',
  imports: [CardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = runway();
    <section id="fleet-runway" aria-label="Queue runway" class="flex flex-col gap-cmn-3">
      <h2 class="font-headline text-cmn-sm font-semibold text-text-secondary">Queue runway</h2>
      <cmn-card>
        <dl class="grid grid-cols-1 gap-cmn-4 sm:grid-cols-3">
          <div class="flex flex-col gap-cmn-1" data-testid="runway-balance">
            <dt class="text-cmn-xs text-text-secondary">Balance</dt>
            <dd [class]="tone[v.balance.tone]" class="font-headline text-cmn-lg font-semibold">
              {{ v.balance.value }}
            </dd>
            @if (v.balance.note) {
              <dd class="text-cmn-xs text-text-secondary">{{ v.balance.note }}</dd>
            }
          </div>
          <div class="flex flex-col gap-cmn-1" data-testid="runway-clear-by">
            <dt class="text-cmn-xs text-text-secondary">Clear by</dt>
            <dd
              [class]="v.clearBy.unknown ? 'text-text-secondary' : 'text-text-primary'"
              class="font-headline text-cmn-lg font-semibold"
            >
              {{ v.clearBy.value }}
            </dd>
            @if (v.clearBy.note) {
              <dd class="text-cmn-xs text-text-secondary">{{ v.clearBy.note }}</dd>
            }
          </div>
          <div class="flex flex-col gap-cmn-1" data-testid="runway-queue">
            <dt class="text-cmn-xs text-text-secondary">Queue against capacity</dt>
            <dd class="font-headline text-cmn-lg font-semibold">
              <span [class]="muted(v.workable.unknown)" data-testid="runway-w"
                >W {{ v.workable.value }}</span
              >
              <span class="text-text-secondary"> / </span>
              <span [class]="muted(v.capacity.unknown)" data-testid="runway-c"
                >C {{ v.capacity.value }}</span
              >
            </dd>
            <dd class="text-cmn-xs text-text-secondary">
              workable items against the merges the quota still buys
            </dd>
            @if (v.basis) {
              <dd class="text-cmn-xs text-text-secondary" data-testid="runway-basis">
                {{ v.basis }}
              </dd>
            }
          </div>
        </dl>
        <p
          class="mt-cmn-4 border-t border-border-default pt-cmn-3 text-cmn-sm text-text-primary"
          data-testid="runway-host-steps"
        >
          <span [class]="muted(v.hostSteps.unknown)" class="font-headline font-semibold">{{
            v.hostSteps.value
          }}</span>
          <span class="text-text-secondary">
            host steps waiting for hands, not counted in the runway</span
          >
        </p>
        <div class="mt-cmn-2 flex flex-col gap-cmn-1 text-cmn-xs text-text-secondary" role="status">
          @if (v.published) {
            <p
              [class]="v.stale ? 'font-semibold text-status-warning' : ''"
              class="flex items-center gap-cmn-1"
              data-testid="runway-computed"
            >
              @if (v.stale) {
                <span
                  class="inline-block size-2 shrink-0 rounded-cmn-full bg-status-warning"
                  aria-hidden="true"
                ></span>
              }
              {{ v.computed }}
            </p>
          }
          @for (reason of v.reasons; track reason) {
            <p data-testid="runway-reason">Unknown: {{ reason }}</p>
          }
        </div>
      </cmn-card>
    </section>
  `,
})
export class QueueRunwayComponent {
  public readonly runway = input.required<QueueRunwayView>();
  protected readonly tone = BALANCE_TONE;

  protected muted(unknown: boolean): string {
    return unknown ? 'text-text-secondary' : 'text-text-primary';
  }
}
