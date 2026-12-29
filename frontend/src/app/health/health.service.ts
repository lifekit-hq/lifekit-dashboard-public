import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {
  catchError,
  firstValueFrom,
  map,
  merge,
  type Observable,
  of,
  scan,
  startWith,
  Subject,
  switchMap,
  tap,
  timer,
} from 'rxjs';

import {HISTORY_DAYS, type MetricsPayload, type MetricsRow} from './health.model';

/** History moves a few times an hour at most; a slow poll keeps the in-progress day fresh. */
export const METRICS_POLL_MS = 300_000;

export type MetricsLoad =
  | {kind: 'loading'}
  // `failed`: the last refresh was unusable, so `rows` are the last good ones.
  | {kind: 'ok'; rows: MetricsRow[]; offline: boolean; failed: boolean}
  | {kind: 'error'; offline: boolean};

const LOADING: MetricsLoad = {kind: 'loading'};

type Reply = {rows: MetricsRow[]} | {status: number};

function reduce(prev: MetricsLoad, reply: Reply): MetricsLoad {
  if ('rows' in reply) {
    return {kind: 'ok', rows: reply.rows, offline: false, failed: false};
  }
  const offline = reply.status === 0;
  return prev.kind === 'ok' ? {...prev, offline, failed: !offline} : {kind: 'error', offline};
}

// GET /api/fleet/metrics: the daily fleet numbers, one row per (date, home).
@Injectable({providedIn: 'root'})
export class HealthService {
  private readonly http = inject(HttpClient);
  private readonly refresh$ = new Subject<void>();
  // Emits each time a fetch has landed, so a reload can say when it is done.
  private readonly settled$ = new Subject<void>();

  /** Polls the rows; every reader refreshes at once on `reload`. */
  public poll(): Observable<MetricsLoad> {
    return merge(timer(0, METRICS_POLL_MS), this.refresh$).pipe(
      switchMap(() =>
        this.http
          .get<MetricsPayload>('/api/fleet/metrics', {
            params: {days: HISTORY_DAYS},
            cache: 'no-store',
          })
          .pipe(
            map((payload): Reply => ({rows: Array.isArray(payload.rows) ? payload.rows : []})),
            catchError((err: unknown) =>
              of<Reply>({status: err instanceof HttpErrorResponse ? err.status : 0})
            )
          )
      ),
      scan(reduce, LOADING),
      tap(() => this.settled$.next()),
      startWith(LOADING)
    );
  }

  /** Fetches the rows now (Retry, pull to refresh); resolves once they have landed. */
  public readonly reload = (): Promise<void> => {
    const landed = firstValueFrom(this.settled$, {defaultValue: undefined}).then(() => undefined);
    this.refresh$.next();
    return landed;
  };
}
