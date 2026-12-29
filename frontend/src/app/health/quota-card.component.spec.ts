import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {provideServiceWorker} from '@angular/service-worker';
import {afterEach, beforeEach, vi} from 'vitest';

import type {QuotaPayload, QuotaRow} from './quota.model';
import {QuotaCardComponent} from './quota-card.component';

const NOW_ISO = '2026-10-17T12:00:00Z';
const NOW = Date.parse(NOW_ISO) / 1000;
const HOUR = 3600;

function sample(slot: number, ts: number, week: number | null): QuotaRow {
  const none = {percent_used: null, resets_at: null};
  return {
    ts,
    slot,
    five_hour: week === null ? none : {percent_used: 25, resets_at: '2026-10-17T15:10:00Z'},
    seven_day: week === null ? none : {percent_used: week, resets_at: '2026-10-19T06:00:00Z'},
    fable_week: week === null ? none : {percent_used: 3, resets_at: '2026-10-19T06:00:00Z'},
  };
}

function payload(over: Partial<QuotaPayload> = {}): QuotaPayload {
  return {
    schema: 'fleet-quota.v1',
    status: 'ok',
    now: NOW,
    days: 16,
    history_stale: false,
    rows: [
      sample(1, NOW - HOUR, 77),
      sample(1, NOW, 78),
      sample(3, NOW, null),
      sample(4, NOW, null),
    ],
    snapshot: null,
    ...over,
  };
}

describe('QuotaCardComponent', () => {
  let http: HttpTestingController;
  let view: ComponentFixture<QuotaCardComponent>;

  const root = (): HTMLElement => view.nativeElement as HTMLElement;
  const text = (): string => root().textContent?.replace(/\s+/g, ' ') ?? '';
  const note = (): string =>
    root().querySelector('[data-testid="quota-note"]')?.textContent?.trim() ?? '';
  const accountRows = (): HTMLElement[] =>
    Array.from(root().querySelectorAll<HTMLElement>('[data-testid^="quota-account-"]'));

  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    await view.whenStable();
  }

  async function reply(body: object, status = 200): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    http
      .expectOne(r => r.url === '/api/fleet/quota')
      .flush(body, {status, statusText: String(status)});
    await settle();
  }

  function create(size: 'compact' | 'full'): void {
    view = TestBed.createComponent(QuotaCardComponent);
    view.componentRef.setInput('size', size);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW_ISO));
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideServiceWorker('sw.js', {enabled: false}),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows a readable account with its used share and forecast, and unreadable slots as unreadable', async () => {
    create('full');
    await reply(payload());

    expect(text()).toContain('Slot 1');
    expect(text()).toContain('78% used');
    expect(text()).toContain('runs out');
    const slot3 = root().querySelector('[data-testid="quota-account-3"]');
    expect(slot3?.textContent).toContain('unreadable');
    expect(slot3?.textContent).not.toContain('0%');
    expect(root().querySelector('[data-testid="quota-account-4"]')?.textContent).toContain(
      'unreadable'
    );
  });

  it('draws the five-hour window as a small bar at full size only', async () => {
    create('full');
    await reply(payload());
    const bar = root().querySelector<HTMLElement>('[data-testid="five-hour-bar"]');
    expect(bar?.getAttribute('aria-valuenow')).toBe('25');
    expect(text()).toContain('resets');
  });

  it('folds the unreadable slots into one row in the compact size and links to the Pace page', async () => {
    create('compact');
    await reply(payload());

    expect(root().querySelector('[data-testid="five-hour-bar"]')).toBeNull();
    expect(accountRows()).toHaveLength(2);
    expect(text()).toContain('Slots 3, 4');
    expect(root().querySelector('a[href="/pace"]')).not.toBeNull();
  });

  it('keeps its blocks while loading and says so in the reserved note line when nothing is published', async () => {
    create('compact');
    await settle();
    expect(root().querySelector('[data-testid="quota-note"]')).not.toBeNull();

    await reply(payload({status: 'empty', rows: []}));
    expect(accountRows()).toHaveLength(0);
    expect(note()).toBe('No allowance reading published yet.');
  });

  it('says the readings are old when the history is stale, with the numbers still shown', async () => {
    create('full');
    await reply(payload({status: 'stale', history_stale: true}));

    expect(note()).toContain('old');
    expect(text()).toContain('78% used');
  });

  it('says it is unavailable when the request fails and nothing was loaded', async () => {
    create('full');
    await reply({status: 'broken'}, 500);

    expect(note()).toBe('Allowance unavailable right now.');
  });

  it('keeps the last reading when a refresh fails', async () => {
    create('full');
    await reply(payload());

    await vi.advanceTimersByTimeAsync(300_000);
    http
      .expectOne(r => r.url === '/api/fleet/quota')
      .flush({status: 'broken'}, {status: 500, statusText: '500'});
    await settle();

    expect(text()).toContain('78% used');
    expect(note()).toBe('Showing the last reading; the refresh failed.');
  });

  it('names no account in its text', async () => {
    create('full');
    await reply(payload());

    expect(text()).not.toMatch(/@|acct|account_key/i);
  });
});
