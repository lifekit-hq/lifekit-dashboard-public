import {ChangeDetectionStrategy, Component, computed, input, signal} from '@angular/core';
import {
  ButtonComponent,
  CardComponent,
  DisclosureRowComponent,
  EmptyStateComponent,
} from '@lifekit-hq/ui';

import {
  type DeliveredDecisionView,
  type FreshnessChip,
  type FreshnessTone,
  type IntakeView,
  type ProjectRow,
} from './status-page.model';

// The landing's sections from the publisher's status_page (status-page.model.ts). Each takes its
// view, or null when its part of the status page is missing, and then shows the `unavailable`
// line instead: the section never disappears and never breaks the page.

const HEADING = 'font-headline text-cmn-sm font-semibold text-text-secondary';
const UNAVAILABLE = 'min-h-14 text-cmn-sm text-text-secondary';

const TONE_DOT: Record<FreshnessTone, string> = {
  ok: 'bg-status-success',
  warn: 'bg-status-warning',
  off: 'border border-text-secondary',
};

@Component({
  selector: 'lkd-freshness',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section id="fleet-freshness" aria-label="Freshness" class="flex flex-col gap-cmn-3">
      <h2 class="${HEADING}">Freshness</h2>
      <ul class="flex flex-wrap gap-cmn-2">
        @for (chip of chips(); track chip.id) {
          <li
            [title]="chip.detail ?? ''"
            class="flex min-w-0 max-w-full flex-col gap-cmn-1 rounded-cmn-md border border-border-default bg-surface-card px-cmn-3 py-cmn-1 text-cmn-xs text-text-secondary"
            data-testid="freshness-chip"
          >
            <div class="flex min-w-0 items-center gap-cmn-2">
              <span
                [class]="dot[chip.tone]"
                class="inline-block size-2 shrink-0 rounded-cmn-full"
                aria-hidden="true"
              ></span>
              <span class="font-semibold text-text-primary">{{ chip.label }}</span>
              <span class="whitespace-nowrap">{{ chip.status }}</span>
              @if (chip.when) {
                <span class="whitespace-nowrap">· {{ chip.when }}</span>
              }
              @if (chip.reason) {
                <!-- eslint-disable-next-line lifekit/no-raw-controls -- an inline text toggle that truncates on one line; cmn-button is a boxed control -->
                <button
                  [attr.aria-expanded]="chip.detail ? opened().has(chip.id) : null"
                  (click)="toggle(chip.id)"
                  type="button"
                  class="min-w-0 truncate text-left underline decoration-dotted"
                  data-testid="freshness-reason"
                >
                  · {{ chip.reason }}
                </button>
              }
            </div>
            @if (chip.detail && opened().has(chip.id)) {
              <span class="break-words" data-testid="freshness-detail">{{ chip.detail }}</span>
            }
          </li>
        }
      </ul>
    </section>
  `,
})
export class FreshnessComponent {
  public readonly chips = input.required<FreshnessChip[]>();
  protected readonly dot = TONE_DOT;
  protected readonly opened = signal<ReadonlySet<string>>(new Set());

  protected toggle(id: string): void {
    this.opened.update(o => {
      const next = new Set(o);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }
}

@Component({
  selector: 'lkd-projects',
  imports: [CardComponent, DisclosureRowComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section id="fleet-projects" aria-label="Projects" class="flex flex-col gap-cmn-3">
      <h2 class="${HEADING}">Projects</h2>
      @if (rows(); as rows) {
        @if (rows.length) {
          <cmn-card padding="none">
            @for (row of rows; track row.key) {
              <div
                class="flex flex-col gap-cmn-1 border-b border-border-default px-cmn-4 py-cmn-2 last:border-b-0"
                data-testid="project-row"
              >
                <div class="flex min-w-0 items-baseline gap-cmn-3">
                  @if (row.href; as href) {
                    <a
                      [href]="href"
                      class="min-w-0 flex-1 truncate text-cmn-md text-text-primary hover:underline"
                      target="_blank"
                      rel="noopener noreferrer"
                      >{{ row.name }}</a
                    >
                  } @else {
                    <span
                      [class.italic]="row.noProject"
                      class="min-w-0 flex-1 truncate text-cmn-md text-text-primary"
                      >{{ row.name }}</span
                    >
                  }
                  @if (row.planUrl; as plan) {
                    <a
                      [href]="plan"
                      class="shrink-0 text-cmn-xs text-text-secondary hover:underline"
                      target="_blank"
                      rel="noopener noreferrer"
                      >Plan</a
                    >
                  }
                </div>
                <p class="text-cmn-xs text-text-secondary">
                  {{ row.inFlight }} in flight · {{ row.queued }} queued · {{ row.held }} held
                  @if (!row.noProject) {
                    · {{ row.openPrs === null ? 'open PRs unknown' : row.openPrs + ' open PRs' }}
                  }
                </p>
                @if (row.lastLanded; as landed) {
                  <p class="truncate text-cmn-xs text-text-secondary">
                    Last landed:
                    @if (landed.href; as href) {
                      <a
                        [href]="href"
                        class="hover:underline"
                        target="_blank"
                        rel="noopener noreferrer"
                        >{{ landed.title }}</a
                      >
                    } @else {
                      {{ landed.title }}
                    }
                    @if (landed.closed) {
                      · {{ landed.closed }}
                    }
                  </p>
                }
                @if (row.records.length) {
                  <cmn-disclosure-row
                    [open]="false"
                    [label]="row.records.length + ' open without a repo, to fix at the record'"
                    data-testid="no-project-records"
                  >
                    <ul class="flex flex-col gap-cmn-1 pb-cmn-2">
                      @for (record of row.records; track record.key) {
                        <li class="text-cmn-sm text-text-primary">
                          {{ record.title }}
                          @if (record.home) {
                            <span class="text-text-secondary">· {{ record.home }}</span>
                          }
                        </li>
                      }
                    </ul>
                  </cmn-disclosure-row>
                }
              </div>
            }
          </cmn-card>
        } @else {
          <cmn-card padding="none">
            <cmn-empty-state
              message="No project has open or recent work."
              subMessage="Projects appear here when work starts."
              variant="bare"
            />
          </cmn-card>
        }
      } @else {
        <p class="${UNAVAILABLE}" data-testid="unavailable">{{ unavailable() }}</p>
      }
    </section>
  `,
})
export class ProjectsComponent {
  public readonly rows = input.required<ProjectRow[] | null>();
  public readonly unavailable = input.required<string>();
}

@Component({
  selector: 'lkd-intake',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section id="fleet-intake" aria-label="Intake" class="flex flex-col gap-cmn-3">
      <h2 class="${HEADING}">Intake</h2>
      @if (intake(); as i) {
        <p class="min-h-6 text-cmn-sm text-text-primary" data-testid="intake-counts">
          {{ i.waiting }} waiting · {{ i.running }} running · {{ i.done }} done in 24 h
          @if (i.failed) {
            <span class="text-text-secondary">· {{ i.failed }} failed in 24 h</span>
          }
        </p>
      } @else {
        <p class="${UNAVAILABLE}" data-testid="unavailable">{{ unavailable() }}</p>
      }
    </section>
  `,
})
export class IntakeComponent {
  public readonly intake = input.required<IntakeView | null>();
  public readonly unavailable = input.required<string>();
}

@Component({
  selector: 'lkd-how-it-works',
  imports: [CardComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section id="fleet-how" aria-label="How it works" class="flex flex-col gap-cmn-3">
      <h2 class="${HEADING}">How it works</h2>
      @if (links(); as links) {
        @if (links.length) {
          <ul class="flex flex-col gap-cmn-1">
            @for (link of links; track link.id) {
              <li class="text-cmn-sm">
                <a [href]="link.url" class="cmn-link" target="_blank" rel="noopener noreferrer">{{
                  link.title
                }}</a>
              </li>
            }
          </ul>
        } @else {
          <cmn-card padding="none">
            <cmn-empty-state
              message="No workflow page is written yet."
              subMessage="The how-it-works notes appear here once written."
              variant="bare"
            />
          </cmn-card>
        }
      } @else {
        <p class="${UNAVAILABLE}" data-testid="unavailable">{{ unavailable() }}</p>
      }
    </section>
  `,
})
export class HowItWorksComponent {
  public readonly links = input.required<{id: string; title: string; url: string}[] | null>();
  public readonly unavailable = input.required<string>();
}

export const DECISIONS_PREVIEW = 3;

// Delivered decisions: the publisher's 3-line outcome of each accepted decision whose items have
// all closed (shipped, changed, still open), newest first. Read only.
@Component({
  selector: 'lkd-decisions-delivered',
  imports: [ButtonComponent, CardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section id="fleet-decisions" aria-label="Decisions delivered" class="flex flex-col gap-cmn-3">
      <h2 class="${HEADING}">Decisions delivered</h2>
      @if (decisions(); as list) {
        @if (list.length) {
          <cmn-card padding="none">
            <ul class="m-0 flex list-none flex-col p-0">
              @for (d of shown(); track d.id) {
                <li
                  [attr.data-testid]="'decision-' + d.id"
                  class="flex min-w-0 flex-col gap-cmn-1 border-b border-border-default px-cmn-4 py-cmn-3 last:border-b-0"
                >
                  <p class="min-w-0 break-words text-cmn-sm font-semibold text-text-primary">
                    {{ d.title }}
                  </p>
                  @if (d.date) {
                    <p class="text-cmn-xs text-text-secondary">Decided {{ d.date }}</p>
                  }
                  <ul class="m-0 flex list-none flex-col gap-cmn-1 p-0">
                    @for (line of d.lines; track $index) {
                      <li
                        class="min-w-0 max-w-[64ch] break-words text-cmn-sm text-text-primary"
                        data-testid="decision-line"
                      >
                        {{ line }}
                      </li>
                    }
                  </ul>
                </li>
              }
            </ul>
          </cmn-card>
          @if (list.length > preview) {
            <cmn-button
              (clicked)="showAll.set(!showAll())"
              class="self-start"
              data-testid="decisions-toggle"
              size="sm"
              variant="secondary"
            >
              {{ showAll() ? 'Show fewer' : 'Show all ' + list.length }}
            </cmn-button>
          }
        } @else {
          <p class="min-h-14 text-cmn-sm text-text-secondary" data-testid="decisions-empty">
            No decision has been delivered yet.
          </p>
        }
      } @else {
        <p class="${UNAVAILABLE}" data-testid="unavailable">{{ unavailable() }}</p>
      }
    </section>
  `,
})
export class DecisionsDeliveredComponent {
  public readonly decisions = input.required<DeliveredDecisionView[] | null>();
  public readonly unavailable = input.required<string>();

  protected readonly preview = DECISIONS_PREVIEW;
  protected readonly showAll = signal(false);
  protected readonly shown = computed(() => {
    const list = this.decisions() ?? [];
    return this.showAll() ? list : list.slice(0, DECISIONS_PREVIEW);
  });
}
