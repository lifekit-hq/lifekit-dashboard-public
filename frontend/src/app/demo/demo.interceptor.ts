import {HttpErrorResponse, type HttpInterceptorFn, HttpResponse} from '@angular/common/http';
import {of, throwError} from 'rxjs';

import {
  SHOWCASE_SCREENS,
  showcaseJournal,
  showcaseMetrics,
  showcaseQuota,
  showcaseSummary,
  showcaseTaken,
} from './showcase-fixture';

const FORBIDDEN = 403;
const NOT_FOUND = 404;
const UNAUTHORIZED = 401;
const UNAVAILABLE = 503;

/** Each feed the pages read, built from the invented data on the clock of the request. */
const FEEDS: Record<string, (nowMs: number) => unknown> = {
  '/api/fleet': showcaseSummary,
  '/api/fleet/quota': showcaseQuota,
  '/api/fleet/metrics': showcaseMetrics,
  '/api/fleet/screens': () => SHOWCASE_SCREENS,
  '/api/fleet/taken': showcaseTaken,
  '/api/fleet/journal': showcaseJournal,
};

/**
 * Answers for the reads the page makes that have no data in the demo, as the live backend answers
 * with the piece switched off: no People service, no sign-in, no saved preferences.
 */
const UNAVAILABLE_READS: Record<string, {status: number; body: unknown}> = {
  '/api/people/rights': {status: UNAVAILABLE, body: {status: 'not-enabled'}},
  '/api/people': {status: UNAVAILABLE, body: {status: 'not-enabled'}},
  '/oauth2/userinfo': {status: UNAUTHORIZED, body: ''},
  '/api/me/preferences': {status: UNAVAILABLE, body: {status: 'unavailable'}},
};

const PREFERENCES = '/api/me/preferences';

const failure = (url: string, status: number, error: unknown) =>
  throwError(() => new HttpErrorResponse({url, status, error}));

/**
 * The hosted demo's whole HttpClient backend: every read is answered from the showcase fixture
 * and every other request (a note, a person invited) is refused. It never calls `next`, so no
 * HttpClient request reaches the network. The push code and the release notes read with `fetch`,
 * not HttpClient: the push key is then asked of the page's own origin, which has none, and push
 * stays off.
 *
 * One write is answered, not refused: saving the appearance. It stores nothing, and refusing it
 * would show "Could not save that change. It was undone." on every theme change; the choice then
 * stays on the device, as it does when the live backend is unreachable.
 */
export const demoInterceptor: HttpInterceptorFn = req => {
  const path = new URL(req.url, 'http://demo.invalid').pathname;
  if (req.method === 'PATCH' && path === PREFERENCES) {
    return of(new HttpResponse({url: req.url, status: 200, body: req.body}));
  }
  if (req.method !== 'GET') {
    return failure(req.url, FORBIDDEN, {
      status: 'demo',
      problem: 'This is a demo on invented data. Nothing is sent.',
    });
  }
  const feed = FEEDS[path];
  if (feed) {
    return of(new HttpResponse({url: req.url, status: 200, body: feed(Date.now())}));
  }
  const off = UNAVAILABLE_READS[path];
  return failure(req.url, off?.status ?? NOT_FOUND, off?.body ?? {status: 'missing'});
};
