import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {Router} from '@angular/router';
import {
  AsyncStateComponent,
  CardComponent,
  EmptyStateComponent,
  PageComponent,
  SkeletonComponent,
} from '@lifekit-hq/ui';

import {FleetStore} from '../fleet/fleet.store';
import {TakenSectionComponent} from '../taken/taken-section.component';
import {AskRowComponent} from './ask-row.component';
import {DecisionMeasuresComponent} from './decision-measures.component';
import {decisionMeasuresOf} from './decision-measures.model';

// The open questions waiting on the captain, one row each; a row opens the call's own page,
// /decisions/<home>/<id>. Below them sit the week's measures strip (decision
// 0017: calls that reached the owner, picks of the recommendation, reversals), kept under the list
// so the queue stays on a phone's first screen, and then the Taken-for-you feed as the "done
// without you" register.
@Component({
  selector: 'lkd-decisions-page',
  imports: [
    AskRowComponent,
    AsyncStateComponent,
    CardComponent,
    DecisionMeasuresComponent,
    EmptyStateComponent,
    PageComponent,
    SkeletonComponent,
    TakenSectionComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <cmn-page [reload]="store.reload" kind="list">
      @if (store.status() === 'loading') {
        <cmn-skeleton shape="list" />
      } @else {
        <cmn-async-state
          [status]="store.knownStatus(store.asks().length === 0)"
          [isEmpty]="store.asks().length === 0"
          [offline]="store.offline()"
          [lastSynced]="store.lastSynced()"
          [emptyMessage]="empty.message"
          [emptySubMessage]="empty.sub"
          (retry)="store.reload()"
          errorPlacement="above"
          errorMessage="Decisions are unavailable right now."
          emptyIcon="Inbox"
          retryable
        >
          <cmn-card padding="none">
            <ul class="divide-y divide-border-default">
              @for (ask of store.asks(); track ask.key) {
                <li><lkd-ask-row [ask]="ask" /></li>
              }
            </ul>
          </cmn-card>
          <cmn-empty-state
            [message]="empty.message"
            [subMessage]="empty.sub"
            (action)="router.navigateByUrl('/fleet')"
            empty
            actionLabel="See what is running"
            icon="Inbox"
            variant="bare"
          />
        </cmn-async-state>
        @if (measures(); as view) {
          <lkd-decision-measures [measures]="view" />
        }
        <lkd-taken heading="Done without you" />
      }
    </cmn-page>
  `,
})
export class DecisionsPageComponent {
  protected readonly store = inject(FleetStore);
  protected readonly router = inject(Router);
  /** The measures of the summary being shown; null until a summary has been read. */
  protected readonly measures = computed(() => {
    const load = this.store.load();
    return load.kind === 'ok' ? decisionMeasuresOf(load.summary) : null;
  });
  protected readonly empty = {
    message: 'Nothing waiting on you',
    sub: 'New questions show up here as the fleet raises them.',
  };
}
