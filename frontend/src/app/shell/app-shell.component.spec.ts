import {provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection, signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {provideServiceWorker} from '@angular/service-worker';
import {CmnPullRefreshService, CmnShellService, provideWhatsNew} from '@lifekit-hq/ui';

import {gateSettledInterceptor, provideLifekitGate} from '../account/gate';
import {APP_ROUTES} from '../app.routes';
import {APP_VERSION} from '../version';
import {AppShellComponent} from './app-shell.component';

// jsdom has no media queries, so the shell would read as a phone; the sidebar and avatar need the
// wide mode and the More tab the phone one.
function shellMode(mode: 'phone' | 'sidebar'): Partial<CmnShellService> {
  return {
    mode: signal(mode),
    isPhone: signal(mode === 'phone'),
  } as unknown as Partial<CmnShellService>;
}

describe('AppShellComponent', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;

  // jsdom has no matchMedia, which the install hint reads when it renders.
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string): Partial<MediaQueryList> => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  const root = (): HTMLElement =>
    harness.routeNativeElement?.closest('lkd-app-shell') as HTMLElement;

  async function start(mode: 'phone' | 'sidebar' = 'sidebar'): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        {provide: CmnShellService, useValue: shellMode(mode)},
        provideRouter(APP_ROUTES),
        provideHttpClient(withInterceptors([gateSettledInterceptor])),
        provideHttpClientTesting(),
        // The library's What's new, with no notes to fetch and a marker kept in memory.
        provideWhatsNew({
          version: APP_VERSION,
          load: () => Promise.resolve({versions: []}),
          storage: {getItem: () => null, setItem: () => undefined},
        }),
        provideServiceWorker('sw.js', {enabled: false}),
        provideLifekitGate(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  }

  it('mounts the offline banner, update prompt and install hint in the layout notice slot', async () => {
    await start();
    await harness.navigateByUrl('/');

    const notice = root().querySelector('[cmnAppLayoutNotice]') as HTMLElement;
    expect(notice.closest('cmn-app-layout')).not.toBeNull();
    for (const tag of ['lk-offline-banner', 'lk-update-prompt', 'lk-install-hint']) {
      expect(notice.querySelector(tag)).not.toBeNull();
    }
  });

  const sidebarLabels = (): (string | undefined)[] =>
    Array.from(root().querySelectorAll('cmn-sidebar-nav button')).map(b => b.textContent?.trim());

  it('opens on Now and offers Now, Calls, Pace, People and Links, Settings staying out of the sidebar', async () => {
    await start();
    await harness.navigateByUrl('/');
    http.expectOne('/api/people/rights').flush({ok: true, rights: []});
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/fleet');
    const labels = sidebarLabels();
    for (const label of ['Now', 'Calls', 'Pace', 'People', 'Links']) {
      expect(labels.some(l => l?.includes(label))).toBe(true);
    }
    expect(labels.some(l => l?.includes('Runway'))).toBe(false);
    expect(labels.some(l => l?.includes('Settings'))).toBe(false);
  });

  describe('the People entry', () => {
    const paletteLabels = (): string[] =>
      TestBed.createComponent(AppShellComponent)
        .componentInstance.paletteItems()
        .map(item => item.label);

    it('is left out of the sidebar and the palette while the service is not enabled', async () => {
      await start();
      await harness.navigateByUrl('/');
      http.expectOne('/api/people/rights').flush({status: 'not-enabled'});
      await harness.fixture.whenStable();

      expect(sidebarLabels().some(l => l?.includes('People'))).toBe(false);
      expect(sidebarLabels().some(l => l?.includes('Links'))).toBe(true);
      expect(paletteLabels()).not.toContain('People');
    });

    it('is offered in the sidebar and the palette once the service answers', async () => {
      await start();
      await harness.navigateByUrl('/');
      http.expectOne('/api/people/rights').flush({ok: true, rights: []});
      await harness.fixture.whenStable();

      expect(sidebarLabels().some(l => l?.includes('People'))).toBe(true);
      expect(paletteLabels()).toContain('People');
    });

    it('keeps the route when the entry is hidden', async () => {
      await start();
      await harness.navigateByUrl('/people');
      // The nav's probe and the page's own read.
      for (const req of http.match('/api/people/rights')) {
        req.flush({status: 'not-enabled'});
      }

      expect(TestBed.inject(Router).url).toBe('/people');
    });
  });

  describe('the Calls badge', () => {
    const WEDNESDAY = Date.UTC(2026, 9, 21, 9, 0, 0);
    const summary = (at: number): object => ({
      generated_epoch: at / 1000,
      valid: true,
      decisions_open: [
        {id: 'a', home_id: 'fm-vps', summary: 'A call', reason: 'Needs a pick'},
        {id: 'b', home_id: 'fm-vps', summary: 'B call', reason: '[P1 emergency=down] outage'},
      ],
    });

    async function badge(at: number): Promise<string> {
      vi.useFakeTimers({toFake: ['Date']});
      vi.setSystemTime(at);
      try {
        await start();
        await harness.navigateByUrl('/links');
        await new Promise(resolve => setTimeout(resolve, 0));
        http.expectOne('/api/fleet').flush(summary(at));
        await harness.fixture.whenStable();
        const calls = Array.from(root().querySelectorAll('cmn-sidebar-nav button')).find(b =>
          b.textContent?.includes('Calls')
        );
        return calls?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      } finally {
        vi.useRealTimers();
      }
    }

    it('counts every open call on a Wednesday, emergency or not', async () => {
      expect(await badge(WEDNESDAY)).toContain('2');
    });
  });

  it('offers "Reload this page" in the palette only while a page has registered a reload', async () => {
    await start();
    const shell = TestBed.createComponent(AppShellComponent).componentInstance;
    const labels = (): string[] => shell.paletteItems().map(item => item.label);
    expect(labels()).not.toContain('Reload this page');

    const withdraw = TestBed.inject(CmnPullRefreshService).register(() => undefined);
    expect(labels()).toContain('Reload this page');

    withdraw();
    expect(labels()).not.toContain('Reload this page');
  });

  it('has no light/dark toggle in the top bar: appearance is Settings and the palette', async () => {
    await start();
    await harness.navigateByUrl('/links');

    expect(root().querySelector('[aria-label*="theme" i], [aria-label*="dark" i]')).toBeNull();
  });

  it.each([
    ['/inbox', '/fleet'],
    ['/decisions', '/decisions'],
    ['/pace', '/pace'],
    ['/fleet/health', '/pace'],
    ['/links', '/links'],
    ['/runway', '/pace'],
    ['/settings', '/settings'],
    ['/more', '/more'],
  ])('lands %s on %s', async (path, landed) => {
    await start();
    await harness.navigateByUrl(path);

    expect(TestBed.inject(Router).url).toBe(landed);
    expect(root().querySelector('h1')).not.toBeNull();
  });

  it.each([
    ['/fleet', 'Now'],
    ['/decisions', 'Calls'],
    ['/pace', 'Pace'],
    ['/decisions/fm-vps/export-format', 'Call'],
    ['/settings', 'Settings'],
    ['/more', 'More'],
  ])('shows %s once, as the shell title', async (path, title) => {
    await start();
    await harness.navigateByUrl(path);

    const headings = Array.from(root().querySelectorAll('h1')).map(h => h.textContent?.trim());
    expect(headings).toEqual([title]);
  });

  it('holds the account place with a placeholder disc until the session call lands', async () => {
    await start();
    await harness.navigateByUrl('/links');
    await harness.fixture.whenStable();

    // Session call still out: no "Not signed in" account button, a placeholder disc in its place.
    expect(root().querySelector('button[aria-label="Account menu"]')).toBeNull();
    expect(root().querySelector('.cmn-skeleton-sweep.rounded-cmn-full')).not.toBeNull();

    http
      .expectOne('/oauth2/userinfo')
      .flush({email: 'ada@example.com', preferredUsername: 'ada', user: 'u1'});
    await harness.fixture.whenStable();

    expect(root().querySelector('button[aria-label="Account menu"]')).not.toBeNull();
    expect(root().querySelector('.cmn-skeleton-sweep.rounded-cmn-full')).toBeNull();
  });

  it('settles to "Not signed in" when the session call fails', async () => {
    await start();
    await harness.navigateByUrl('/links');
    http.expectOne('/oauth2/userinfo').error(new ProgressEvent('error'));
    await harness.fixture.whenStable();

    expect(root().querySelector('.cmn-skeleton-sweep.rounded-cmn-full')).toBeNull();
    expect(root().querySelector('button[aria-label="Account menu"]')).not.toBeNull();
  });

  it('shows the gate identity and a Sign out in the account menu', async () => {
    await start();
    await harness.navigateByUrl('/links');
    http
      .expectOne('/oauth2/userinfo')
      .flush({email: 'ada@example.com', preferredUsername: 'ada', user: 'u1'});
    await harness.fixture.whenStable();

    const avatar = root().querySelector('button[aria-label="Account menu"]') as HTMLButtonElement;
    expect(avatar.textContent?.trim()).toBe('A');
    avatar.click();
    await harness.fixture.whenStable();

    const items = Array.from(document.querySelectorAll('[role=menuitem]')).map(i =>
      i.textContent?.trim()
    );
    expect(items).toEqual(['Settings', "What's new", 'Sign out']);
    expect(document.body.textContent).toContain('ada@example.com');
  });

  it('offers no sign-out without a session', async () => {
    await start();
    await harness.navigateByUrl('/links');
    http.expectOne('/oauth2/userinfo').flush('', {status: 401, statusText: 'Unauthorized'});
    await harness.fixture.whenStable();

    (root().querySelector('button[aria-label="Account menu"]') as HTMLButtonElement).click();
    await harness.fixture.whenStable();

    const items = Array.from(document.querySelectorAll('[role=menuitem]')).map(i =>
      i.textContent?.trim()
    );
    expect(items).toEqual(['Settings', "What's new"]);
    // "Not signed in" is the menu's identity header, not one of its items.
    expect(document.querySelector('[role=menu]')?.textContent).toContain('Not signed in');
  });

  it('hands the account to the More tab on a phone: no avatar in the top bar', async () => {
    await start('phone');
    await harness.navigateByUrl('/links');
    http
      .expectOne('/oauth2/userinfo')
      .flush({email: 'ada@example.com', preferredUsername: 'ada', user: 'u1'});
    await harness.fixture.whenStable();

    expect(root().querySelector('button[aria-label="Account menu"]')).toBeNull();
  });
});
