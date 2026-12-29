import {computed, inject, Injectable, type Signal} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {type AsyncStateStatus} from '@lifekit-hq/ui';
import {firstValueFrom, Subject, tap} from 'rxjs';

import {asksOf, type AskView, mayMissItems} from './fleet.model';
import {type FleetLoad, FleetService} from './fleet.service';
import {badgeCount} from './landing.model';

const MS_PER_SECOND = 1000;

// The one polled fleet summary, shared by the Fleet page, the Decisions pages and the nav badge.
@Injectable({providedIn: 'root'})
export class FleetStore {
  private readonly refresh$ = new Subject<void>();
  // Emits each time a fetch has landed in `load`, so a reload can say when it is done.
  private readonly settled$ = new Subject<void>();

  public readonly load: Signal<FleetLoad> = toSignal<FleetLoad, FleetLoad>(
    inject(FleetService)
      .poll(this.refresh$)
      .pipe(tap(() => this.settled$.next())),
    {initialValue: {kind: 'loading'}}
  );

  /** The real questions waiting on the captain; empty until a summary has been read. */
  public readonly asks: Signal<AskView[]> = computed(() => {
    const load = this.load();
    return load.kind === 'ok' ? asksOf(load.summary) : [];
  });

  /**
   * The number on the Calls badge: every open call, any day.
   * 0 (no badge) until a summary has been read.
   */
  public readonly badge: Signal<number> = computed(() => {
    const load = this.load();
    return load.kind === 'ok' ? badgeCount(this.asks()) : 0;
  });

  // The inputs of `cmn-async-state`. A 404 (nothing published yet) is a successful, empty load;
  // anything unreadable is an error, never empty, and after a good load it leaves the last
  // summary in place for the page to show under the error.
  public readonly status: Signal<AsyncStateStatus> = computed(() => {
    const load = this.load();
    if (load.kind === 'loading') {
      return 'loading';
    }
    return load.kind === 'error' || (load.kind === 'ok' && load.failed) ? 'error' : 'success';
  });
  public readonly offline: Signal<boolean> = computed(() => {
    const load = this.load();
    return (load.kind === 'ok' || load.kind === 'error') && load.offline;
  });
  /** When the summary being shown was generated, in epoch milliseconds. */
  public readonly lastSynced: Signal<number | null> = computed(() => {
    const load = this.load();
    return load.kind === 'ok' ? load.summary.generated_epoch * MS_PER_SECOND : null;
  });

  /**
   * Like `status`, for pages that say "nothing" when `isEmpty`: that is believable only from a
   * complete summary (for `home`, any home when omitted); no summary yet or a partial one is an
   * error, never empty. A non-empty list stands whatever the summary's completeness.
   */
  public knownStatus(isEmpty: boolean, home?: string | null): AsyncStateStatus {
    const status = this.status();
    if (status !== 'success' || !isEmpty) {
      return status;
    }
    const load = this.load();
    return load.kind === 'ok' && !mayMissItems(load.summary, home) ? status : 'error';
  }

  /**
   * Fetches the summary now (Retry, pull to refresh) and resolves once it has landed, which is
   * how the pull's indicator knows when to leave. An arrow so a page can hand it over as is.
   */
  public readonly reload = (): Promise<void> => {
    const landed = firstValueFrom(this.settled$, {defaultValue: undefined}).then(() => undefined);
    this.refresh$.next();
    return landed;
  };
}
