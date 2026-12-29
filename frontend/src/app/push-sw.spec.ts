import {readFileSync} from 'node:fs';
import {join} from 'node:path';

import {vi} from 'vitest';

// Runs public/push-sw.js against a fake service-worker global and drives its `push` and
// `notificationclick` handlers directly.
const source = readFileSync(join(process.cwd(), 'public', 'push-sw.js'), 'utf8');

type Handler = (event: unknown) => void;

function loadWorker({windows = [] as unknown[]} = {}) {
  const handlers: Record<string, Handler> = {};
  const self = {
    addEventListener: (type: string, fn: Handler) => (handlers[type] = fn),
    location: new URL('https://dash.example.ts.net:18790/sw.js'),
    registration: {
      scope: 'https://dash.example.ts.net:18790/',
      showNotification: vi.fn().mockResolvedValue(undefined),
    },
    clients: {
      matchAll: vi.fn().mockResolvedValue(windows),
      openWindow: vi.fn().mockResolvedValue(null),
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the worker is plain JS run against a fake global
  new Function('self', source)(self);
  return {self, handlers};
}

async function dispatch(handler: Handler, event: object) {
  let done: Promise<unknown> = Promise.resolve();
  handler({...event, waitUntil: (p: Promise<unknown>) => (done = p)});
  await done;
}

function pushEvent(payload: unknown) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return {data: {json: () => JSON.parse(text), text: () => text}};
}

function clickEvent(data: unknown) {
  return {notification: {data, close: vi.fn()}};
}

describe('push service worker', () => {
  it('shows the task name and its one line, tagged per task', async () => {
    const {self, handlers} = loadWorker();

    await dispatch(
      handlers['push'],
      pushEvent({
        title: 'Ship: ledger',
        body: 'Blocked: waiting on CI',
        url: '/#fleet',
        tag: 'task-t1',
      })
    );

    expect(self.registration.showNotification).toHaveBeenCalledWith('Ship: ledger', {
      body: 'Blocked: waiting on CI',
      icon: '/icon-192.png',
      data: {url: '/#fleet'},
      tag: 'task-t1',
      renotify: true,
    });
  });

  it('still shows something for a payload that is not JSON', async () => {
    const {self, handlers} = loadWorker();

    await dispatch(handlers['push'], pushEvent('plain words'));

    expect(self.registration.showNotification).toHaveBeenCalledWith('Lifekit', {
      body: 'plain words',
      icon: '/icon-192.png',
      data: {url: '/#fleet'},
    });
  });

  it('opens a decision board in a new window', async () => {
    const {self, handlers} = loadWorker();
    const event = clickEvent({url: 'http://lifekit-vps.example.ts.net:4387/session/abc'});

    await dispatch(handlers['notificationclick'], event);

    expect(event.notification.close).toHaveBeenCalled();
    expect(self.clients.openWindow).toHaveBeenCalledWith(
      'http://lifekit-vps.example.ts.net:4387/session/abc'
    );
  });

  it.each([['javascript:alert(1)'], [undefined]])('sends %s to the fleet view', async url => {
    const {self, handlers} = loadWorker();

    await dispatch(handlers['notificationclick'], clickEvent({url}));

    expect(self.clients.openWindow).toHaveBeenCalledWith(
      'https://dash.example.ts.net:18790/#fleet'
    );
  });

  it('reuses an open dashboard window for the fleet view', async () => {
    const focus = vi.fn().mockResolvedValue(undefined);
    const win = {navigate: vi.fn().mockResolvedValue({focus}), focus};
    const {self, handlers} = loadWorker({windows: [win]});

    await dispatch(handlers['notificationclick'], clickEvent({url: '/#fleet'}));

    expect(win.navigate).toHaveBeenCalledWith('https://dash.example.ts.net:18790/#fleet');
    expect(focus).toHaveBeenCalled();
    expect(self.clients.openWindow).not.toHaveBeenCalled();
  });
});
