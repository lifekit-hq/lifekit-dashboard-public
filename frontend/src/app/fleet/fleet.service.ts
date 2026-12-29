import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {catchError, EMPTY, map, merge, type Observable, of, scan, switchMap, timer} from 'rxjs';

import {type FleetSummary} from './fleet.model';

export const POLL_MS = 30_000;
const NOT_FOUND = 404;
const MS_PER_SECOND = 1000;

export type FleetLoad =
  | {kind: 'loading'}
  // `failed`: the last refresh was unusable, so `summary` is the last good one.
  | {kind: 'ok'; summary: FleetSummary; offline: boolean; failed: boolean; nowEpoch: number}
  // 404: the publisher has not written the file yet; anything else: unusable.
  | {kind: 'missing'}
  // `offline`: no summary has been read and the request never reached the backend.
  | {kind: 'error'; offline: boolean};

const LOADING: FleetLoad = {kind: 'loading'};

type FleetReply = {summary: FleetSummary} | {status: number};

function reduceLoad(prev: FleetLoad, reply: FleetReply, nowEpoch: number): FleetLoad {
  if ('summary' in reply) {
    return {kind: 'ok', summary: reply.summary, offline: false, failed: false, nowEpoch};
  }
  if (reply.status === NOT_FOUND) {
    return {kind: 'missing'};
  }
  if (reply.status === 0) {
    // Offline or the backend is down: keep the last summary, flagged.
    return prev.kind === 'ok' ? {...prev, offline: true, nowEpoch} : {kind: 'error', offline: true};
  }
  return prev.kind === 'ok'
    ? {...prev, offline: false, failed: true, nowEpoch}
    : {kind: 'error', offline: false};
}

// GET /api/fleet, the fleet publisher's home summary passed through by the backend.
@Injectable({providedIn: 'root'})
export class FleetService {
  private readonly http = inject(HttpClient);

  /**
   * Polls the summary; each emission is the page state after one more fetch. `refresh` fetches
   * at once (the state component's Retry) without waiting for the next tick.
   */
  public poll(refresh: Observable<void> = EMPTY): Observable<FleetLoad> {
    return merge(timer(0, POLL_MS), refresh).pipe(
      switchMap(() =>
        this.http.get<FleetSummary>('/api/fleet', {cache: 'no-store'}).pipe(
          map((summary): FleetReply => ({summary})),
          catchError((err: unknown) =>
            of<FleetReply>({status: err instanceof HttpErrorResponse ? err.status : 0})
          )
        )
      ),
      scan((prev, reply) => reduceLoad(prev, reply, Date.now() / MS_PER_SECOND), LOADING)
    );
  }
}
