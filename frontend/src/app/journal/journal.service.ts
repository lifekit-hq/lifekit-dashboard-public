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

import {isJournalPayload, type JournalPayload} from './journal.model';

/** One row lands a day; a ten-minute poll is plenty. */
export const JOURNAL_POLL_MS = 600_000;

export type JournalLoad =
  | {kind: 'loading'}
  // `failed`: the last refresh was unusable, so `payload` is the last good one.
  | {kind: 'ok'; payload: JournalPayload; offline: boolean; failed: boolean}
  | {kind: 'error'; offline: boolean};

const LOADING: JournalLoad = {kind: 'loading'};

type Reply = {payload: JournalPayload} | {status: number};

function reduce(prev: JournalLoad, reply: Reply): JournalLoad {
  if ('payload' in reply) {
    return {kind: 'ok', payload: reply.payload, offline: false, failed: false};
  }
  const offline = reply.status === 0;
  return prev.kind === 'ok' ? {...prev, offline, failed: !offline} : {kind: 'error', offline};
}

// GET /api/fleet/journal: the publisher's daily activity journal and the latest retro board's link.
// Read only; a failed read keeps the last good one and says so.
@Injectable({providedIn: 'root'})
export class JournalService {
  private readonly http = inject(HttpClient);

  /** Polls the journal; `refresh` fetches at once (a retry). */
  public poll(refresh: Observable<void> = EMPTY): Observable<JournalLoad> {
    return merge(timer(0, JOURNAL_POLL_MS), refresh).pipe(
      switchMap(() =>
        this.http.get<JournalPayload>('/api/fleet/journal', {cache: 'no-store'}).pipe(
          map((payload): Reply => (isJournalPayload(payload) ? {payload} : {status: -1})),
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
