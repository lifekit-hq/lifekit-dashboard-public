import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {afterEach, beforeEach, vi} from 'vitest';

import {type ScreenChange, type ScreensPayload} from './screens.model';
import {ScreensSectionComponent} from './screens-section.component';

const NOW_ISO = '2026-11-09T12:00:00Z';
const NOW = Date.parse(NOW_ISO) / 1000;

const screen = (name: string, status: 'changed' | 'added' | 'removed' = 'changed') => ({
  name,
  status,
  before: status === 'added' ? null : `before-${name}.png`,
  after: status === 'removed' ? null : `after-${name}.png`,
});

const item = (over: Partial<ScreenChange> = {}): ScreenChange => ({
  id: 'ld-212',
  home_id: 'fm-vps',
  repo: 'lifekit-dashboard',
  pr: 212,
  title: 'Root every routed page on cmn-page',
  url: 'https://github.com/lifekit-hq/lifekit-dashboard/pull/212',
  ts: NOW - 600,
  screens: [screen('fleet-phone-light'), screen('fleet-desktop-dark')],
  ...over,
});

const payload = (items: ScreenChange[]): ScreensPayload => ({
  schema: 'fleet-screens.v1',
  status: items.length ? 'ok' : 'empty',
  items,
});

describe('ScreensSectionComponent', () => {
  let http: HttpTestingController;
  let view: ComponentFixture<ScreensSectionComponent>;

  const root = (): HTMLElement => view.nativeElement as HTMLElement;
  const text = (): string => root().textContent?.replace(/\s+/g, ' ') ?? '';
  const q = <T extends Element = HTMLElement>(sel: string): T | null =>
    root().querySelector<T>(sel);

  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    await view.whenStable();
  }

  async function reply(body: object, status = 200): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    http
      .expectOne(r => r.url === '/api/fleet/screens')
      .flush(body, {status, statusText: String(status)});
    await settle();
  }

  const providers = [
    provideZonelessChangeDetection(),
    provideHttpClient(),
    provideHttpClientTesting(),
  ];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW_ISO));
    TestBed.configureTestingModule({providers});
    http = TestBed.inject(HttpTestingController);
    view = TestBed.createComponent(ScreensSectionComponent);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is not there while loading or with nothing to look at', async () => {
    await vi.advanceTimersByTimeAsync(0);
    expect(q('#fleet-screens')).toBeNull();
    await reply(payload([]));
    expect(q('#fleet-screens')).toBeNull();
    expect(text()).toBe('');
  });

  it('shows one card per pull request with each screen before and after', async () => {
    await reply(payload([item()]));

    const card = q('[data-testid="screen-change-ld-212"]');
    expect(card?.textContent).toContain('lifekit-dashboard#212');
    expect(card?.textContent).toContain('Root every routed page on cmn-page');
    expect(card?.textContent).toContain('vps · 2 screens · 10 min ago');
    const link = card?.querySelector<HTMLAnchorElement>('h3 a');
    expect(link?.href).toBe('https://github.com/lifekit-hq/lifekit-dashboard/pull/212');
    expect(link?.rel).toContain('noopener');
    const imgs = Array.from(card?.querySelectorAll<HTMLImageElement>('img') ?? []);
    expect(imgs.map(i => i.getAttribute('src'))).toEqual([
      '/api/fleet/screens/ld-212/before-fleet-phone-light.png',
      '/api/fleet/screens/ld-212/after-fleet-phone-light.png',
      '/api/fleet/screens/ld-212/before-fleet-desktop-dark.png',
      '/api/fleet/screens/ld-212/after-fleet-desktop-dark.png',
    ]);
    expect(imgs.map(i => i.alt)[0]).toBe('fleet phone light before');
    expect(imgs.every(i => i.getAttribute('loading') === 'lazy')).toBe(true);
  });

  it('marks a new screen as having no before image and a removed one as having no after', async () => {
    await reply(
      payload([
        item({screens: [screen('a-phone-light', 'added'), screen('b-desktop-light', 'removed')]}),
      ])
    );

    expect(q('[data-testid="screen-a-phone-light"]')?.textContent).toContain('Not there before');
    expect(q('[data-testid="screen-a-phone-light"]')?.textContent).toContain('new screen');
    expect(q('[data-testid="screen-b-desktop-light"]')?.textContent).toContain('Removed');
    expect(root().querySelectorAll('img')).toHaveLength(2);
  });

  it('shows the first two screens and the rest behind Show all', async () => {
    const many = ['a', 'b', 'c', 'd', 'e'].map(n => screen(`${n}-phone-light`));
    await reply(payload([item({screens: many})]));

    expect(
      root().querySelectorAll('[data-testid^="screen-"]:not([data-testid="screen-change-ld-212"])')
    ).toHaveLength(2);
    const more = q('[data-testid="show-all-ld-212"]');
    expect(more?.textContent).toContain('Show all 5 screens');

    more?.querySelector('button')?.click();
    await settle();

    expect(root().querySelectorAll('img')).toHaveLength(10);
    expect(q('[data-testid="show-all-ld-212"]')).toBeNull();
  });

  const merged = (over: Partial<ScreenChange> = {}): ScreenChange =>
    item({state: 'merged', merged_epoch: NOW - 3600, ...over});

  it('shows an open item without a state and a merged one inside the window', async () => {
    await reply(payload([item({id: 'a', pr: 1, ts: NOW - 60}), merged({id: 'b', pr: 2})]));

    expect(q('[data-testid="screen-change-a"]')?.textContent).toContain('1 min ago');
    expect(q('[data-testid="screen-change-b"]')?.textContent).toContain('merged 1 h ago');
  });

  // Intent: the relay no longer takes vetoes, so the section is read-only.
  it.each([
    ['an open', item()],
    ['a merged', merged()],
  ])('offers no action on %s change', async (_name, change) => {
    await reply(payload([change]));

    expect(q('[data-testid="screen-change-ld-212"]')).not.toBeNull();
    expect(root().querySelectorAll('button')).toHaveLength(0);
    expect(text()).not.toContain('Veto');
  });

  it('says it is unavailable, never empty, when the feed cannot be read', async () => {
    await reply({}, 500);

    expect(q('[data-testid="screens-unavailable"]')?.textContent).toContain(
      'Screen changes unavailable right now.'
    );
  });

  it('keeps the last good list when a refresh fails', async () => {
    await reply(payload([item()]));
    await vi.advanceTimersByTimeAsync(60_000);
    http.expectOne('/api/fleet/screens').flush({}, {status: 500, statusText: 'x'});
    await settle();

    expect(q('[data-testid="screen-change-ld-212"]')).not.toBeNull();
    expect(q('[data-testid="screens-unavailable"]')).toBeNull();
  });

  it('draws a card without a link as plain text', async () => {
    await reply(payload([item({url: null})]));

    expect(q('h3 a')).toBeNull();
    expect(q('h3')?.textContent).toContain('lifekit-dashboard#212');
  });
});
