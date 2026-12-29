import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {TestBed} from '@angular/core/testing';

import {PeopleService} from './people.service';

describe('PeopleService', () => {
  let http: HttpTestingController;
  let service: PeopleService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(PeopleService);
  });

  afterEach(() => http.verify());

  it('reads the catalog, dropping malformed entries', () => {
    let seen: unknown;
    service.rights().subscribe(r => (seen = r));
    http
      .expectOne('/api/people/rights')
      .flush({rights: [{id: 'a', name: 'Alpha'}, {name: 'x'}, 7]});
    expect(seen).toEqual({kind: 'ok', data: [{id: 'a', name: 'Alpha'}]});
  });

  it('reads people with their markers', () => {
    let seen: unknown;
    service.people().subscribe(r => (seen = r));
    http.expectOne('/api/people').flush({
      people: [
        {
          email: 'a@example.com',
          name: 'A',
          rights: ['r'],
          suspended: true,
          tailnet: 'member, group:r',
          drift: ['not in group'],
        },
      ],
      tailnet_configured: true,
      tailnet_notes: ['note'],
      drift: ['stray group'],
    });
    expect(seen).toEqual({
      kind: 'ok',
      data: {
        people: [
          {
            email: 'a@example.com',
            name: 'A',
            rights: ['r'],
            suspended: true,
            tailnet: 'member, group:r',
            drift: ['not in group'],
          },
        ],
        tailnetConfigured: true,
        tailnetNotes: ['note'],
        drift: ['stray group'],
      },
    });
  });

  it('sends only the invite fields, and send only when asked', () => {
    service.invite({email: ' a@example.com ', rights: ['r'], inviteUrl: ' '}).subscribe();
    const plain = http.expectOne('/api/people/invite');
    expect(plain.request.body).toEqual({email: 'a@example.com', rights: ['r']});
    plain.flush({ok: true, email: 'a@example.com', output: ['draft']});

    service
      .invite({email: 'a@example.com', rights: ['r'], send: true, inviteUrl: 'https://x.test/i'})
      .subscribe();
    const sent = http.expectOne('/api/people/invite');
    expect(sent.request.body).toEqual({
      email: 'a@example.com',
      rights: ['r'],
      send: true,
      invite_url: 'https://x.test/i',
    });
    sent.flush({ok: true, output: []});
  });

  it('resends with the email and rights only', () => {
    let seen: unknown;
    service.resend({email: 'a@example.com', rights: ['r']}).subscribe(r => (seen = r));
    const req = http.expectOne('/api/people/resend');
    expect(req.request.body).toEqual({email: 'a@example.com', rights: ['r']});
    req.flush({ok: true, email: 'a@example.com', output: ['mailed']});
    expect(seen).toEqual({kind: 'ok', data: {email: 'a@example.com', output: ['mailed']}});
  });

  it("treats the dashboard's not-enabled answer, 200 or 503, as not enabled", () => {
    const seen: unknown[] = [];
    service.people().subscribe(r => seen.push(r));
    http.expectOne('/api/people').flush({status: 'not-enabled', problem: 'x'});
    service.invite({email: 'a@example.com', rights: ['r']}).subscribe(r => seen.push(r));
    http
      .expectOne('/api/people/invite')
      .flush({status: 'not-enabled'}, {status: 503, statusText: 'Service Unavailable'});
    expect(seen).toEqual([{kind: 'not-enabled'}, {kind: 'not-enabled'}]);
  });

  it("treats the edge gate's bare refusals as not enabled", () => {
    const seen: unknown[] = [];
    service.people().subscribe(r => seen.push(r));
    http.expectOne('/api/people').flush('', {status: 401, statusText: 'Unauthorized'});
    expect(seen).toEqual([{kind: 'not-enabled'}]);
  });

  it("keeps the service's refusal message and its output", () => {
    let seen: unknown;
    service.invite({email: 'a@example.com', rights: ['r']}).subscribe(r => (seen = r));
    http
      .expectOne('/api/people/invite')
      .flush(
        {ok: false, error: {code: 'failed', message: 'Logto said no', output: ['step 1 done']}},
        {status: 502, statusText: 'Bad Gateway'}
      );
    expect(seen).toEqual({kind: 'failed', message: 'Logto said no', output: ['step 1 done']});
  });

  it('says unreachable when the request never got an answer', () => {
    let seen: unknown;
    service.people().subscribe(r => (seen = r));
    http.expectOne('/api/people').error(new ProgressEvent('error'));
    expect(seen).toEqual({kind: 'unreachable'});
  });
});
