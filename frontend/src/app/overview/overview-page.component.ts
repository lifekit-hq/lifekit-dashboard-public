import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {AsyncStateComponent, CardComponent, PageComponent, SkeletonComponent} from '@lifekit-hq/ui';

import {mayMissItems} from '../fleet/fleet.model';
import {FleetStore} from '../fleet/fleet.store';
import {type QuotaLoad, QuotaService} from '../health/quota.service';
import {type OverviewCell, overviewOf, type OverviewRow} from './overview.model';

interface CellView {
  key: 'running' | 'queued' | 'waiting' | 'done';
  label: string;
  cell: OverviewCell;
}

const cellsOf = (row: OverviewRow): CellView[] => [
  {key: 'running', label: 'Running now', cell: row.running},
  {key: 'queued', label: 'Queued next', cell: row.queued},
  {key: 'waiting', label: 'Waiting on you', cell: row.waiting},
  {key: 'done', label: 'Done this week', cell: row.done},
];

// The whole fleet on one page: a strip of lanes used against each home's cap and the weekly
// allowance, then one card per domain with four cells (running now, queued next, waiting on you,
// done this week). A domain nothing publishes about stays as a card that says "No data source";
// the gap line under each card names what the dashboard still cannot see.
@Component({
  selector: 'lkd-overview-page',
  imports: [AsyncStateComponent, CardComponent, PageComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <cmn-page [reload]="reload" kind="overview">
      @if (store.status() === 'loading') {
        <cmn-skeleton shape="overview" />
      } @else {
        <cmn-async-state
          [status]="store.status()"
          [isEmpty]="!view()"
          [offline]="store.offline()"
          [lastSynced]="store.lastSynced()"
          (retry)="reload()"
          errorPlacement="above"
          errorMessage="Fleet data unavailable right now."
          emptyMessage="Nothing published yet"
          emptySubMessage="The publisher has not written a fleet summary."
          retryable
        >
          @if (view(); as v) {
            <p
              class="flex min-h-10 flex-wrap items-center gap-x-cmn-4 gap-y-cmn-1 rounded-cmn-md border border-border-default bg-surface-card px-cmn-3 py-cmn-2 text-cmn-sm text-text-primary"
              data-testid="overview-strip"
            >
              <span class="flex items-center gap-cmn-1" data-testid="overview-quota">
                Week
                <span class="text-text-secondary">{{ v.quota.text }}</span>
              </span>
            </p>
            @if (v.unavailable) {
              <p class="mt-cmn-3 text-cmn-xs text-text-secondary" data-testid="overview-note">
                Unavailable: the publisher has not sent the backlog records, so running, queued and
                done show - on every row.
              </p>
            } @else if (incomplete()) {
              <p class="mt-cmn-3 text-cmn-xs text-text-secondary" data-testid="overview-note">
                The summary is incomplete, so a count shown as - is unknown and a number can be low.
              </p>
            }
            <ul class="mt-cmn-4 flex flex-col gap-cmn-3" data-testid="overview-rows">
              @for (row of v.rows; track row.id) {
                <li [attr.data-testid]="'domain-' + row.id">
                  <cmn-card>
                    <div class="flex flex-col gap-cmn-2">
                      <div class="flex items-baseline justify-between gap-cmn-3">
                        <h2 class="text-cmn-sm font-semibold text-text-primary">{{ row.label }}</h2>
                        @if (row.partial; as partial) {
                          <span class="text-cmn-xs text-text-secondary">{{ partial }}</span>
                        }
                      </div>
                      @if (row.noSource; as why) {
                        <p class="text-cmn-sm text-text-primary" data-testid="no-source">
                          No data source
                          <span class="text-text-secondary">: {{ why }}</span>
                        </p>
                      } @else {
                        <dl class="grid grid-cols-2 gap-cmn-3 lg:grid-cols-4">
                          @for (c of cells(row); track c.key) {
                            <div [attr.data-testid]="row.id + '-' + c.key" class="min-w-0">
                              <dt class="text-cmn-xs text-text-secondary">{{ c.label }}</dt>
                              <dd class="font-headline text-cmn-lg font-semibold text-text-primary">
                                {{ c.cell.count ?? '-' }}
                              </dd>
                              <dd class="min-h-8 truncate text-cmn-xs text-text-secondary">
                                {{ c.cell.lead ?? '' }}
                              </dd>
                              @if (c.cell.leadBoardUrl; as board) {
                                <dd>
                                  <a
                                    [attr.title]="board"
                                    [href]="board"
                                    class="text-cmn-xs text-accent-default underline hover:no-underline"
                                    data-testid="open-board"
                                    rel="noopener noreferrer"
                                    target="_blank"
                                    >Open board</a
                                  >
                                </dd>
                              }
                            </div>
                          }
                        </dl>
                        <p class="text-cmn-xs text-text-secondary">{{ row.gap }}</p>
                      }
                    </div>
                  </cmn-card>
                </li>
              }
            </ul>
          }
        </cmn-async-state>
      }
    </cmn-page>
  `,
})
export class OverviewPageComponent {
  private readonly quotaService = inject(QuotaService);
  private readonly quota = toSignal<QuotaLoad, QuotaLoad>(this.quotaService.poll(), {
    initialValue: {kind: 'loading'},
  });

  protected readonly store = inject(FleetStore);
  protected readonly cells = cellsOf;
  protected readonly view = computed(() => {
    const load = this.store.load();
    if (load.kind !== 'ok') {
      return null;
    }
    const quota = this.quota();
    return overviewOf(load.summary, quota.kind === 'ok' ? quota.payload : null, load.nowEpoch);
  });

  protected readonly incomplete = computed(() => {
    const load = this.store.load();
    return load.kind === 'ok' && mayMissItems(load.summary);
  });

  protected readonly reload = (): Promise<void> =>
    Promise.all([this.store.reload(), this.quotaService.reload()]).then(() => undefined);
}
