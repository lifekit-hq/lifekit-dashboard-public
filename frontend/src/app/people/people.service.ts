import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {catchError, map, type Observable, of} from 'rxjs';

import {
  type InviteRequest,
  parsePeople,
  parseRights,
  type PeopleList,
  type ResendRequest,
  type Right,
} from './people.model';

/**
 * What one call came to. `not-enabled` is the expected state while the owner has not switched
 * people-serve on (or the dashboard has no secret yet), never an error.
 */
export type PeopleResult<T> =
  | {kind: 'ok'; data: T}
  | {kind: 'not-enabled'}
  | {kind: 'failed'; message: string; output: string[]}
  | {kind: 'unreachable'};

/** The CLI's lines, or the draft email, after an invite or a resend. */
export interface SendOutput {
  email: string | null;
  output: string[];
}

const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const UNAVAILABLE = 503;
const NO_RESPONSE = 0;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const lines = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/** Said in the owner's words; the service's own `message` is shown when it sent one. */
const FALLBACK: Record<number, string> = {
  [FORBIDDEN]: 'This account is not allowed to manage people.',
};

function failure(err: unknown): PeopleResult<never> {
  if (!(err instanceof HttpErrorResponse) || err.status === NO_RESPONSE) {
    return {kind: 'unreachable'};
  }
  const body: unknown = err.error;
  if (isRecord(body)) {
    // The dashboard's own answer: no secret, or not behind the edge (local dev).
    if (body['status'] === 'not-enabled' || body['status'] === 'not-configured') {
      return {kind: 'not-enabled'};
    }
    const error = body['error'];
    if (isRecord(error)) {
      const message = typeof error['message'] === 'string' ? error['message'] : '';
      return {
        kind: 'failed',
        message: message || FALLBACK[err.status] || 'The People service refused this.',
        output: lines(error['output']),
      };
    }
  }
  // The edge gate's bare refusals (no header, wrong proof) and an unconfigured edge.
  if (err.status === UNAUTHORIZED || err.status === FORBIDDEN || err.status === UNAVAILABLE) {
    return {kind: 'not-enabled'};
  }
  return {kind: 'failed', message: 'The People service did not answer properly.', output: []};
}

function passThrough<T>(source: Observable<unknown>, read: (body: unknown) => T) {
  return source.pipe(
    map((body): PeopleResult<T> => {
      if (isRecord(body) && body['status'] === 'not-enabled') {
        return {kind: 'not-enabled'};
      }
      return {kind: 'ok', data: read(body)};
    }),
    catchError((err: unknown) => of(failure(err)))
  );
}

const readSend = (body: unknown): SendOutput => {
  const root = isRecord(body) ? body : {};
  return {
    email: typeof root['email'] === 'string' ? root['email'] : null,
    output: lines(root['output']),
  };
};

// The dashboard's /api/people proxy to lifekit-stack's people-serve. The owner's identity is the
// sign-in gate's, added by the backend; nothing here sends an email as "who is asking".
@Injectable({providedIn: 'root'})
export class PeopleService {
  private readonly http = inject(HttpClient);

  public rights(): Observable<PeopleResult<Right[]>> {
    return passThrough(
      this.http.get<unknown>('/api/people/rights', {cache: 'no-store'}),
      parseRights
    );
  }

  public people(): Observable<PeopleResult<PeopleList>> {
    return passThrough(this.http.get<unknown>('/api/people', {cache: 'no-store'}), parsePeople);
  }

  public invite(request: InviteRequest): Observable<PeopleResult<SendOutput>> {
    const body: Record<string, unknown> = {email: request.email.trim(), rights: request.rights};
    if (request.send) {
      body['send'] = true;
    }
    const link = request.inviteUrl?.trim();
    if (link) {
      body['invite_url'] = link;
    }
    return passThrough(this.http.post<unknown>('/api/people/invite', body), readSend);
  }

  public resend(request: ResendRequest): Observable<PeopleResult<SendOutput>> {
    return passThrough(
      this.http.post<unknown>('/api/people/resend', {
        email: request.email.trim(),
        rights: request.rights,
      }),
      readSend
    );
  }
}
