import {ChangeDetectionStrategy, Component, computed, inject, input} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {CardComponent} from '@lifekit-hq/ui';

import {MetricChartComponent} from './metric-chart.component';
import {
  accountReadout,
  accountsOf,
  burnDownOf,
  clockTime,
  type QuotaAccount,
  slotList,
  splitAccounts,
  weekdayTime,
} from './quota.model';
import {type QuotaLoad, QuotaService} from './quota.service';

const PERCENT = 100;
const MS = 1000;

// The five-hour window of the newest sample, unless it has reset since: then the number is the old
// window's and there is nothing current to draw.
function fiveHourOf(a: QuotaAccount, now: number): {used: number; note: string} | null {
  const used = a.fiveHour.percent_used;
  const reset = a.fiveHour.resets_at ? Date.parse(a.fiveHour.resets_at) / MS : null;
  if (used === null || reset === null || reset <= now) {
    return null;
  }
  const shown = Math.min(PERCENT, Math.max(0, used));
  return {used: shown, note: `${Math.round(shown)}% · resets ${clockTime(reset)}`};
}

function fableOf(a: QuotaAccount): string {
  const used = a.fableWeek.percent_used;
  return used === null ? '' : `Fable week ${Math.round(used)}% used`;
}

interface AccountRow {
  slot: number;
  name: string;
  readout: string;
  tone: string;
  fiveHour: number | null;
  fiveHourNote: string;
  fable: string;
}

// The weekly allowance as a burn-down per readable account: the used share against an even pace of
// a seventh a day, a dashed forecast to the projected run-out, a marker at the reset, and the
// five-hour window as a small bar. An account that cannot be read is an "unreadable" row, never a
// zero. The compact size is the landing rail's: shorter, one line per account. The card keeps its
// height while loading and when nothing is published, and keeps the last good reading while a
// refresh fails, so the rail below it never moves.
@Component({
  selector: 'lkd-quota-card',
  imports: [CardComponent, MetricChartComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <cmn-card>
      <section aria-label="Allowance" class="flex flex-col gap-cmn-2" data-testid="quota-card">
        <div class="flex items-baseline justify-between gap-cmn-3">
          <h2 class="font-headline text-cmn-sm font-semibold text-text-secondary">Allowance</h2>
          @if (compact()) {
            <a routerLink="/pace" class="text-cmn-xs text-accent-default hover:underline">
              History
            </a>
          }
        </div>
        <ul [class]="compact() ? 'min-h-20' : 'min-h-24'" class="flex flex-col">
          @for (row of rows(); track row.slot) {
            <li
              [attr.data-testid]="'quota-account-' + row.slot"
              class="flex min-h-10 flex-col justify-center gap-cmn-1 border-b border-border-default py-cmn-1 last:border-b-0"
            >
              <span class="flex items-baseline justify-between gap-cmn-3">
                <span class="shrink-0 text-cmn-sm text-text-primary">{{ row.name }}</span>
                <span [class]="row.tone" class="min-w-0 text-right text-cmn-xs">{{
                  row.readout
                }}</span>
              </span>
              @if (!compact() && row.fiveHour !== null) {
                <span class="flex items-center gap-cmn-2 text-cmn-xs text-text-secondary">
                  <span class="shrink-0">5 hours</span>
                  <span
                    [attr.aria-valuenow]="row.fiveHour"
                    aria-label="Five-hour window used"
                    aria-valuemax="100"
                    aria-valuemin="0"
                    class="h-1.5 min-w-0 flex-1 rounded-cmn-full bg-surface-raised"
                    data-testid="five-hour-bar"
                    role="progressbar"
                  >
                    <span
                      [style.width.%]="row.fiveHour"
                      class="block h-full rounded-cmn-full bg-accent-default"
                    ></span>
                  </span>
                  <span class="shrink-0">{{ row.fiveHourNote }}</span>
                </span>
              }
              @if (!compact() && row.fable) {
                <span class="text-cmn-xs text-text-secondary">{{ row.fable }}</span>
              }
            </li>
          }
        </ul>
        @if (burnDown(); as chart) {
          <lkd-metric-chart [compact]="compact()" [spec]="chart.spec" />
        } @else {
          <div [class]="compact() ? 'h-36' : 'h-56'" aria-hidden="true"></div>
        }
        <p class="min-h-4 text-cmn-xs text-text-secondary" data-testid="quota-note" role="status">
          {{ note() }}
        </p>
      </section>
    </cmn-card>
  `,
})
export class QuotaCardComponent {
  private readonly load = toSignal<QuotaLoad, QuotaLoad>(inject(QuotaService).poll(), {
    initialValue: {kind: 'loading'},
  });

  private readonly payload = computed(() => {
    const load = this.load();
    return load.kind === 'ok' ? load.payload : null;
  });

  private readonly accounts = computed((): QuotaAccount[] => {
    const payload = this.payload();
    return payload ? accountsOf(payload.rows, payload.snapshot) : [];
  });

  public readonly size = input<'compact' | 'full'>('full');
  protected readonly compact = computed(() => this.size() === 'compact');

  protected readonly rows = computed((): AccountRow[] => {
    const split = splitAccounts(this.accounts());
    const now = this.payload()?.now ?? 0;
    const readable = split.readable.map((a): AccountRow => {
      const five = fiveHourOf(a, now);
      return {
        slot: a.slot,
        name: `Slot ${a.slot}`,
        readout: accountReadout(a, this.compact()),
        tone: a.exhaustedAt === null ? 'text-text-secondary' : 'text-status-warning',
        fiveHour: five?.used ?? null,
        fiveHourNote: five?.note ?? '',
        fable: fableOf(a),
      };
    });
    const unreadable =
      this.compact() && split.unreadable.length
        ? [{slot: split.unreadable[0], label: `Slots ${slotList(split.unreadable)}`}]
        : this.compact()
          ? []
          : split.unreadable.map(slot => ({slot, label: `Slot ${slot}`}));
    return [
      ...readable,
      ...unreadable.map((u): AccountRow => ({
        slot: u.slot,
        name: u.label,
        readout: 'unreadable',
        tone: 'text-text-disabled',
        fiveHour: null,
        fiveHourNote: '',
        fable: '',
      })),
    ];
  });

  protected readonly burnDown = computed(() => {
    const payload = this.payload();
    return payload ? burnDownOf(this.accounts(), payload.rows, !this.compact()) : null;
  });

  /** Why the card is empty or old; its height does not change for it. */
  protected readonly note = computed(() => {
    const load = this.load();
    if (load.kind === 'loading') {
      return null;
    }
    if (load.kind === 'error') {
      return 'Allowance unavailable right now.';
    }
    if (load.failed) {
      return 'Showing the last reading; the refresh failed.';
    }
    const payload = load.payload;
    if (payload.status === 'empty') {
      return 'No allowance reading published yet.';
    }
    if (payload.history_stale) {
      return 'The readings are old; the publisher has not copied a new one.';
    }
    const burn = this.burnDown();
    return burn ? `Read ${weekdayTime(burn.readAt)}.` : 'No account can be read right now.';
  });
}
