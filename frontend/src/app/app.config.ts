import {
  type HttpInterceptorFn,
  provideHttpClient,
  withFetch,
  withInterceptors,
} from '@angular/common/http';
import {
  type ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import {provideRouter, withComponentInputBinding} from '@angular/router';
import {provideLifekitServiceWorker, PushSubscriptionService} from '@lifekit-hq/core/pwa';
import {provideAccountAppearance, provideWhatsNew} from '@lifekit-hq/ui';

import {gateSettledInterceptor, provideLifekitGate} from './account/gate';
import {APP_ROUTES} from './app.routes';
import {resyncPushSubscription} from './push/push-resync';
import {APP_VERSION} from './version';

/**
 * The app's providers. The hosted demo (`main.demo.ts`) passes an interceptor that answers every
 * read itself, and `whatsNewUrl` points the release notes at a path under the page's base href.
 */
export const createAppConfig = (
  options: {interceptors?: HttpInterceptorFn[]; whatsNewUrl?: string} = {}
): ApplicationConfig => ({
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideRouter(APP_ROUTES, withComponentInputBinding()),
    provideHttpClient(
      withFetch(),
      withInterceptors([gateSettledInterceptor, ...(options.interceptors ?? [])])
    ),
    // Appearance (mode, seed colour) follows the account: applied from the device cache at once,
    // written through to /api/me/preferences, and a failed save toasts. The store loads at start
    // (the edge only serves the page to a signed-in user), so the server's appearance then wins
    // over the device cache; a failed load leaves the cache in charge. The design presets (Lifekit
    // by default, Carbon and Linear) come with it, kept on the device.
    provideAccountAppearance(),
    // The signed-in user from the gate's /oauth2/userinfo, and Sign out through the gate and Logto.
    provideLifekitGate(),
    // The dashboard's release notes (src/whats-new/notes.md, built into whats-new.json). The owner
    // is the only user, so the owner lines are always shown.
    provideWhatsNew({
      version: APP_VERSION,
      // The library fetches an absolute `/whats-new.json` by default, which a page served under a
      // path (the hosted demo) does not have; the demo passes a path relative to the base href.
      url: options.whatsNewUrl,
      storageKey: 'lifekit-dashboard.whatsNew.lastSeen',
      includeOwnerNotes: () => true,
    }),
    // Push lives in Settings, not on a page every visit opens, so a push subscription the browser
    // already holds is re-sent once per load: a lost server store heals without opening Settings.
    provideAppInitializer(() => {
      void resyncPushSubscription(inject(PushSubscriptionService));
    }),
    // sw.js (public/) wraps ngsw-worker.js with the push handlers. The library registers it once
    // the app is stable (or after 30 s), only in the production build (`ng serve` has no ngsw), and
    // with `updateViaCache: 'none'`. The cache groups stay in ngsw-config.json.
    provideLifekitServiceWorker({script: 'sw.js'}),
  ],
});

export const appConfig: ApplicationConfig = createAppConfig();
