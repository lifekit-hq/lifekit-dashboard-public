import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {
  AsyncStateComponent,
  type AsyncStateStatus,
  CardComponent,
  PageComponent,
  SkeletonComponent,
} from '@lifekit-hq/ui';

import {mayMissItems} from '../fleet/fleet.model';
import {FleetStore} from '../fleet/fleet.store';
import {
  axisOf,
  daysOf,
  type OpenCalls,
  otherPanels,
  pressureLine,
  type Reading,
  targetPanels,
  tilesOf,
} from './health.model';
import {HealthService, type MetricsLoad} from './health.service';
import {MetricChartComponent} from './metric-chart.component';
import {unusedAtResetOf, weekForecast} from './quota.model';
import {type QuotaLoad, QuotaService} from './quota.service';
import {QuotaCardComponent} from './quota-card.component';
import {SparklineComponent} from './sparkline.component';

const READING_TONE: Record<Reading, string> = {
  'tighten?': 'text-status-success',
  keep: 'text-text-secondary',
  'adjust or act': 'text-status-warning',
  'fix measurement': 'text-status-warning',
};

// The daily fleet numbers: a tile per target with a one-word suggestion on top and a trend line
// beside the value (the allowance tile has no target: used, forecast, unused at reset), the three
// panels (daily dots, a bold rolling 7-day line, dashed target lines), then the numbers that carry
// no target and one line of load. A suggestion only; the call stays the captain's.
@Component({
  selector: 'lkd-health-page',
  imports: [
    AsyncStateComponent,
    CardComponent,
    MetricChartComponent,
    PageComponent,
    SkeletonComponent,
    SparklineComponent,
    QuotaCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <cmn-page [reload]="reload" kind="overview">
      <lkd-quota-card size="full" />
      @if (status() === 'loading') {
        <cmn-skeleton shape="overview" />
      } @else {
        <cmn-async-state
          [status]="status()"
          [isEmpty]="!view()"
          [offline]="offline()"
          (retry)="reload()"
          errorPlacement="above"
          errorMessage="Fleet history unavailable right now."
          emptyMessage="No fleet history yet"
          emptySubMessage="The publisher has not copied any daily numbers."
          retryable
        >
          @if (view(); as v) {
            <section aria-label="Targets" class="flex flex-col gap-cmn-3">
              <h2 class="font-headline text-cmn-sm font-semibold text-text-secondary">Targets</h2>
              <div class="grid grid-cols-1 gap-cmn-3 sm:grid-cols-2 xl:grid-cols-3">
                @for (tile of v.tiles; track tile.id) {
                  <cmn-card>
                    <div [attr.data-testid]="'tile-' + tile.id" class="flex flex-col gap-cmn-2">
                      <div class="flex items-baseline justify-between gap-cmn-2">
                        <span class="text-cmn-sm font-semibold text-text-primary">{{
                          tile.label
                        }}</span>
                        @if (tile.reading; as reading) {
                          <span
                            [class]="tone[reading]"
                            class="text-cmn-sm font-semibold"
                            data-testid="reading"
                            >{{ reading }}</span
                          >
                        }
                      </div>
                      <div class="flex items-center justify-between gap-cmn-3">
                        <span
                          class="font-headline text-cmn-lg font-semibold text-text-primary"
                          data-testid="current"
                          >{{ tile.current }}</span
                        >
                        <lkd-sparkline [values]="tile.trend" />
                      </div>
                      <dl
                        class="grid grid-cols-[auto_1fr] gap-x-cmn-3 text-cmn-xs text-text-secondary"
                      >
                        <dt>Now</dt>
                        <dd>{{ tile.basis }}</dd>
                        @if (tile.target !== null) {
                          <dt>Last week</dt>
                          <dd data-testid="last-week">{{ tile.lastWeek }}</dd>
                          <dt>Target</dt>
                          <dd>{{ tile.target }}</dd>
                        } @else {
                          <dt>Forecast</dt>
                          <dd data-testid="forecast">{{ tile.forecast }} used at reset</dd>
                          <dt>Unused</dt>
                          <dd data-testid="unused">{{ tile.unused }} at reset</dd>
                        }
                      </dl>
                    </div>
                  </cmn-card>
                }
              </div>
              <div class="grid grid-cols-1 gap-cmn-3 lg:grid-cols-2">
                @for (panel of v.targets; track panel.id) {
                  <cmn-card>
                    <section [attr.aria-label]="panel.title" class="flex flex-col gap-cmn-2">
                      <h3 class="text-cmn-sm font-semibold text-text-primary">{{ panel.title }}</h3>
                      <p class="text-cmn-xs text-text-secondary">{{ panel.subtitle }}</p>
                      <lkd-metric-chart [spec]="panel" />
                    </section>
                  </cmn-card>
                }
              </div>
            </section>

            <section aria-label="Also tracked" class="flex flex-col gap-cmn-3">
              <h2 class="font-headline text-cmn-sm font-semibold text-text-secondary">
                Also tracked
              </h2>
              <div class="grid grid-cols-1 gap-cmn-3 lg:grid-cols-2">
                @for (panel of v.others; track panel.id) {
                  <cmn-card>
                    <section [attr.aria-label]="panel.title" class="flex flex-col gap-cmn-2">
                      <h3 class="text-cmn-sm font-semibold text-text-primary">{{ panel.title }}</h3>
                      <p class="text-cmn-xs text-text-secondary">{{ panel.subtitle }}</p>
                      <lkd-metric-chart [spec]="panel" />
                      @if (panel.readout; as readout) {
                        <p class="text-cmn-xs text-text-secondary">{{ readout }}</p>
                      }
                    </section>
                  </cmn-card>
                }
              </div>
              @if (v.pressure; as pressure) {
                <p class="text-cmn-xs text-text-secondary" data-testid="pressure-line">
                  {{ pressure }}
                </p>
              }
            </section>

            <p class="text-cmn-xs text-text-secondary" data-testid="footnote">
              A 7-day value is the sum of the week's counts over the sum of its denominators across
              homes, not an average of daily ratios. A hollow mark is a day still in progress; its
              counts are a floor and it never moves a 7-day value. A missing reading (allowance and
              memory before 2026-10-13) is a gap, not a zero.
            </p>
          }
        </cmn-async-state>
      }
    </cmn-page>
  `,
})
export class HealthPageComponent {
  private readonly health = inject(HealthService);
  private readonly quota = inject(QuotaService);
  private readonly fleet = inject(FleetStore);

  private readonly quotaLoad = toSignal<QuotaLoad, QuotaLoad>(this.quota.poll(), {
    initialValue: {kind: 'loading'},
  });

  private readonly load = toSignal<MetricsLoad, MetricsLoad>(this.health.poll(), {
    initialValue: {kind: 'loading'},
  });

  protected readonly tone = READING_TONE;

  protected readonly status = computed((): AsyncStateStatus => {
    const load = this.load();
    if (load.kind === 'loading') {
      return 'loading';
    }
    return load.kind === 'error' || (load.kind === 'ok' && load.failed) ? 'error' : 'success';
  });

  protected readonly offline = computed(() => {
    const load = this.load();
    return load.kind !== 'loading' && load.offline;
  });

  /** The open calls the fleet summary lists; null until a summary has been read (never a guessed zero, nor "none" from a summary that may miss items). */
  protected readonly openCalls = computed((): OpenCalls | null => {
    const load = this.fleet.load();
    if (load.kind !== 'ok') {
      return null;
    }
    const asks = this.fleet.asks();
    if (!asks.length && mayMissItems(load.summary)) {
      return null;
    }
    const ages = asks.map(a => a.ageDays).filter((n): n is number => n !== null);
    return {open: asks.length, oldestDays: ages.length ? Math.max(...ages) : null};
  });

  /** Everything the page draws; null while there is no row to draw from. */
  protected readonly view = computed(() => {
    const load = this.load();
    if (load.kind !== 'ok' || !load.rows.length) {
      return null;
    }
    const days = daysOf(load.rows);
    const dates = axisOf(days);
    const quota = this.quotaLoad();
    const payload = quota.kind === 'ok' ? quota.payload : null;
    return {
      tiles: tilesOf(days, weekForecast(payload)),
      targets: targetPanels(days, dates),
      others: otherPanels(days, dates, {
        openCalls: this.openCalls(),
        unusedAtReset: payload ? unusedAtResetOf(payload.rows, payload.now) : null,
      }),
      pressure: pressureLine(days),
    };
  });

  /** Fetches the rows and the allowance now (Retry, pull to refresh); resolves once both landed. */
  protected readonly reload = (): Promise<void> =>
    Promise.all([this.health.reload(), this.quota.reload()]).then(() => undefined);
}
