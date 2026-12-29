import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {
  catchError,
  EMPTY,
  map,
  merge,
  type Observable,
  of,
  scan,
  startWith,
  switchMap,
  timer,
} from 'rxjs';

import {isTakenPayload, type TakenPayload} from './taken.model';

/** The publisher writes this feed with the summary; a one-minute poll is plenty for a pull list. */
export const TAKEN_POLL_MS = 60_000;

export type TakenLoad =
  | {kind: 'loading'}
  // `failed`: the last refresh was unusable, so `payload` is the last good one.
  | {kind: 'ok'; payload: TakenPayload; offline: boolean; failed: boolean}
  | {kind: 'error'; offline: boolean};

const LOADING: TakenLoad = {kind: 'loading'};

type Reply = {payload: TakenPayload} | {status: number};

function reduce(prev: TakenLoad, reply: Reply): TakenLoad {
  if ('payload' in reply) {
    return {kind: 'ok', payload: reply.payload, offline: false, failed: false};
  }
  const offline = reply.status === 0;
  return prev.kind === 'ok' ? {...prev, offline, failed: !offline} : {kind: 'error', offline};
}

// GET /api/fleet/taken, the pull feed of what the fleet did under a standing ruling. Nothing here
// pushes: the list is read when the owner looks.
@Injectable({providedIn: 'root'})
export class TakenService {
  private readonly http = inject(HttpClient);

  /** Polls the feed; `refresh` fetches at once (a retry). */
  public poll(refresh: Observable<void> = EMPTY): Observable<TakenLoad> {
    return merge(timer(0, TAKEN_POLL_MS), refresh).pipe(
      switchMap(() =>
        this.http.get<TakenPayload>('/api/fleet/taken', {cache: 'no-store'}).pipe(
          map((payload): Reply => (isTakenPayload(payload) ? {payload} : {status: -1})),
          catchError((err: unknown) =>
            of<Reply>({status: err instanceof HttpErrorResponse ? err.status : 0})
          )
        )
      ),
      scan(reduce, LOADING),
      startWith(LOADING)
    );
  }
}
