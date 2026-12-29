import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {catchError, map, type Observable, of} from 'rxjs';

export type NoteKind = 'task' | 'proposal';

export interface NoteReceipt {
  ok: boolean;
  message: string;
}

interface NoteResponse {
  status?: string;
  id?: string | null;
  outcome?: string | null;
  announced?: boolean | null;
  problem?: string | null;
}

function failureReceipt(err: unknown): NoteReceipt {
  if (err instanceof HttpErrorResponse && err.status > 0) {
    const body = (err.error ?? {}) as NoteResponse;
    return {ok: false, message: body.problem ?? `Not saved (HTTP ${err.status}).`};
  }
  return {ok: false, message: 'Not saved: the dashboard is unreachable.'};
}

// The backend hands the words, unchanged, to the captain inbox over SSH; the receipt says what
// came back: saved, or why not.
@Injectable({providedIn: 'root'})
export class NoteService {
  private readonly http = inject(HttpClient);

  public send(kind: NoteKind, text: string): Observable<NoteReceipt> {
    return this.http.post<NoteResponse>('/api/relay/note', {kind, text}).pipe(
      map(reply => {
        if (reply.status !== 'saved') {
          return {ok: false, message: reply.problem ?? 'Not saved.'};
        }
        const id = reply.id ? ` as note ${reply.id}` : '';
        return {
          ok: true,
          message:
            reply.outcome === 'replay'
              ? `Already saved today${id}; not sent twice.`
              : `Saved${id}.`,
        };
      }),
      catchError((err: unknown) => of(failureReceipt(err)))
    );
  }
}
