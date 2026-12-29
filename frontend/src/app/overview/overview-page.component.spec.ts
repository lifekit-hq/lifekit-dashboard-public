import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {afterEach, beforeEach, vi} from 'vitest';

import statusPage from '../fleet/testing/fleet-summary-status-page.json';
import {OverviewPageComponent} from './overview-page.component';

const GENERATED = 1_000_000;

describe('OverviewPageComponent', () => {
  let http: HttpTestingController;
  let view: ComponentFixture<OverviewPageComponent>;
  const root = (): HTMLElement => view.nativeElement as HTMLElement;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime((GENERATED + 60) * 1000);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    view = TestBed.createComponent(OverviewPageComponent);
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne('/api/fleet').flush(statusPage);
    http
      .match(req => req.url === '/api/fleet/quota')
      .forEach(r => r.flush({}, {status: 503, statusText: 'x'}));
    await vi.advanceTimersByTimeAsync(0);
    await view.whenStable();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows a row for every domain and says "No data source" for the ones nothing feeds', () => {
    const rows = root().querySelectorAll('[data-testid="overview-rows"] > li');
    expect(rows.length).toBe(14);
    expect(root().querySelectorAll('[data-testid="no-source"]').length).toBe(4);
    expect(root().querySelector('[data-testid="domain-clip-channel-a"]')?.textContent).toContain(
      'No data source'
    );
  });

  it('shows four cells on a domain with data and the allowance in the strip', () => {
    expect(root().querySelectorAll('[data-testid^="dashboard-"]').length).toBe(4);
    expect(root().querySelector('[data-testid="overview-quota"]')?.textContent).toContain('Week');
  });

  it('offers Open board on a cell whose lead record has an address, and nowhere else', async () => {
    const board = 'http://dashboard-host.example.ts.net:4387/session/12b5d64c38b4ae60';
    const summary = structuredClone(statusPage) as unknown as {
      status_page: {records: Record<string, unknown>[]};
    };
    summary.status_page.records = [
      {
        id: 'iss-ld-1',
        home_id: 'fm-vps',
        title: 'Show the board',
        state: 'in_flight',
        repo: 'lifekit-dashboard',
        open_url: board,
      },
    ];
    await vi.advanceTimersByTimeAsync(30_000);
    http.expectOne('/api/fleet').flush(summary);
    http
      .match(req => req.url === '/api/fleet/quota')
      .forEach(r => r.flush({}, {status: 503, statusText: 'x'}));
    await vi.advanceTimersByTimeAsync(0);
    await view.whenStable();

    const links = root().querySelectorAll<HTMLAnchorElement>('[data-testid="open-board"]');
    expect(links.length).toBe(1);
    expect(links[0].href).toBe(board);
    expect(links[0].closest('[data-testid="domain-dashboard"]')).not.toBeNull();
  });
});
