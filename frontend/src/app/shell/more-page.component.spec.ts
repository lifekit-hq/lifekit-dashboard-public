import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection, signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {AppLayoutContext, layoutAccountFor, provideWhatsNew} from '@lifekit-hq/ui';

import {SETTINGS_ROUTE} from '../account/gate';
import {APP_VERSION} from '../version';
import {MorePageComponent} from './more-page.component';

describe('MorePageComponent', () => {
  async function render(peopleBody?: unknown) {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        // The library's What's new, with no notes to fetch and a marker kept in memory.
        provideWhatsNew({
          version: APP_VERSION,
          load: () => Promise.resolve({versions: []}),
          storage: {getItem: () => null, setItem: () => undefined},
        }),
        AppLayoutContext,
      ],
    });
    // The page reads the account and Sign out from the enclosing layout, as the shell sets them.
    const signOut = vi.fn();
    TestBed.inject(AppLayoutContext).connect({
      navItems: signal([]),
      tabRoutes: signal([]),
      account: signal(
        layoutAccountFor({name: 'ada', email: 'ada@example.com', picture: ''}, SETTINGS_ROUTE)
      ),
      versionLabel: signal(`v${APP_VERSION}`),
      signOut,
    });
    const view = TestBed.createComponent(MorePageComponent);
    await view.whenStable();
    const http = TestBed.inject(HttpTestingController);
    if (peopleBody) {
      http.expectOne('/api/people/rights').flush(peopleBody);
    }
    await view.whenStable();
    return {signOut, root: view.nativeElement as HTMLElement};
  }

  it('lists Settings and Sign out, the identity and the version', async () => {
    const {root} = await render();

    const text = root.textContent;
    expect(text).toContain('Settings');
    expect(text).toContain('Sign out');
    expect(text).toContain('ada@example.com');
    expect(text).toContain(`v${APP_VERSION}`);
  });

  it('leaves People out of its rows while the People service is not enabled', async () => {
    const {root} = await render({status: 'not-enabled'});

    expect(root.textContent).not.toContain('People');
  });

  it('lists People once the People service answers', async () => {
    const {root} = await render({ok: true, rights: []});

    expect(root.textContent).toContain('People');
  });

  it('signs out through the layout from its Sign out row', async () => {
    const {signOut, root} = await render();

    const rows = Array.from(root.querySelectorAll('button'));
    rows.find(row => row.textContent?.includes('Sign out'))?.click();

    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
