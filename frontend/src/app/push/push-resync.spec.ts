import {signal} from '@angular/core';
import type {PushSubscriptionService} from '@lifekit-hq/core/pwa';
import {vi} from 'vitest';

import {resyncPushSubscription} from './push-resync';

// No real push service and no backend: PushSubscriptionService is a fake and the server a fetch
// stub, so this covers what the page re-registers and what it leaves alone.
const KEY = 'BAECAwQ';
const ENDPOINT = 'https://push.example.com/send/abc';
const SUBSCRIPTION = {endpoint: ENDPOINT, keys: {p256dh: 'p', auth: 'a'}};

function setup({
  existing = true,
  permission = 'granted' as NotificationPermission,
  matches = true,
  supported = true,
  keyStatus = 200,
  subscribeStatus = 204,
} = {}) {
  const push = {
    isSupported: signal(supported),
    permission: signal(permission),
    subscription: signal(existing ? {endpoint: ENDPOINT, toJSON: () => SUBSCRIPTION} : null),
    matchesKey: vi.fn().mockResolvedValue(matches),
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
  };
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
  const posts = (): [string, unknown][] =>
    fetchMock.mock.calls
      .filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST')
      .map(([url, init]) => [url as string, JSON.parse((init as RequestInit).body as string)]);
  const resync = (): Promise<void> =>
    resyncPushSubscription(push as unknown as PushSubscriptionService);
  return {push, posts, resync, fetchMock};
}

describe('resyncPushSubscription', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('re-sends a granted, already-held subscription once', async () => {
    const {posts, resync, push} = setup();

    await resync();

    expect(posts()).toEqual([['/api/push/subscribe', SUBSCRIPTION]]);
    expect(push.subscribe).not.toHaveBeenCalled();
    expect(push.unsubscribe).not.toHaveBeenCalled();
  });

  it.each([
    ['permission not asked yet', {permission: 'default' as NotificationPermission}],
    ['permission denied', {permission: 'denied' as NotificationPermission}],
    ['no subscription (push was off)', {existing: false}],
    ['a subscription made for a rotated key', {matches: false}],
    ['push off on the server', {keyStatus: 404}],
    ['push unsupported here', {supported: false}],
  ])('does nothing with %s', async (_name, options) => {
    const {posts, resync, push} = setup(options);

    await resync();

    expect(posts()).toEqual([]);
    expect(push.subscribe).not.toHaveBeenCalled();
    expect(push.unsubscribe).not.toHaveBeenCalled();
  });

  it('stays silent when the server refuses the subscription', async () => {
    const {posts, resync} = setup({subscribeStatus: 503});

    await expect(resync()).resolves.toBeUndefined();
    expect(posts()).toHaveLength(1);
  });

  it('stays silent when there is no backend', async () => {
    const {resync, fetchMock} = setup();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(resync()).resolves.toBeUndefined();
  });
});
