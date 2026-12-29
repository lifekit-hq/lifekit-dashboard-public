import {NgTemplateOutlet} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, inject, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {
  AsyncStateComponent,
  ButtonComponent,
  CardComponent,
  CmnPageActionsService,
  DisclosureRowComponent,
  EmptyStateComponent,
  PageComponent,
  SkeletonComponent,
} from '@lifekit-hq/ui';

import {AskRowComponent} from '../decisions/ask-row.component';
import {HealthService} from '../health/health.service';
import {PaceRailComponent} from '../health/pace-rail.component';
import {QuotaService} from '../health/quota.service';
import {QuotaCardComponent} from '../health/quota-card.component';
import {JournalSectionComponent} from '../journal/journal-section.component';
import {NoteDialogService} from '../note/note-dialog.service';
import {ScreensSectionComponent} from '../screens/screens-section.component';
import {TakenSectionComponent} from '../taken/taken-section.component';
import {
  asksOf,
  healthOf,
  landedOf,
  laterOf,
  mayMissItems,
  stalledCount,
  workingOf,
} from './fleet.model';
import {type FleetLoad} from './fleet.service';
import {FleetStore} from './fleet.store';
import {
  callsOf,
  deliveredOf,
  homesOf,
  type HomeState,
  type NextGroup,
  nextOf,
} from './landing.model';
import {pipelineOf, pipelineUnavailable} from './pipeline.model';
import {PipelineSectionComponent} from './pipeline-section.component';
import {QueueRunwayComponent} from './queue-runway.component';
import {queueRunwayOf} from './queue-runway.model';
import {scheduledOf, scheduledUnavailable} from './scheduled.model';
import {ScheduledSectionComponent} from './scheduled-section.component';
import {
  boxDashboardOf,
  deliveredDecisionsOf,
  freshnessOf,
  howItWorksOf,
  intakeOf,
  type ItemGroup,
  type ItemRow,
  itemsOf,
  type ParkedGroup,
  parkedOf,
  projectsOf,
  queueOf,
  type StalledGroup,
  stalledKeys,
  stalledOf,
  stalledUnreadOf,
  unavailableText,
} from './status-page.model';
import {
  DecisionsDeliveredComponent,
  FreshnessComponent,
  HowItWorksComponent,
  IntakeComponent,
  ProjectsComponent,
} from './status-sections.component';
import {ThisWeekComponent} from './this-week.component';
import {thisWeekOf} from './this-week.model';

const NOW_PREVIEW = 6;
const NEXT_PREVIEW = 6;
const DELIVERED_PREVIEW = 5;

const HOME_DOT: Record<HomeState, string> = {
  working: 'bg-status-success',
  idle: 'bg-text-secondary',
  off: 'border border-text-secondary',
};

/** The first `limit` items of the groups, keeping each group's heading. */
function previewOf(groups: NextGroup[], limit: number): NextGroup[] {
  const shown: NextGroup[] = [];
  let left = limit;
  for (const group of groups) {
    if (left <= 0) {
      break;
    }
    shown.push({label: group.label, items: group.items.slice(0, left)});
    left -= group.items.length;
  }
  return shown;
}

// The landing opens with This week (what landed per ranked goal, the life-side scoreboard), then
// the living status page, in its order: a one-line status strip and the health
// line, then Freshness (one chip per home), Needs you, Now, Queue runway, Projects, Next (the queue
// with its ETA), Delivered, Open items, Stalled, Parked, Queues, Scheduled, Intake and How it works, and the Pace numbers and the
// allowance in the overview template's rail beside them from xl up (see the note on that rail).
// The new sections come from the publisher's status_page and say they are unavailable when it is
// missing; the others keep working from the summary's own lists.
// The strip has a fixed height, every block keeps its height when a refresh is under way (the last
// summary stays on screen), and the state component owns loading, error and offline.
@Component({
  selector: 'lkd-fleet-page',
  imports: [
    AskRowComponent,
    AsyncStateComponent,
    ButtonComponent,
    CardComponent,
    DecisionsDeliveredComponent,
    DisclosureRowComponent,
    EmptyStateComponent,
    FreshnessComponent,
    HowItWorksComponent,
    IntakeComponent,
    JournalSectionComponent,
    ProjectsComponent,
    NgTemplateOutlet,
    PaceRailComponent,
    PageComponent,
    SkeletonComponent,
    QuotaCardComponent,
    PipelineSectionComponent,
    QueueRunwayComponent,
    ScheduledSectionComponent,
    ScreensSectionComponent,
    TakenSectionComponent,
    ThisWeekComponent,
  ],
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
          [emptyMessage]="empty.message"
          [emptySubMessage]="empty.sub"
          (retry)="store.reload()"
          errorPlacement="above"
          errorMessage="Fleet data unavailable right now."
          retryable
        >
          <cmn-empty-state
            [message]="empty.message"
            [subMessage]="empty.sub"
            (action)="store.reload()"
            empty
            actionLabel="Check again"
            variant="bare"
          />
          @if (view(); as v) {
            <lkd-this-week [week]="v.week" class="mb-cmn-6 block" />

            <div class="flex flex-col gap-cmn-1">
              <p
                class="flex h-10 items-center gap-cmn-3 overflow-hidden whitespace-nowrap rounded-cmn-md border border-border-default bg-surface-card px-cmn-3 text-cmn-sm text-text-primary"
                data-testid="strip"
              >
                <span data-testid="strip-working">{{ v.working.length }} working</span>
                <span class="text-text-secondary" aria-hidden="true">·</span>
                <span data-testid="strip-calls">{{ v.callsShown }} need you</span>
                <span class="flex min-w-0 items-center gap-cmn-3 overflow-hidden" role="list">
                  @for (home of v.homes; track home.id) {
                    <span
                      [title]="
                        home.label +
                        ' ' +
                        home.state +
                        (home.incomplete ? ', incomplete' : '') +
                        (home.seenText ? ', last seen ' + home.seenText : '')
                      "
                      class="flex items-center gap-cmn-1 text-text-secondary"
                      data-testid="strip-home"
                      role="listitem"
                    >
                      <span
                        [class]="dot[home.state]"
                        class="inline-block size-2 shrink-0 rounded-cmn-full"
                        aria-hidden="true"
                      ></span>
                      {{ home.label }}
                      <span class="hidden md:inline">{{ home.state }}</span>
                      <span class="sr-only">{{ home.state }}</span>
                      @if (home.incomplete) {
                        <span class="text-cmn-xs" data-testid="strip-incomplete"
                          ><span class="hidden md:inline">(incomplete)</span
                          ><span class="md:hidden" aria-hidden="true">*</span
                          ><span class="sr-only">incomplete</span></span
                        >
                      }
                    </span>
                  }
                </span>
              </p>
              <p
                class="flex min-h-10 items-start gap-cmn-2 text-cmn-xs text-text-secondary sm:min-h-6"
                data-testid="health"
                role="status"
              >
                <span
                  [class]="v.health.tone === 'ok' ? 'bg-status-success' : 'bg-status-warning'"
                  class="mt-cmn-1 inline-block size-2 shrink-0 rounded-cmn-full"
                  aria-hidden="true"
                ></span>
                {{ v.health.text }}
              </p>
              @if (v.boxDashboard; as box) {
                <p class="text-cmn-xs text-text-secondary">
                  <a
                    [href]="box.href"
                    class="underline underline-offset-2"
                    data-testid="box-dashboard"
                    rel="noopener noreferrer"
                    target="_blank"
                    >{{ box.title }}</a
                  >
                </p>
              }
            </div>

            <div class="mt-cmn-5 flex min-w-0 flex-col gap-cmn-6">
              <lkd-freshness [chips]="v.freshness" />

              <section id="fleet-needs" aria-label="Needs you" class="flex flex-col gap-cmn-3">
                <h2 class="font-headline text-cmn-sm font-semibold text-text-secondary">
                  Needs you
                </h2>
                @if (v.calls.open.length) {
                  <cmn-card padding="none">
                    <ul class="divide-y divide-border-default">
                      @for (ask of v.calls.open; track ask.key) {
                        <li><lkd-ask-row [ask]="ask" /></li>
                      }
                    </ul>
                  </cmn-card>
                } @else {
                  <cmn-card padding="none">
                    <cmn-empty-state
                      [message]="
                        v.unknown ? 'No open questions in the summary.' : 'Nothing waiting on you.'
                      "
                      [subMessage]="
                        v.unknown
                          ? 'The summary may be missing items, so check again shortly.'
                          : 'New questions for you appear here.'
                      "
                      variant="bare"
                    />
                  </cmn-card>
                }
              </section>

              <section id="fleet-now" aria-label="Now" class="flex flex-col gap-cmn-3">
                <h2 class="font-headline text-cmn-sm font-semibold text-text-secondary">Now</h2>
                @if (v.working.length) {
                  <cmn-card padding="none">
                    @for (row of shownNow(v.working); track row.key) {
                      <div
                        class="flex min-h-14 items-center gap-cmn-3 border-b border-border-default px-cmn-4 py-cmn-2 last:border-b-0"
                        data-testid="now-row"
                      >
                        <ng-container *ngTemplateOutlet="nowBody; context: {$implicit: row}" />
                        <ng-container
                          *ngTemplateOutlet="boardButton; context: {$implicit: row.boardUrl}"
                        />
                      </div>
                    }
                  </cmn-card>
                  @if (v.working.length > nowPreview) {
                    <cmn-button
                      (clicked)="showAllNow.set(!showAllNow())"
                      class="self-start"
                      size="sm"
                      variant="secondary"
                    >
                      {{ showAllNow() ? 'Show fewer' : 'Show all ' + v.working.length }}
                    </cmn-button>
                  }
                } @else {
                  <cmn-card padding="none">
                    <cmn-empty-state
                      message="Nothing is running."
                      subMessage="Work in progress appears here."
                      variant="bare"
                    />
                  </cmn-card>
                }
              </section>

              <lkd-queue-runway [runway]="v.runway" />

              <lkd-projects [rows]="v.projects" [unavailable]="v.unavailable" />

              <section id="fleet-next" aria-label="Next" class="flex flex-col gap-cmn-3">
                <h2 class="font-headline text-cmn-sm font-semibold text-text-secondary">Next</h2>
                @if (v.queue; as queue) {
                  <p class="text-cmn-sm text-text-primary" data-testid="queue-line">
                    {{ queue.count }} queued · {{ queue.held }} held{{
                      queue.heldCalls ? ' (' + queue.heldCalls + ')' : ''
                    }}
                    <span class="block text-cmn-xs text-text-secondary">{{ queue.eta }}</span>
                  </p>
                  @if (queue.top.length) {
                    <cmn-card padding="none">
                      <ol>
                        @for (item of queue.top; track item.key) {
                          <li
                            class="flex items-center gap-cmn-3 border-b border-border-default px-cmn-4 py-cmn-2 last:border-b-0"
                            data-testid="queue-row"
                          >
                            <span class="min-w-0 flex-1">
                              <span class="block truncate text-cmn-md text-text-primary">{{
                                item.title
                              }}</span>
                              <span class="block truncate text-cmn-xs text-text-secondary">
                                {{ item.home ?? '' }}{{ item.home ? ' · ' : ''
                                }}{{ item.repo ?? 'no project' }}
                              </span>
                            </span>
                            @if (item.blocked) {
                              <span class="shrink-0 text-cmn-xs text-text-secondary"
                                >waiting on another task</span
                              >
                            }
                            <ng-container
                              *ngTemplateOutlet="boardButton; context: {$implicit: item.boardUrl}"
                            />
                          </li>
                        }
                      </ol>
                    </cmn-card>
                  }
                } @else if (v.next.total) {
                  <p class="text-cmn-xs text-text-secondary" data-testid="unavailable">
                    {{ v.unavailable }}
                  </p>
                  <cmn-card padding="none">
                    @for (group of shownNext(v.next.groups); track group.label) {
                      <div class="border-b border-border-default last:border-b-0">
                        <h3 class="px-cmn-4 pt-cmn-2 text-cmn-xs font-semibold text-text-secondary">
                          {{ group.label }}
                        </h3>
                        <ul>
                          @for (item of group.items; track item.key) {
                            <li class="flex items-center gap-cmn-3 px-cmn-4 py-cmn-2">
                              <span class="min-w-0 flex-1 truncate text-cmn-md text-text-primary">{{
                                item.title
                              }}</span>
                              @if (item.home) {
                                <span class="shrink-0 text-cmn-xs text-text-secondary">{{
                                  item.home
                                }}</span>
                              }
                              <ng-container
                                *ngTemplateOutlet="boardButton; context: {$implicit: item.boardUrl}"
                              />
                            </li>
                          }
                        </ul>
                      </div>
                    }
                  </cmn-card>
                  @if (v.next.total > nextPreview) {
                    <cmn-button
                      (clicked)="showAllNext.set(!showAllNext())"
                      class="self-start"
                      size="sm"
                      variant="secondary"
                    >
                      {{ showAllNext() ? 'Show fewer' : 'Show all ' + v.next.total }}
                    </cmn-button>
                  }
                } @else {
                  <p class="text-cmn-xs text-text-secondary" data-testid="unavailable">
                    {{ v.unavailable }}
                  </p>
                  <cmn-card padding="none">
                    <cmn-empty-state
                      message="Nothing is queued next."
                      subMessage="Work waiting to start appears here."
                      variant="bare"
                    />
                  </cmn-card>
                }
              </section>

              <section id="fleet-delivered" aria-label="Delivered" class="flex flex-col gap-cmn-3">
                <h2 class="font-headline text-cmn-sm font-semibold text-text-secondary">
                  Delivered
                </h2>
                @if (v.delivered.length) {
                  <cmn-card padding="none">
                    @for (row of shownDelivered(v.delivered); track row.key) {
                      @if (row.href; as href) {
                        <a
                          [href]="href"
                          class="flex min-h-14 items-center gap-cmn-3 border-b border-border-default px-cmn-4 py-cmn-2 last:border-b-0 hover:bg-surface-hover"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ng-container
                            *ngTemplateOutlet="deliveredBody; context: {$implicit: row}"
                          />
                        </a>
                      } @else {
                        <div
                          class="flex min-h-14 items-center gap-cmn-3 border-b border-border-default px-cmn-4 py-cmn-2 opacity-60 last:border-b-0"
                          data-testid="landed-no-link"
                        >
                          <ng-container
                            *ngTemplateOutlet="deliveredBody; context: {$implicit: row}"
                          />
                        </div>
                      }
                    }
                  </cmn-card>
                  @if (v.delivered.length > deliveredPreview) {
                    <cmn-button
                      (clicked)="showAllDelivered.set(!showAllDelivered())"
                      class="self-start"
                      size="sm"
                      variant="secondary"
                    >
                      {{ showAllDelivered() ? 'Show fewer' : 'Show all ' + v.delivered.length }}
                    </cmn-button>
                  }
                } @else {
                  <cmn-card padding="none">
                    <cmn-empty-state
                      message="Nothing has landed yet."
                      subMessage="Finished work appears here."
                      variant="bare"
                    />
                  </cmn-card>
                }
              </section>

              <lkd-decisions-delivered
                [decisions]="v.decisionsDelivered"
                [unavailable]="v.unavailable"
              />

              <lkd-screens />

              <lkd-taken />

              @if (v.items; as items) {
                <section id="fleet-items" aria-label="Open items" class="flex flex-col gap-cmn-3">
                  <cmn-disclosure-row
                    [open]="true"
                    [sublabel]="
                      (items.groups && !items.unread.length ? itemsListed(items.groups) : '-') + ''
                    "
                    label="Open items"
                  >
                    <div class="flex flex-col gap-cmn-3 pb-cmn-2">
                      @for (line of items.unread; track line) {
                        <p class="text-cmn-xs text-text-secondary" data-testid="item-source-unread">
                          {{ line }}
                        </p>
                      }
                      @for (group of items.groups ?? []; track group.owner) {
                        <div class="flex flex-col gap-cmn-1" data-testid="item-group">
                          <h3 class="text-cmn-xs font-semibold text-text-secondary">
                            {{ group.label }}
                          </h3>
                          <ul class="flex flex-col gap-cmn-1">
                            @for (item of group.items; track item.key) {
                              <li
                                class="min-w-0 text-cmn-sm text-text-primary"
                                data-testid="item-row"
                              >
                                @if (item.href) {
                                  <a
                                    [href]="item.href"
                                    class="break-words underline"
                                    rel="noopener noreferrer"
                                    target="_blank"
                                    >{{ item.title }}</a
                                  >
                                } @else {
                                  <span class="break-words">{{ item.title }}</span>
                                }
                                @if (itemMeta(item); as meta) {
                                  <span class="block text-cmn-xs text-text-secondary">
                                    {{ meta }}
                                  </span>
                                }
                              </li>
                            }
                          </ul>
                        </div>
                      } @empty {
                        @if (items.groups && !items.unread.length) {
                          <p class="text-cmn-sm text-text-secondary">No open items.</p>
                        }
                      }
                    </div>
                  </cmn-disclosure-row>
                </section>
              }

              @if (v.stalled || v.stalledUnread.length) {
                <section id="fleet-stalled" aria-label="Stalled" class="flex flex-col gap-cmn-3">
                  <cmn-disclosure-row
                    [open]="true"
                    [sublabel]="
                      (v.stalledUnread.length ? '-' : stalledListed(v.stalled ?? [])) + ''
                    "
                    label="Stalled"
                  >
                    <div class="flex flex-col gap-cmn-3 pb-cmn-2">
                      @for (line of v.stalledUnread; track line) {
                        <p
                          class="text-cmn-xs text-text-secondary"
                          data-testid="stalled-source-unread"
                        >
                          {{ line }}
                        </p>
                      }
                      @for (group of v.stalled ?? []; track group.owner) {
                        <div class="flex flex-col gap-cmn-1" data-testid="stalled-group">
                          <h3 class="text-cmn-xs font-semibold text-text-secondary">
                            {{ group.label }}
                          </h3>
                          <ul class="flex flex-col gap-cmn-1">
                            @for (item of group.items; track item.key) {
                              <li
                                class="min-w-0 text-cmn-sm text-text-primary"
                                data-testid="stalled-row"
                              >
                                @if (item.href) {
                                  <a
                                    [href]="item.href"
                                    class="break-words underline"
                                    rel="noopener noreferrer"
                                    target="_blank"
                                    >{{ item.title }}</a
                                  >
                                } @else {
                                  <span class="break-words">{{ item.title }}</span>
                                }
                                @if (item.meta) {
                                  <span class="text-text-secondary">· {{ item.meta }}</span>
                                }
                                @if (item.how) {
                                  <span class="block text-cmn-xs text-text-secondary">
                                    {{ item.how }}
                                  </span>
                                }
                              </li>
                            }
                          </ul>
                        </div>
                      }
                    </div>
                  </cmn-disclosure-row>
                </section>
              }

              <section id="fleet-later" aria-label="Parked" class="flex flex-col gap-cmn-3">
                <cmn-disclosure-row
                  [open]="false"
                  [sublabel]="(v.parked ? parkedCount(v.parked) : v.later.total) + ''"
                  label="Parked"
                >
                  <div class="flex flex-col gap-cmn-3 pb-cmn-2">
                    @if (v.parked; as parked) {
                      @for (group of parked; track group.owner) {
                        <div class="flex flex-col gap-cmn-1" data-testid="parked-group">
                          <h3 class="text-cmn-xs font-semibold text-text-secondary">
                            {{ group.label }}
                          </h3>
                          <ul class="flex flex-col gap-cmn-1">
                            @for (item of group.items; track item.key) {
                              <li class="text-cmn-sm text-text-primary">
                                {{ item.title }}
                                @if (item.meta) {
                                  <span class="text-text-secondary">· {{ item.meta }}</span>
                                }
                                @if (item.note) {
                                  <span class="block text-cmn-xs text-text-secondary">
                                    {{ item.note }}
                                  </span>
                                }
                              </li>
                            }
                          </ul>
                        </div>
                      } @empty {
                        <cmn-card padding="none">
                          <cmn-empty-state
                            message="Nothing is parked."
                            subMessage="Held work appears here."
                            variant="bare"
                          />
                        </cmn-card>
                      }
                    } @else {
                      @for (group of v.later.groups; track group.label) {
                        <div class="flex flex-col gap-cmn-1">
                          <h3 class="text-cmn-xs font-semibold text-text-secondary">
                            {{ group.label }}
                          </h3>
                          <ul class="flex flex-col gap-cmn-1">
                            @for (item of group.items; track item.key) {
                              <li class="text-cmn-sm text-text-primary">
                                {{ item.title }}
                                @if (item.meta) {
                                  <span class="text-text-secondary">· {{ item.meta }}</span>
                                }
                                @if (item.note) {
                                  <span class="block text-cmn-xs text-text-secondary">
                                    {{ item.note }}
                                  </span>
                                }
                              </li>
                            }
                          </ul>
                        </div>
                      } @empty {
                        <cmn-card padding="none">
                          <cmn-empty-state
                            message="Nothing is parked."
                            subMessage="Held work appears here."
                            variant="bare"
                          />
                        </cmn-card>
                      }
                      @if (v.later.total > laterListed(v)) {
                        <p class="text-cmn-xs text-text-secondary">
                          And {{ v.later.total - laterListed(v) }} more not listed here.
                        </p>
                      }
                    }
                  </div>
                </cmn-disclosure-row>
              </section>

              <lkd-pipeline [pipeline]="v.pipeline" [unavailable]="v.pipelineUnavailable" />

              <lkd-scheduled [scheduled]="v.scheduled" [unavailable]="v.scheduledUnavailable" />

              <lkd-journal />

              <lkd-intake [intake]="v.intake" [unavailable]="v.unavailable" />

              <lkd-how-it-works [links]="v.howItWorks" [unavailable]="v.unavailable" />
            </div>
          }
        </cmn-async-state>
      }

      <!--
        The Pace and allowance cards are the overview template's rail: secondary readings beside
        the feed from xl up, stacked under it below that. They read their own endpoints, so they
        sit outside the feed's state component, and the rail order is the one the phone already
        had. The route scan takes a named exception for this page at 1280
        (first-viewport-column-overflow, see e2e/routes/routes.spec.ts): the template's rail is a
        320px column beside the WHOLE page body, so on a landing of several screens it ends a
        fifth of the way down — the shape is the template's to fix (lifekit-common#292).
      -->
      <lkd-pace-rail cmnPageRail />
      <lkd-quota-card cmnPageRail size="compact" />
    </cmn-page>

    <ng-template #nowBody let-row>
      <span class="min-w-0 flex-1">
        <span class="block truncate text-cmn-md text-text-primary">{{ row.title }}</span>
        <span class="block truncate text-cmn-xs text-text-secondary">
          {{ row.home ?? '' }}{{ row.home && row.project ? ' · ' : '' }}{{ row.project ?? '' }}
        </span>
      </span>
      <span class="shrink-0 text-right text-cmn-xs text-text-secondary">
        <span class="block">{{ row.phase }}</span>
        @if (row.age) {
          <span class="block">{{ row.age }}</span>
        }
      </span>
    </ng-template>

    <ng-template #boardButton let-board>
      @if (board) {
        <cmn-button
          [attr.title]="board"
          (clicked)="openBoard(board)"
          data-testid="open-board"
          icon="ExternalLink"
          iconPosition="suffix"
          size="sm"
          variant="secondary"
        >
          Open board
        </cmn-button>
      }
    </ng-template>

    <ng-template #deliveredBody let-row>
      <span class="min-w-0 flex-1">
        <span class="block truncate text-cmn-md text-text-primary">{{ row.title }}</span>
        @if (row.meta) {
          <span class="block truncate text-cmn-xs text-text-secondary">{{ row.meta }}</span>
        }
      </span>
      @if (row.date) {
        <span class="shrink-0 text-cmn-xs text-text-secondary">{{ row.date }}</span>
      }
    </ng-template>
  `,
})
export class FleetPageComponent {
  private readonly health = inject(HealthService);
  private readonly quota = inject(QuotaService);

  protected readonly store = inject(FleetStore);
  protected readonly load = this.store.load;
  protected readonly dot = HOME_DOT;
  protected readonly empty = {
    message: 'No fleet data yet',
    sub: 'The fleet publisher has not written its summary.',
  };
  protected readonly nowPreview = NOW_PREVIEW;
  protected readonly nextPreview = NEXT_PREVIEW;
  protected readonly deliveredPreview = DELIVERED_PREVIEW;
  protected readonly showAllNow = signal(false);
  protected readonly showAllNext = signal(false);
  protected readonly showAllDelivered = signal(false);

  protected readonly view = computed(() => {
    const load: FleetLoad = this.load();
    if (load.kind !== 'ok') {
      return null;
    }
    const {summary, nowEpoch, offline} = load;
    const page = summary.status_page;
    const asks = asksOf(summary);
    const calls = callsOf(asks);
    // An incomplete feed may be missing calls, so a derived 0 is unknown; a positive count stands.
    const unknown = mayMissItems(summary) && calls.open.length === 0;
    return {
      // This week (the life-side scoreboard) leads the page; the fleet sections follow it.
      week: thisWeekOf(summary),
      calls,
      unknown,
      callsShown: unknown ? '-' : String(calls.open.length),
      working: workingOf(summary, nowEpoch),
      next: nextOf(summary),
      delivered: deliveredOf(landedOf(summary)),
      later: laterOf(summary),
      homes: homesOf(summary, nowEpoch),
      health: healthOf(summary, nowEpoch, offline, stalledCount(summary, stalledKeys(page))),
      // The header's link to the Grafana box dashboard (host and quota series); absent: no link.
      boxDashboard: boxDashboardOf(page),
      // The living status page's sections; each is null when its part was not published.
      freshness: freshnessOf(summary, nowEpoch),
      // The weekly quota against the open queue (the publisher's queue_runway block).
      runway: queueRunwayOf(summary, nowEpoch),
      projects: projectsOf(page),
      queue: queueOf(summary),
      parked: parkedOf(summary),
      stalled: stalledOf(page, nowEpoch),
      stalledUnread: stalledUnreadOf(page),
      items: itemsOf(page, nowEpoch),
      pipeline: pipelineOf(page),
      pipelineUnavailable: pipelineUnavailable(page),
      scheduled: scheduledOf(summary, nowEpoch),
      scheduledUnavailable: scheduledUnavailable(summary),
      intake: intakeOf(page),
      decisionsDelivered: deliveredDecisionsOf(page),
      howItWorks: howItWorksOf(page),
      unavailable: unavailableText(page),
    };
  });

  constructor() {
    // The Note action lives in the shell's top bar (route data), not in the page.
    const note = inject(NoteDialogService);
    inject(CmnPageActionsService)
      .on('note')
      .pipe(takeUntilDestroyed())
      .subscribe(() => note.open());
  }

  /** Pull to refresh: the feed and the rail's two readings, settled once all have landed. */
  protected readonly reload = (): Promise<void> =>
    Promise.all([this.store.reload(), this.health.reload(), this.quota.reload()]).then(
      () => undefined
    );

  protected openBoard(url: string): void {
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  protected shownNow<T>(rows: T[]): T[] {
    return this.showAllNow() ? rows : rows.slice(0, NOW_PREVIEW);
  }

  protected shownNext(groups: NextGroup[]): NextGroup[] {
    return this.showAllNext() ? groups : previewOf(groups, NEXT_PREVIEW);
  }

  protected shownDelivered<T>(rows: T[]): T[] {
    return this.showAllDelivered() ? rows : rows.slice(0, DELIVERED_PREVIEW);
  }

  protected parkedCount(groups: ParkedGroup[]): number {
    return groups.reduce((n, g) => n + g.items.length, 0);
  }

  protected itemsListed(groups: ItemGroup[]): number {
    return groups.reduce((n, g) => n + g.items.length, 0);
  }

  protected itemMeta(item: ItemRow): string | null {
    return [item.store, item.stage, item.since].filter(Boolean).join(' · ') || null;
  }

  protected stalledListed(groups: StalledGroup[]): number {
    return groups.reduce((n, g) => n + g.items.length, 0);
  }

  protected laterListed(v: {later: {groups: {items: unknown[]}[]}}): number {
    return v.later.groups.reduce((n, g) => n + g.items.length, 0);
  }
}
