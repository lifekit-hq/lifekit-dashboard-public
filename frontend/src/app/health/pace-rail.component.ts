import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {CardComponent} from '@lifekit-hq/ui';

import {daysOf, type Reading, type Tile, tilesOf} from './health.model';
import {HealthService, type MetricsLoad} from './health.service';
import {weekForecast} from './quota.model';
import {type QuotaLoad, QuotaService} from './quota.service';
import {SparklineComponent} from './sparkline.component';

const READING_TONE: Record<Reading, string> = {
  'tighten?': 'text-status-success',
  keep: 'text-text-secondary',
  'adjust or act': 'text-status-warning',
  'fix measurement': 'text-status-warning',
};

const TILE_COUNT = 3;

// The landing's Pace card: the three numbers from the daily metrics, one row each (value, target
// or the allowance's forecast, a one-word suggestion or a trend line). The card keeps its three-row height while loading and when the
// numbers are unavailable, and keeps the last good numbers while a refresh fails, so the rail
// below it never moves. Why the rows are empty or old sits in the header row, whose height the
// heading sets, so the card has no reserved line left empty at its bottom.
@Component({
  selector: 'lkd-pace-rail',
  imports: [CardComponent, RouterLink, SparklineComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <cmn-card>
      <section aria-label="Pace" class="flex flex-col gap-cmn-2" data-testid="pace-rail">
        <div class="flex items-baseline gap-cmn-3">
          <h2 class="shrink-0 font-headline text-cmn-sm font-semibold text-text-secondary">Pace</h2>
          <p
            [attr.title]="note()"
            class="min-w-0 flex-1 truncate text-cmn-xs text-text-secondary"
            role="status"
          >
            {{ note() }}
          </p>
          <a routerLink="/pace" class="shrink-0 text-cmn-xs text-accent-default hover:underline">
            All numbers
          </a>
        </div>
        <ul class="flex flex-col">
          @for (row of rows(); track row.key) {
            <li
              [attr.data-testid]="'pace-' + row.key"
              class="flex h-12 items-center justify-between gap-cmn-3 border-b border-border-default last:border-b-0"
            >
              <span class="min-w-0">
                <span class="block truncate text-cmn-sm text-text-primary">{{ row.label }}</span>
                <span class="block truncate text-cmn-xs text-text-secondary">
                  {{ row.sub }}
                </span>
              </span>
              <lkd-sparkline [values]="row.tile?.trend ?? []" />
              <span class="shrink-0 text-right">
                <span class="block font-headline text-cmn-md font-semibold text-text-primary">
                  {{ row.tile?.current ?? '-' }}
                </span>
                <span [class]="row.tone" class="block text-cmn-xs">{{
                  row.tile?.reading ?? ''
                }}</span>
              </span>
            </li>
          }
        </ul>
      </section>
    </cmn-card>
  `,
})
export class PaceRailComponent {
  private readonly load = toSignal<MetricsLoad, MetricsLoad>(inject(HealthService).poll(), {
    initialValue: {kind: 'loading'},
  });

  private readonly quota = toSignal<QuotaLoad, QuotaLoad>(inject(QuotaService).poll(), {
    initialValue: {kind: 'loading'},
  });

  private readonly tiles = computed((): Tile[] => {
    const load = this.load();
    const quota = this.quota();
    const forecast = weekForecast(quota.kind === 'ok' ? quota.payload : null);
    return load.kind === 'ok' && load.rows.length ? tilesOf(daysOf(load.rows), forecast) : [];
  });

  protected readonly rows = computed(() => {
    const tiles = this.tiles();
    return Array.from({length: TILE_COUNT}, (_, i) => {
      const tile: Tile | null = tiles.at(i) ?? null;
      return {
        key: tile?.id ?? `slot-${i}`,
        label: tile?.label ?? '',
        tile,
        sub: tile
          ? tile.target === null
            ? `Forecast ${tile.forecast} at reset`
            : `Target ${tile.target}`
          : '',
        tone: tile?.reading ? READING_TONE[tile.reading] : '',
      };
    });
  });

  /** Why the rows are empty or old; the card's height does not change for it. */
  protected readonly note = computed(() => {
    const load = this.load();
    if (load.kind === 'loading') {
      return null;
    }
    if (load.kind === 'error') {
      return 'Numbers unavailable right now.';
    }
    if (!load.rows.length) {
      return 'No history yet.';
    }
    return load.failed ? 'Refresh failed; last numbers.' : null;
  });
}
