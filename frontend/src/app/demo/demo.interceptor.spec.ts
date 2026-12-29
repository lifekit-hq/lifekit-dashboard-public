import {
  HttpErrorResponse,
  type HttpEvent,
  HttpRequest,
  type HttpResponse,
} from '@angular/common/http';
import {type Observable} from 'rxjs';
import {firstValueFrom} from 'rxjs';
import {describe, expect, it} from 'vitest';

import {demoInterceptor} from './demo.interceptor';

// The demo answers every feed from the fixtures and refuses every write except the appearance save. The next handler is the
// network: a request that reaches it fails the test.
const network = (): Observable<HttpEvent<unknown>> => {
  throw new Error('the request reached the network');
};

const run = (method: string, url: string, body: unknown = null) =>
  firstValueFrom(demoInterceptor(new HttpRequest(method as 'GET', url, body as never), network));

describe('demoInterceptor', () => {
  it.each([
    '/api/fleet',
    '/api/fleet/quota',
    '/api/fleet/metrics',
    '/api/fleet/taken',
    '/api/fleet/journal',
    '/api/fleet/screens',
  ])('answers the read %s from the fixtures', async url => {
    const reply = (await run('GET', url)) as HttpResponse<Record<string, unknown>>;
    expect(reply.status).toBe(200);
    expect(reply.body).toBeTruthy();
  });

  it('answers the summary with the first call and its recommended option', async () => {
    const reply = (await run('GET', '/api/fleet')) as HttpResponse<{
      decisions_open: {id: string; ask: {options: {label: string; recommended?: boolean}[]}}[];
    }>;
    const first = (reply.body as NonNullable<typeof reply.body>).decisions_open[0];
    expect(first.id).toBe('ledger-rounding');
    expect(first.ask.options.filter(o => o.recommended).map(o => o.label)).toEqual([
      'Round each line item, then sum',
    ]);
  });

  it.each([
    ['POST', '/api/relay/note'],
    ['POST', '/api/push/subscribe'],
    ['POST', '/api/people/invite'],
    ['PUT', '/api/me/preferences'],
    ['DELETE', '/api/fleet'],
  ])('refuses %s %s without reaching the network', async (method, url) => {
    const failure = await run(method, url, {}).catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(HttpErrorResponse);
    expect((failure as HttpErrorResponse).status).toBe(403);
  });

  it('answers a saved appearance with the document it was given, storing nothing', async () => {
    const body = {appearance: {theme: 'dark'}};
    const reply = (await run('PATCH', '/api/me/preferences', body)) as HttpResponse<unknown>;
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual(body);
  });

  it('answers a path it has no data for as missing', async () => {
    const failure = await run('GET', '/api/reports/x/report.md').catch((err: unknown) => err);
    expect((failure as HttpErrorResponse).status).toBe(404);
  });

  it('keeps the summary on the clock it is asked on', async () => {
    const reply = (await run('GET', '/api/fleet')) as HttpResponse<{generated_epoch: number}>;
    expect(
      Math.abs((reply.body as NonNullable<typeof reply.body>).generated_epoch - Date.now() / 1000)
    ).toBeLessThan(300);
  });
});
