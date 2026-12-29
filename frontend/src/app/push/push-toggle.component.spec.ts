import {provideZonelessChangeDetection, signal} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {PushSubscriptionService} from '@lifekit-hq/core/pwa';
import {vi} from 'vitest';

import {PushToggleComponent} from './push-toggle.component';

// No real push service: PushSubscriptionService (the library's, tested there) is a fake and the
// backend a fetch stub, so this covers the page's side of the contract only.
const KEY = 'BAECAwQ';
const ENDPOINT = 'https://push.example.com/send/abc';

function fakeSub() {
  return {endpoint: ENDPOINT, toJSON: () => ({endpoint: ENDPOINT, keys: {p256dh: 'p', auth: 'a'}})};
}

function setup({
  existing = null as ReturnType<typeof fakeSub> | null,
  matches = true,
  keyStatus = 200,
  subscribeStatus = 204,
  permission = 'default' as NotificationPermission,
  supported = true,
} = {}) {
  const subscription = signal(existing);
  const permissionState = signal(permission);
  const push = {
    isSupported: signal(supported),
    permission: permissionState,
    subscription,
    matchesKey: vi.fn().mockResolvedValue(matches),
    subscribe: vi.fn().mockImplementation(() => {
      subscription.set(fakeSub());
      permissionState.set('granted');
      return Promise.resolve(fakeSub().toJSON());
    }),
    unsubscribe: vi.fn().mockImplementation(() => {
      subscription.set(null);
      return Promise.resolve();
    }),
  };
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      {provide: PushSubscriptionService, useValue: push},
    ],
  });
  const fetchMock = vi.fn().mockImplementation((url: string) =>
    Promise.resolve(
      url === '/api/push/key'
        ? {
            ok: keyStatus === 200,
            status: keyStatus,
            json: () => Promise.resolve({publicKey: KEY}),
          }
        : {ok: subscribeStatus < 400, status: subscribeStatus, json: () => Promise.resolve({})}
    )
  );
  vi.stubGlobal('fetch', fetchMock);
  const posted = (path: string): unknown[] =>
    fetchMock.mock.calls
      .filter(([url]) => url === path)
      .map(([, init]) => JSON.parse((init as RequestInit).body as string));
  return {push, posted, fetchMock};
}

describe('PushToggleComponent', () => {
  let view: ComponentFixture<PushToggleComponent>;

  const root = (): HTMLElement => view.nativeElement as HTMLElement;
  const toggle = (): HTMLButtonElement | null => root().querySelector('button[role=switch]');
  const settle = async (): Promise<void> => {
    await new Promise(resolve => setTimeout(resolve));
    await view.whenStable();
  };

  async function mount(): Promise<void> {
    view = TestBed.createComponent(PushToggleComponent);
    await settle();
  }

  async function click(): Promise<void> {
    toggle()?.click();
    await settle();
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('subscribes with the server key and registers the subscription', async () => {
    const {push, posted} = setup();
    await mount();
    expect(toggle()?.getAttribute('aria-checked')).toBe('false');

    await click();

    expect(toggle()?.getAttribute('aria-checked')).toBe('true');
    expect(push.subscribe).toHaveBeenCalledWith(KEY);
    expect(posted('/api/push/subscribe')).toEqual([
      {endpoint: ENDPOINT, keys: {p256dh: 'p', auth: 'a'}},
    ]);
  });

  it('turns off: tells the server, then drops the browser subscription', async () => {
    const {push, posted} = setup({existing: fakeSub(), permission: 'granted'});
    await mount();
    expect(toggle()?.getAttribute('aria-checked')).toBe('true');

    await click();

    expect(toggle()?.getAttribute('aria-checked')).toBe('false');
    expect(posted('/api/push/unsubscribe')).toEqual([{endpoint: ENDPOINT}]);
    expect(push.unsubscribe).toHaveBeenCalled();
  });

  it('shows a live subscription as on without re-registering it', async () => {
    const {posted} = setup({existing: fakeSub(), permission: 'granted'});
    await mount();

    expect(toggle()?.getAttribute('aria-checked')).toBe('true');
    expect(toggle()?.disabled).toBe(false);
    expect(posted('/api/push/subscribe')).toEqual([]);
  });

  it('drops a subscription made for an older VAPID key', async () => {
    const {push, posted} = setup({existing: fakeSub(), matches: false, permission: 'granted'});
    await mount();

    expect(toggle()?.getAttribute('aria-checked')).toBe('false');
    expect(push.unsubscribe).toHaveBeenCalled();
    expect(posted('/api/push/subscribe')).toEqual([]);
  });

  it('says so when notifications are blocked', async () => {
    setup({permission: 'denied'});
    await mount();

    expect(root().textContent).toContain('Notifications blocked in settings');
    expect(toggle()?.disabled).toBe(true);
    expect(toggle()?.getAttribute('aria-checked')).toBe('false');
  });

  it('stays off when the permission prompt is dismissed', async () => {
    const {push, posted} = setup();
    push.subscribe.mockRejectedValue(new Error('dismissed'));
    await mount();

    await click();

    expect(toggle()?.getAttribute('aria-checked')).toBe('false');
    expect(toggle()?.disabled).toBe(false);
    expect(root().querySelector('[role=alert]')).toBeNull();
    expect(posted('/api/push/subscribe')).toEqual([]);
  });

  it('shows blocked when the permission prompt is refused', async () => {
    const {push} = setup();
    push.subscribe.mockImplementation(() => {
      push.permission.set('denied');
      return Promise.reject(new Error('NotAllowedError'));
    });
    await mount();

    await click();

    expect(root().textContent).toContain('Notifications blocked in settings');
  });

  it('reports a failed subscribe and stays usable', async () => {
    const {push} = setup();
    push.subscribe.mockImplementation(() => {
      push.permission.set('granted');
      return Promise.reject(new Error('push service down'));
    });
    await mount();

    await click();

    expect(root().querySelector('[role=alert]')?.textContent?.trim()).toBe(
      "Couldn't change notifications."
    );
    expect(toggle()?.disabled).toBe(false);
  });

  it('reports a failed server registration', async () => {
    setup({subscribeStatus: 503});
    await mount();

    await click();

    expect(root().querySelector('[role=alert]')?.textContent?.trim()).toBe(
      "Couldn't change notifications."
    );
  });

  it('says it is unavailable, with the switch off, when push is off on the server', async () => {
    const {push} = setup({keyStatus: 404});
    await mount();

    expect(root().textContent).toContain('Not available here');
    expect(toggle()?.disabled).toBe(true);
    expect(toggle()?.getAttribute('aria-checked')).toBe('false');
    expect(push.matchesKey).not.toHaveBeenCalled();
  });

  it('says it is unavailable where push is unsupported, without calling the server', async () => {
    const {push, fetchMock} = setup({supported: false});
    await mount();

    expect(root().textContent).toContain('Not available here');
    expect(toggle()?.disabled).toBe(true);
    expect(push.matchesKey).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
