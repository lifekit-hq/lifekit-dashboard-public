import {ChangeDetectionStrategy, Component, computed, inject, input, signal} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {ButtonComponent, CardComponent, ListItemRowComponent} from '@lifekit-hq/ui';

import {
  groupTaken,
  metaLine,
  outcomeText,
  ruleText,
  staleText,
  type TakenAction,
} from './taken.model';
import {type TakenLoad, TakenService} from './taken.service';

export const TAKEN_PREVIEW = 5;
const MS = 1000;

interface RowView {
  item: TakenAction;
  meta: string;
}

/** One entry of the list: a single row, or a fold of several that a count opens. */
interface EntryView {
  key: string;
  rows: RowView[];
  /** Set only for a fold: "message held back · P16 · 12 times". */
  summary: string | null;
}

// "Taken for you" (GET /api/fleet/taken): the actions the fleet took under a standing ruling
// instead of asking, one line each, newest first, as the Delivered list is drawn (a card of rows,
// the subject first, the facts under it). It is read when the owner looks: no push, no badge, no
// count anywhere else. A failed read says so in one line and never reads as "nothing"; a feed
// older than the publisher's rhythm says so too and keeps its lines.
@Component({
  selector: 'lkd-taken',
  imports: [ButtonComponent, CardComponent, ListItemRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section [attr.aria-label]="heading()" id="fleet-taken" class="flex flex-col gap-cmn-3">
      <h2 class="font-headline text-cmn-sm font-semibold text-text-secondary">{{ heading() }}</h2>
      @if (note(); as message) {
        <p class="text-cmn-sm text-text-secondary" data-testid="taken-note" role="status">
          {{ message }}
        </p>
      }
      @if (stale(); as message) {
        <p class="text-cmn-xs text-text-secondary" data-testid="taken-stale" role="status">
          {{ message }}
        </p>
      }
      @if (entries().length) {
        <cmn-card padding="none">
          <ul class="m-0 flex list-none flex-col p-0">
            @for (entry of shown(); track entry.key) {
              @if (entry.summary; as summary) {
                <li
                  [attr.data-testid]="'taken-group-' + entry.key"
                  class="flex min-h-14 flex-col border-b border-border-default last:border-b-0"
                >
                  <div class="flex min-h-14 items-center justify-between gap-cmn-3 px-cmn-4">
                    <span class="min-w-0 break-words text-cmn-sm text-text-primary">
                      {{ summary }}
                    </span>
                    <cmn-button (clicked)="toggleGroup(entry.key)" size="sm" variant="secondary">
                      {{ opened().has(entry.key) ? 'Hide' : 'Show' }}
                    </cmn-button>
                  </div>
                </li>
              }
              @if (!entry.summary || opened().has(entry.key)) {
                @for (row of entry.rows; track row.item.id) {
                  <li
                    [attr.data-testid]="'taken-' + row.item.id"
                    class="flex min-h-14 flex-col border-b border-border-default last:border-b-0"
                  >
                    <cmn-list-item-row [label]="row.item.line">
                      <div body class="flex min-w-0 flex-col gap-cmn-1">
                        <p class="min-w-0 max-w-[56ch] break-words text-cmn-sm text-text-primary">
                          {{ row.item.subject }}
                        </p>
                        <p class="text-cmn-xs text-text-secondary">{{ row.meta }}</p>
                      </div>
                    </cmn-list-item-row>
                  </li>
                }
              }
            }
          </ul>
        </cmn-card>
        @if (entries().length > preview) {
          <cmn-button
            (clicked)="showAll.set(!showAll())"
            class="self-start"
            data-testid="taken-toggle"
            size="sm"
            variant="secondary"
          >
            {{ showAll() ? 'Show fewer' : 'Show all ' + entries().length }}
          </cmn-button>
        }
      } @else if (loaded() && !unavailable()) {
        <p class="min-h-14 text-cmn-sm text-text-secondary" data-testid="taken-empty">
          Nothing taken for you yet.
        </p>
      } @else if (!unavailable()) {
        <p class="min-h-14 text-cmn-sm text-text-secondary">Loading what was taken for you…</p>
      }
    </section>
  `,
})
export class TakenSectionComponent {
  private readonly service = inject(TakenService);
  private readonly load = toSignal<TakenLoad, TakenLoad>(this.service.poll(), {
    initialValue: {kind: 'loading'},
  });

  /** The section's title: "Taken for you" on the Now page, "Done without you" on Calls. */
  public readonly heading = input('Taken for you');

  protected readonly preview = TAKEN_PREVIEW;
  protected readonly showAll = signal(false);

  protected readonly loaded = computed(() => this.load().kind === 'ok');

  /** A failed read, with nothing good to show instead. */
  protected readonly unavailable = computed(() => {
    const load = this.load();
    return (
      load.kind === 'error' || (load.kind === 'ok' && load.failed && !load.payload.items.length)
    );
  });

  protected readonly note = computed(() => {
    const load = this.load();
    if (this.unavailable()) {
      return 'Taken for you is unavailable right now.';
    }
    return load.kind === 'ok' && (load.offline || load.failed)
      ? 'Could not refresh; showing the last list.'
      : null;
  });

  protected readonly stale = computed(() => {
    const load = this.load();
    return load.kind === 'ok' ? staleText(load.payload.generated_epoch, Date.now() / MS) : null;
  });

  protected readonly opened = signal<ReadonlySet<string>>(new Set());

  protected readonly entries = computed((): EntryView[] => {
    const load = this.load();
    if (load.kind !== 'ok') {
      return [];
    }
    const now = Date.now() / MS;
    return groupTaken(load.payload.items).map(group => {
      const first = group.items[0];
      return {
        key: group.key,
        rows: group.items.map(item => ({item, meta: metaLine(item, now)})),
        summary:
          group.items.length > 1
            ? [outcomeText(first.outcome), ruleText(first), `${group.items.length} times`]
                .filter(Boolean)
                .join(' · ')
            : null,
      };
    });
  });

  protected readonly shown = computed(() =>
    this.showAll() ? this.entries() : this.entries().slice(0, TAKEN_PREVIEW)
  );

  protected toggleGroup(key: string): void {
    this.opened.update(set => {
      const next = new Set(set);
      if (!next.delete(key)) {
        next.add(key);
      }
      return next;
    });
  }
}
