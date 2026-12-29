import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {provideServiceWorker} from '@angular/service-worker';
import {afterEach, beforeEach, vi} from 'vitest';

import {type MetricsRow, shiftDate} from './health.model';
import {PaceRailComponent} from './pace-rail.component';

function rows(): MetricsRow[] {
  return Array.from({length: 10}, (_, i): MetricsRow => {
    const date = shiftDate('2026-10-13', i - 9);
    return {
      date,
      home: 'fm-vps',
      partial: date === '2026-10-13',
      runs: 10,
      first_pass_runs: 7,
      fix_rounds: 4,
      merged_prs: 2,
      weighted_tokens: 3_000_000,
      stall_task_hours: 0.5,
      asks_new: {t0: 0, t1: 0, t2: 5, untiered: 0},
      ask_answer_hours_median: null,
      allowance_week_pct: date === '2026-10-13' ? 52 : null,
      five_hour_peak_pct: null,
      peak_workers: 3,
      mem_available_min: null,
      swap_used_max: null,
      psi_some_max: null,
    };
  });
}

describe('PaceRailComponent', () => {
  let http: HttpTestingController;
  let view: ComponentFixture<PaceRailComponent>;

  const root = (): HTMLElement => view.nativeElement as HTMLElement;
  const cardRows = (): HTMLElement[] =>
    Array.from(root().querySelectorAll<HTMLElement>('[data-testid^="pace-"]')).filter(
      el => el.tagName === 'LI'
    );
  const note = (): string => root().querySelector('[role="status"]')?.textContent?.trim() ?? '';

  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    await view.whenStable();
  }

  const metrics = (req: {url: string}): boolean => req.url === '/api/fleet/metrics';

  async function reply(body: object, status = 200): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne(metrics).flush(body, {status, statusText: String(status)});
    await settle();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-13T09:00:00Z'));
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
    view = TestBed.createComponent(PaceRailComponent);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps three fixed-height rows before, while and after the numbers load', async () => {
    await settle();
    expect(cardRows()).toHaveLength(3);
    expect(cardRows().every(r => r.className.includes('h-12'))).toBe(true);

    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});
    expect(cardRows()).toHaveLength(3);
    expect(cardRows().every(r => r.className.includes('h-12'))).toBe(true);
  });

  it('shows the three targets with their value, target and reading', async () => {
    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});

    const text = root().textContent?.replace(/\s+/g, ' ') ?? '';
    expect(text).toContain('70.0%');
    expect(text).toContain('Target > 60%');
    expect(text).toContain('52%');
    expect(root().querySelector('a[href="/pace"]')).not.toBeNull();
    // The two targets keep a trend line; the allowance row has none.
    expect(root().querySelectorAll('[data-testid="trend"]').length).toBeGreaterThanOrEqual(1);
    expect(root().querySelector('[data-testid="pace-allowance"] [data-testid="trend"]')).toBeNull();
  });

  describe('allowance tile against the quota feed', () => {
    // 27 hours into the week that resets Mon 2026-10-19 06:00 UTC, at the faked now.
    const NOW = Date.parse('2026-10-13T09:00:00Z') / 1000;
    const quota = (used: number): object => ({
      schema: 'fleet-quota.v1',
      status: 'ok',
      now: NOW,
      days: 16,
      history_stale: false,
      snapshot: null,
      rows: [
        {
          ts: NOW,
          slot: 1,
          five_hour: {percent_used: 10, resets_at: '2026-10-13T14:00:00Z'},
          seven_day: {percent_used: used, resets_at: '2026-10-19T06:00:00Z'},
          fable_week: {percent_used: 3, resets_at: '2026-10-19T06:00:00Z'},
        },
      ],
    });
    const allowance = (): string =>
      root().querySelector('[data-testid="pace-allowance"]')?.textContent?.replace(/\s+/g, ' ') ??
      '';

    async function replyBoth(feed: object): Promise<void> {
      await vi.advanceTimersByTimeAsync(0);
      http.expectOne(req => req.url === '/api/fleet/quota').flush(feed);
      await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});
    }

    it('shows the forecast at the reset and no verdict when the week is forecast to run out', async () => {
      await replyBoth(quota(52));

      expect(allowance()).toContain('52%');
      expect(allowance()).toContain('Forecast 100% at reset');
      expect(allowance()).not.toMatch(/adjust or act|keep|tighten|Target/);
    });

    it('shows the forecast of a slow week, again with no band and no verdict', async () => {
      await replyBoth(quota(8));

      expect(allowance()).toContain('Forecast 50% at reset');
      expect(allowance()).not.toMatch(/adjust or act|keep|tighten|Target/);
    });
  });

  it('says so in the reserved note line, without moving the rows, when there is no history', async () => {
    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: []});

    expect(cardRows()).toHaveLength(3);
    expect(note()).toBe('No history yet.');
  });

  it('keeps the note in the header row, so no empty line is left at the bottom of the card', async () => {
    const header = (): Element | null => root().querySelector('h2')?.parentElement ?? null;
    const list = (): Element | null => root().querySelector('section ul');

    // Numbers in: no note, and nothing reserved after the three rows.
    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});
    expect(note()).toBe('');
    expect(header()?.querySelector('[role="status"]')).not.toBeNull();
    expect(list()?.nextElementSibling).toBeNull();

    // A failed refresh: the note shows in that same header row, the rows stay.
    await vi.advanceTimersByTimeAsync(300_000);
    http.expectOne(metrics).flush({status: 'broken'}, {status: 500, statusText: '500'});
    await settle();
    expect(header()?.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      'Refresh failed; last numbers.'
    );
    expect(cardRows()).toHaveLength(3);
    expect(list()?.nextElementSibling).toBeNull();
  });

  it('says the numbers are unavailable when the request fails and nothing was loaded', async () => {
    await reply({status: 'broken'}, 500);

    expect(cardRows()).toHaveLength(3);
    expect(note()).toBe('Numbers unavailable right now.');
  });

  it('keeps the last numbers when a refresh fails', async () => {
    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});

    await vi.advanceTimersByTimeAsync(300_000);
    http.expectOne(metrics).flush({status: 'broken'}, {status: 500, statusText: '500'});
    await settle();

    expect(root().textContent).toContain('70.0%');
    expect(note()).toBe('Refresh failed; last numbers.');
  });
});
