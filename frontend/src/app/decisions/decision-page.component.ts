import {ChangeDetectionStrategy, Component, computed, inject, input} from '@angular/core';
import {Router} from '@angular/router';
import {
  AsyncStateComponent,
  EmptyStateComponent,
  PageComponent,
  SkeletonComponent,
} from '@lifekit-hq/ui';

import {itemKey} from '../fleet/fleet.model';
import {FleetStore} from '../fleet/fleet.store';
import {AskCardComponent} from './ask-card.component';

// /decisions/<home>/<id> (or /decisions/<id> for an item without a home): one ask in the detail template's 720px column. A decision that is not in the summary (answered, or
// an old link) says so and offers the open calls instead of showing a blank page.
@Component({
  selector: 'lkd-decision-page',
  imports: [
    AskCardComponent,
    AsyncStateComponent,
    EmptyStateComponent,
    PageComponent,
    SkeletonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <cmn-page kind="detail">
      @if (store.status() === 'loading') {
        <cmn-skeleton shape="detail" />
      } @else {
        <cmn-async-state
          [status]="store.knownStatus(!ask(), home())"
          [isEmpty]="!ask()"
          [offline]="store.offline()"
          [lastSynced]="store.lastSynced()"
          [emptyMessage]="empty.message"
          [emptySubMessage]="empty.sub"
          (retry)="store.reload()"
          errorPlacement="above"
          errorMessage="This decision is unavailable right now."
          emptyIcon="Inbox"
          retryable
        >
          @if (ask(); as ask) {
            <lkd-ask-card [ask]="ask" [level]="2" />
          }
          <cmn-empty-state
            [message]="empty.message"
            [subMessage]="empty.sub"
            (action)="router.navigateByUrl('/decisions')"
            empty
            actionLabel="See open calls"
            icon="Inbox"
            variant="bare"
          />
        </cmn-async-state>
      }
    </cmn-page>
  `,
})
export class DecisionPageComponent {
  /** The :home and :id route params, bound by withComponentInputBinding. */
  public readonly home = input<string | undefined>();
  public readonly id = input('');

  protected readonly store = inject(FleetStore);
  protected readonly router = inject(Router);
  protected readonly empty = {
    message: 'This decision is not open any more',
    sub: 'It was answered, or the link is old.',
  };
  protected readonly ask = computed(() => {
    const key = itemKey(this.home(), this.id());
    return this.store.asks().find(a => a.key === key) ?? null;
  });
}
