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

import {isScreensPayload, type ScreenChange, type ScreensPayload} from './screens.model';

/** The publisher writes this feed with the summary; a one-minute poll is plenty for a pull list. */
export const SCREENS_POLL_MS = 60_000;

export type ScreensLoad =
  | {kind: 'loading'}
  // `failed`: the last refresh was unusable, so `payload` is the last good one.
  | {kind: 'ok'; payload: ScreensPayload; offline: boolean; failed: boolean}
  | {kind: 'error'; offline: boolean};

const LOADING: ScreensLoad = {kind: 'loading'};

type Reply = {payload: ScreensPayload} | {status: number};

function reduce(prev: ScreensLoad, reply: Reply): ScreensLoad {
  if ('payload' in reply) {
    return {kind: 'ok', payload: reply.payload, offline: false, failed: false};
  }
  const offline = reply.status === 0;
  return prev.kind === 'ok' ? {...prev, offline, failed: !offline} : {kind: 'error', offline};
}

// GET /api/fleet/screens, the pull feed of screen changes. Nothing here pushes: the list is read
// when the owner looks.
@Injectable({providedIn: 'root'})
export class ScreensService {
  private readonly http = inject(HttpClient);

  public static key(item: Pick<ScreenChange, 'home_id' | 'id'>): string {
    return `${item.home_id}/${item.id}`;
  }

  /** Polls the feed; `refresh` fetches at once (the state component's Retry). */
  public poll(refresh: Observable<void> = EMPTY): Observable<ScreensLoad> {
    return merge(timer(0, SCREENS_POLL_MS), refresh).pipe(
      switchMap(() =>
        this.http.get<ScreensPayload>('/api/fleet/screens', {cache: 'no-store'}).pipe(
          map((payload): Reply => (isScreensPayload(payload) ? {payload} : {status: -1})),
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
