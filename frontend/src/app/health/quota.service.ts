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

import type {QuotaPayload} from './quota.model';

/** The gauge writes every five minutes and the history hourly; a five-minute poll is enough. */
export const QUOTA_POLL_MS = 300_000;

/** This week's burn-down, last week's and the weeks before it that the unused-at-reset bars draw (the Pace history length). */
export const QUOTA_DAYS = 36;

export type QuotaLoad =
  | {kind: 'loading'}
  // `failed`: the last refresh was unusable, so `payload` is the last good one.
  | {kind: 'ok'; payload: QuotaPayload; offline: boolean; failed: boolean}
  | {kind: 'error'; offline: boolean};

const LOADING: QuotaLoad = {kind: 'loading'};

type Reply = {payload: QuotaPayload} | {status: number};

function usable(payload: unknown): payload is QuotaPayload {
  const p = payload as Partial<QuotaPayload> | null;
  return !!p && typeof p === 'object' && Array.isArray(p.rows) && typeof p.status === 'string';
}

function reduce(prev: QuotaLoad, reply: Reply): QuotaLoad {
  if ('payload' in reply) {
    return {kind: 'ok', payload: reply.payload, offline: false, failed: false};
  }
  const offline = reply.status === 0;
  return prev.kind === 'ok' ? {...prev, offline, failed: !offline} : {kind: 'error', offline};
}

// GET /api/fleet/quota: hourly weekly-allowance samples per account slot and the gauge's snapshot.
@Injectable({providedIn: 'root'})
export class QuotaService {
  private readonly http = inject(HttpClient);
  private readonly refresh$ = new Subject<void>();
  // Emits each time a fetch has landed, so a reload can say when it is done.
  private readonly settled$ = new Subject<void>();

  /** Polls the payload; every reader refreshes at once on `reload`. */
  public poll(): Observable<QuotaLoad> {
    return merge(timer(0, QUOTA_POLL_MS), this.refresh$).pipe(
      switchMap(() =>
        this.http
          .get<QuotaPayload>('/api/fleet/quota', {params: {days: QUOTA_DAYS}, cache: 'no-store'})
          .pipe(
            map((payload): Reply => (usable(payload) ? {payload} : {status: -1})),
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

  /** Fetches the payload now (pull to refresh); resolves once it has landed. */
  public readonly reload = (): Promise<void> => {
    const landed = firstValueFrom(this.settled$, {defaultValue: undefined}).then(() => undefined);
    this.refresh$.next();
    return landed;
  };
}
