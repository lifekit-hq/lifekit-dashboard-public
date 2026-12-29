import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {CardComponent} from '@lifekit-hq/ui';

import {dayLabel, journalRowsOf} from './journal.model';
import {type JournalLoad, JournalService} from './journal.service';

// The daily activity journal (GET /api/fleet/journal): the last 14 finished days, newest first, one
// row each with every field the publisher writes, and the latest retro board's link. Read only.
// A value the publisher could not read says "unavailable"; it is never drawn as a zero. On a phone
// each day is a card of labelled lines, two or three columns of them when there is room, so the page
// never scrolls sideways. A failed read says so and never reads as "nothing".
@Component({
  selector: 'lkd-journal',
  imports: [CardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section id="fleet-journal" aria-label="Daily journal" class="flex flex-col gap-cmn-3">
      <h2 class="font-headline text-cmn-sm font-semibold text-text-secondary">Daily journal</h2>

      @if (note(); as message) {
        <p class="text-cmn-sm text-text-secondary" data-testid="journal-note" role="status">
          {{ message }}
        </p>
      }

      @if (rows().length) {
        <ol class="flex flex-col gap-cmn-2" data-testid="journal-table">
          @for (row of rows(); track row.date) {
            <li [attr.data-testid]="'journal-' + row.date">
              <cmn-card>
                <h3 class="mb-cmn-2 text-cmn-sm font-semibold text-text-primary">
                  {{ label(row.date) }}
                </h3>
                <dl class="grid grid-cols-1 gap-x-cmn-4 gap-y-cmn-1 sm:grid-cols-2 xl:grid-cols-3">
                  @for (c of row.cells; track c.key) {
                    <div
                      [attr.data-testid]="'journal-' + row.date + '-' + c.key"
                      class="flex min-w-0 items-baseline justify-between gap-cmn-3"
                    >
                      <dt class="min-w-0 text-cmn-xs text-text-secondary">{{ c.label }}</dt>
                      <dd class="m-0 min-w-0 break-words text-right text-cmn-sm text-text-primary">
                        @if (c.cell.unavailable) {
                          <span class="italic text-text-secondary" data-testid="journal-unavailable"
                            >unavailable</span
                          >
                        } @else {
                          {{ c.cell.text }}
                          @if (c.cell.detail) {
                            <span class="block text-cmn-xs text-text-secondary">{{
                              c.cell.detail
                            }}</span>
                          }
                        }
                      </dd>
                    </div>
                  }
                </dl>
              </cmn-card>
            </li>
          }
        </ol>
      } @else if (loaded() && !unavailable()) {
        <p class="min-h-14 text-cmn-sm text-text-secondary" data-testid="journal-empty">
          No journal days yet. The first row lands once a full day has passed.
        </p>
      } @else if (!unavailable()) {
        <p class="min-h-14 text-cmn-sm text-text-secondary">Loading the daily journal…</p>
      }

      @if (loaded()) {
        @if (retro(); as r) {
          <p class="text-cmn-sm text-text-primary" data-testid="journal-retro">
            Latest retro board:
            <a
              [href]="r.url"
              class="break-words underline"
              rel="noopener noreferrer"
              target="_blank"
              >{{ r.from }} to {{ r.to }}</a
            >
          </p>
        } @else {
          <p class="text-cmn-sm text-text-secondary" data-testid="journal-retro-none">
            No retro board yet. The first one is written once 14 days are logged.
          </p>
        }
      }
    </section>
  `,
})
export class JournalSectionComponent {
  private readonly load = toSignal<JournalLoad, JournalLoad>(inject(JournalService).poll(), {
    initialValue: {kind: 'loading'},
  });

  protected readonly loaded = computed(() => this.load().kind === 'ok');

  protected readonly rows = computed(() => {
    const load = this.load();
    return load.kind === 'ok' ? journalRowsOf(load.payload) : [];
  });

  protected readonly retro = computed(() => {
    const load = this.load();
    return load.kind === 'ok' ? load.payload.retro : null;
  });

  /** A failed read, with nothing good to show instead. */
  protected readonly unavailable = computed(() => {
    const load = this.load();
    return (
      load.kind === 'error' || (load.kind === 'ok' && load.failed && !load.payload.days.length)
    );
  });

  protected readonly note = computed(() => {
    const load = this.load();
    if (this.unavailable()) {
      return 'The daily journal is unavailable right now.';
    }
    return load.kind === 'ok' && (load.offline || load.failed)
      ? 'Could not refresh; showing the last journal.'
      : null;
  });

  protected label(date: string): string {
    return dayLabel(date);
  }
}
