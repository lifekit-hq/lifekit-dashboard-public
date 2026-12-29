import {HttpClient, provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {TestBed} from '@angular/core/testing';

import {GateSessionSettled, gateSettledInterceptor, signOutUrl} from './gate';

const ORIGIN = 'https://dashboard-host.example.ts.net:18790';

describe('signOutUrl', () => {
  it('ends the gate session, then the Logto session, and lands on the app root', () => {
    const url = new URL(signOutUrl(ORIGIN), ORIGIN);

    expect(url.pathname).toBe('/oauth2/sign_out');
    const end = new URL(url.searchParams.get('rd') as string);
    expect(`${end.origin}${end.pathname}`).toBe(
      'https://dashboard-host.example.ts.net:3001/oidc/session/end'
    );
    expect(end.searchParams.get('client_id')).toBeTruthy();
    expect(end.searchParams.get('post_logout_redirect_uri')).toBe(`${ORIGIN}/`);
  });
});

describe('gateSettledInterceptor', () => {
  function setUp() {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([gateSettledInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    return {
      http: TestBed.inject(HttpClient),
      backend: TestBed.inject(HttpTestingController),
      session: TestBed.inject(GateSessionSettled),
    };
  }

  it('settles once the userinfo call is answered', () => {
    const {http, backend, session} = setUp();
    http.get('/oauth2/userinfo').subscribe();

    expect(session.settled()).toBe(false);
    backend.expectOne('/oauth2/userinfo').flush({email: 'ada@example.com'});
    expect(session.settled()).toBe(true);
  });

  it('settles when the userinfo call is refused', () => {
    const {http, backend, session} = setUp();
    http.get('/oauth2/userinfo').subscribe({error: () => undefined});

    backend.expectOne('/oauth2/userinfo').flush('', {status: 401, statusText: 'Unauthorized'});
    expect(session.settled()).toBe(true);
  });

  it('leaves other calls alone', () => {
    const {http, backend, session} = setUp();
    http.get('/api/fleet').subscribe();

    backend.expectOne('/api/fleet').flush({});
    expect(session.settled()).toBe(false);
  });
});
