import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {PushSubscriptionService} from '@lifekit-hq/core/pwa';
import {provideWhatsNew} from '@lifekit-hq/ui';

import {provideLifekitGate} from '../account/gate';
import {APP_VERSION} from '../version';
import {SettingsPageComponent} from './settings-page.component';

describe('SettingsPageComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        // The library's What's new, with no notes to fetch and a marker kept in memory.
        provideWhatsNew({
          version: APP_VERSION,
          load: () => Promise.resolve({versions: []}),
          storage: {getItem: () => null, setItem: () => undefined},
        }),
        {
          provide: PushSubscriptionService,
          useValue: {isSupported: () => false},
        },
        provideLifekitGate(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  async function render(userinfo: Record<string, unknown> | null) {
    const view = TestBed.createComponent(SettingsPageComponent);
    await view.whenStable();
    const request = http.expectOne('/oauth2/userinfo');
    if (userinfo) {
      request.flush(userinfo);
    } else {
      request.flush('', {status: 401, statusText: 'Unauthorized'});
    }
    await view.whenStable();
    return view.nativeElement as HTMLElement;
  }

  const headings = (root: HTMLElement): (string | undefined)[] =>
    Array.from(root.querySelectorAll('cmn-settings-section h2')).map(h => h.textContent?.trim());

  it('lists Account, Appearance, Notifications, About and Session in the standard order', async () => {
    const root = await render({email: 'ada@example.com', preferredUsername: 'ada', user: 'u1'});

    expect(headings(root)).toEqual(['Account', 'Appearance', 'Notifications', 'About', 'Session']);
  });

  it('shows the gate identity, read-only', async () => {
    const root = await render({email: 'ada@example.com', preferredUsername: 'ada', user: 'u1'});

    const account = root.querySelector('cmn-settings-section') as HTMLElement;
    expect(account.textContent).toContain('ada@example.com');
    expect(account.querySelector('input, button')).toBeNull();
  });

  it('puts the appearance picker, with the lifekit seed as the app default, under Appearance', async () => {
    const root = await render({email: 'ada@example.com', preferredUsername: 'ada', user: 'u1'});

    const sections = Array.from(root.querySelectorAll('cmn-settings-section'));
    const appearance = sections.find(
      s => s.querySelector('h2')?.textContent?.trim() === 'Appearance'
    );
    expect(appearance?.querySelector('cmn-appearance-settings')).not.toBeNull();
  });

  it('puts the push switch under Notifications, off the Fleet page', async () => {
    const root = await render({email: 'ada@example.com', preferredUsername: 'ada', user: 'u1'});

    const sections = Array.from(root.querySelectorAll('cmn-settings-section'));
    const notifications = sections.find(
      s => s.querySelector('h2')?.textContent?.trim() === 'Notifications'
    );
    expect(notifications?.querySelector('lkd-push-toggle')).not.toBeNull();
  });

  it('shows the version under About', async () => {
    const root = await render({email: 'ada@example.com', preferredUsername: 'ada', user: 'u1'});

    const about = Array.from(root.querySelectorAll('cmn-settings-section')).find(
      s => s.querySelector('h2')?.textContent?.trim() === 'About'
    );
    expect(about?.textContent).toContain(APP_VERSION);
  });

  it('says not signed in, and offers no Sign out, without a session', async () => {
    const root = await render(null);

    expect(root.textContent).toContain('Not signed in');
    expect(headings(root)).not.toContain('Session');
  });
});
