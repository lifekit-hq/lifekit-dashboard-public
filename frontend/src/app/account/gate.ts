import {type HttpInterceptorFn} from '@angular/common/http';
import {type EnvironmentProviders, inject, Injectable, signal} from '@angular/core';
import {provideGatewayAccount} from '@lifekit-hq/ui';
import {finalize} from 'rxjs';

// The signed-in user comes from the tailnet sign-in gate (oauth2-proxy), which answers
// /oauth2/userinfo on this same origin; the page never talks to Logto. The library maps the
// userinfo body to the account (`GATEWAY_ACCOUNT`); this file keeps only the gate's own
// configuration, which the library leaves to each app.
const USERINFO_URL = '/oauth2/userinfo';
const ISSUER = 'https://dashboard-host.example.ts.net:3001/oidc';
// The gate's Logto application. Not a secret: it already sits in every end-session URL the browser
// follows.
const GATE_CLIENT_ID = 'feorw0su1ar1ad5jbsax8';

export const SETTINGS_ROUTE = '/settings';

// Sign out ends the gate cookie, then bounces through Logto's end_session so the Logto session
// ends too, and lands on this page's root (the sign-in page).
export function signOutUrl(origin: string): string {
  const endSession = new URL(`${ISSUER}/session/end`);
  endSession.searchParams.set('client_id', GATE_CLIENT_ID);
  endSession.searchParams.set('post_logout_redirect_uri', `${origin}/`);
  return `/oauth2/sign_out?rd=${encodeURIComponent(endSession.toString())}`;
}

/**
 * The account through the gate: `inject(GATEWAY_ACCOUNT)` gives the user and a `signOut()` that
 * clears the account preferences store (the library's `AppPreferencesStore`) before leaving.
 */
export function provideLifekitGate(): EnvironmentProviders {
  return provideGatewayAccount({
    userinfoUrl: USERINFO_URL,
    signOutUrl,
    settingsRoute: SETTINGS_ROUTE,
  });
}

/**
 * Whether the gate's userinfo call has answered, either way. The library's account reads a
 * pending call and a signed-out one alike (no user), so the shell would show "Not signed in" while
 * the call is still out; this lets it hold the account's place instead (`accountPending`).
 */
@Injectable({providedIn: 'root'})
export class GateSessionSettled {
  public readonly settled = signal(false);
}

/** Marks the session settled once the gate's userinfo call ends: answered, refused or failed. */
export const gateSettledInterceptor: HttpInterceptorFn = (request, next) => {
  if (request.url !== USERINFO_URL) {
    return next(request);
  }
  const session = inject(GateSessionSettled);
  return next(request).pipe(finalize(() => session.settled.set(true)));
};
