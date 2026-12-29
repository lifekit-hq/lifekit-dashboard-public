import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {provideServiceWorker} from '@angular/service-worker';
import {CmnPullRefreshService} from '@lifekit-hq/ui';
import {afterEach, beforeEach, vi} from 'vitest';

import {type MetricsRow, shiftDate} from './health.model';
import {HealthPageComponent} from './health-page.component';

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

describe('HealthPageComponent', () => {
  let http: HttpTestingController;
  let view: ComponentFixture<HealthPageComponent>;

  const root = (): HTMLElement => view.nativeElement as HTMLElement;
  const text = (testId: string): string =>
    root().querySelector(`[data-testid="${testId}"]`)?.textContent?.replace(/\s+/g, ' ').trim() ??
    '';

  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    await view.whenStable();
  }

  async function reply(body: object, status = 200): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    http
      .expectOne(req => req.url === '/api/fleet/metrics' && req.params.get('days') === '36')
      .flush(body, {status, statusText: String(status)});
    await settle();
  }

  beforeEach(() => {
    // jsdom has no canvas: the charts skip drawing and keep their aria-label.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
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
    view = TestBed.createComponent(HealthPageComponent);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('draws the page-shaped skeleton until the first numbers arrive, then replaces it', async () => {
    await vi.advanceTimersByTimeAsync(0);
    await settle();

    expect(root().querySelector('cmn-page cmn-skeleton')).not.toBeNull();
    expect(root().querySelector('cmn-async-state')).toBeNull();

    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});

    expect(root().querySelector('cmn-page cmn-skeleton')).toBeNull();
    expect(root().querySelector('[data-testid="tile-first-try"]')).not.toBeNull();
  });

  it('shows a tile per target with its rolling value, last week and reading', async () => {
    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});

    expect(text('tile-first-try')).toContain('70.0%');
    expect(text('tile-first-try')).toContain('> 60%');
    expect(text('tile-fix-rounds')).toContain('0.40');
    expect(root().querySelector('[data-testid="tile-asks"]')).toBeNull();
    expect(text('tile-allowance')).toContain('52%');
    // A suggestion on the two targets only: the allowance has none.
    expect(root().querySelectorAll('[data-testid="reading"]')).toHaveLength(2);
    expect(
      root().querySelector('[data-testid="tile-allowance"] [data-testid="reading"]')
    ).toBeNull();
    expect(text('tile-allowance')).not.toMatch(/40-70|Target/);
    expect(root().querySelectorAll('[data-testid="trend"]')).toHaveLength(2);
  });

  it('lays the three target tiles in a three-column grid, with no empty fourth slot', async () => {
    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});

    const grid = root().querySelector('section[aria-label="Targets"] > div') as HTMLElement;
    expect(grid.classList.contains('xl:grid-cols-3')).toBe(true);
    expect(grid.classList.contains('xl:grid-cols-4')).toBe(false);
    expect(grid.children).toHaveLength(3);
  });

  it.each<[string, number, string, string]>([
    ['forecast to run out', 52, '100% used at reset', '0% at reset'],
    ['forecast to end short of the allowance', 8, '50% used at reset', '50% at reset'],
  ])(
    'shows the allowance tile of a week %s with its forecast and unused share, no verdict',
    async (_name, used, forecast, unused) => {
      const now = Date.parse('2026-10-13T09:00:00Z') / 1000;
      await vi.advanceTimersByTimeAsync(0);
      http
        .match(req => req.url === '/api/fleet/quota')
        .forEach(r =>
          r.flush({
            schema: 'fleet-quota.v1',
            status: 'ok',
            now,
            days: 36,
            history_stale: false,
            snapshot: null,
            rows: [
              {
                ts: now,
                slot: 1,
                five_hour: {percent_used: 10, resets_at: '2026-10-13T14:00:00Z'},
                seven_day: {percent_used: used, resets_at: '2026-10-19T06:00:00Z'},
                fable_week: {percent_used: 3, resets_at: '2026-10-19T06:00:00Z'},
              },
            ],
          })
        );
      await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});

      expect(text('tile-allowance')).toContain('52%');
      expect(text('forecast')).toBe(forecast);
      expect(text('unused')).toBe(unused);
      expect(text('tile-allowance')).not.toMatch(/adjust or act|keep|tighten/);
    }
  );

  it('draws unused allowance at each reset from the quota feed, after answer time', async () => {
    const reset = '2026-10-12T06:00:00Z';
    const end = Date.parse(reset) / 1000;
    await vi.advanceTimersByTimeAsync(0);
    http
      .match(req => req.url === '/api/fleet/quota')
      .forEach(r =>
        r.flush({
          schema: 'fleet-quota.v1',
          status: 'ok',
          now: Date.parse('2026-10-13T09:00:00Z') / 1000,
          days: 36,
          history_stale: false,
          snapshot: null,
          rows: [
            {
              ts: end - 3600,
              slot: 1,
              five_hour: {percent_used: 1, resets_at: null},
              seven_day: {percent_used: 81, resets_at: reset},
              fable_week: {percent_used: 1, resets_at: null},
            },
          ],
        })
      );
    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});

    const titles = Array.from(root().querySelectorAll('section[aria-label] > h3')).map(h =>
      h.textContent?.trim()
    );
    expect(titles).toContain('Unused allowance at each reset');
    expect(titles.indexOf('Median answer time')).toBeGreaterThan(-1);
    expect(titles.indexOf('Unused allowance at each reset')).toBe(
      titles.indexOf('Median answer time') + 1
    );
  });

  it('reads the oldest open call under the answer-time chart once the fleet summary is read', async () => {
    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});
    expect(root().textContent).not.toContain('Oldest open call');

    http
      .expectOne(req => req.url === '/api/fleet')
      .flush({
        generated_epoch: 1_790_000_000,
        decisions_open: [
          {id: 'd1', summary: 'Which one?', hold_age_days: 4.2, reason: 'x'},
          {id: 'd2', summary: 'And this?', hold_age_days: 1, reason: 'x'},
        ],
      });
    await settle();

    expect(root().querySelector('section[aria-label="Median answer time"]')?.textContent).toContain(
      'Oldest open call: 4 days.'
    );
  });

  it('does not say no call is open when the summary may miss items', async () => {
    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});

    http
      .expectOne(req => req.url === '/api/fleet')
      .flush({generated_epoch: 1_790_000_000, valid: false, decisions_open: []});
    await settle();

    const panel = root().querySelector('section[aria-label="Median answer time"]');
    expect(panel?.textContent).not.toContain('No call is open');
    expect(panel?.textContent).not.toContain('Oldest open call');
  });

  it('draws the three target panels and the numbers that have no target', async () => {
    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});

    for (const name of [
      'First-try pass',
      'Fix rounds per run',
      'Asks per day',
      'Weekly allowance',
      'Median answer time',
      'Weighted tokens per merged PR',
      'Stall task-hours per day',
    ]) {
      expect(root().querySelector(`section[aria-label="${name}"] lkd-metric-chart`)).not.toBeNull();
    }
  });

  it('has no tier chart, no memory chart and no avoidable-asks series; load is one line', async () => {
    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});

    expect(root().querySelector('section[aria-label="First-try pass by model tier"]')).toBeNull();
    expect(
      root().querySelector('section[aria-label="Peak workers and memory pressure"]')
    ).toBeNull();
    expect(text('pressure-line')).toBe('Load on Oct 13: most workers at once 3.');
    expect(root().textContent).not.toContain('Avoidable');
  });

  it('says there is no history yet when the series is empty, not an error', async () => {
    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: []});

    expect(root().textContent).toContain('No fleet history yet');
    expect(root().querySelector('[data-testid="tile-first-try"]')).toBeNull();
  });

  it('shows an error with Retry when the request fails', async () => {
    await reply({status: 'broken'}, 500);

    expect(root().textContent).toContain('Fleet history unavailable right now.');
  });

  it('pull to refresh reads the allowance card again with the numbers, and settles when both landed', async () => {
    // The page and its allowance card each poll the feed: two requests per read.
    const quota = (): ReturnType<HttpTestingController['match']> =>
      http.match(req => req.url === '/api/fleet/quota');
    const empty = {schema: 'fleet-quota.v1', status: 'empty', now: 0, days: 16, rows: []};
    await vi.advanceTimersByTimeAsync(0);
    quota().forEach(r => r.flush(empty));
    await reply({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});

    let settled = false;
    void TestBed.inject(CmnPullRefreshService)
      .refresh()
      .then(() => {
        settled = true;
      });
    const metrics = http.expectOne(req => req.url === '/api/fleet/metrics');
    const allowance = quota();
    metrics.flush({schema: 'fleet-metrics-daily.v1', days: 36, rows: rows()});
    await vi.advanceTimersByTimeAsync(1000);
    expect(settled).toBe(false);

    allowance.forEach(r => r.flush(empty));
    await vi.advanceTimersByTimeAsync(1000);
    await settle();
    expect(settled).toBe(true);
  });
});
