import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {describe, expect, it} from 'vitest';

import {HealthService} from './health.service';

describe('HealthService.reload', () => {
  it('makes every reader fetch again and settles only once the new rows have landed', async () => {
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    const http = TestBed.inject(HttpTestingController);
    const loads: string[] = [];
    const service = TestBed.inject(HealthService);
    const reader = service.poll().subscribe(load => loads.push(load.kind));
    await new Promise(resolve => setTimeout(resolve, 0)); // the poll's first tick
    http.expectOne(req => req.url === '/api/fleet/metrics').flush({rows: []});

    let settled = false;
    const done = service.reload().then(() => {
      settled = true;
    });
    const again = http.expectOne(req => req.url === '/api/fleet/metrics');
    await Promise.resolve();
    expect(settled).toBe(false);

    again.flush({rows: []});
    await done;
    expect(settled).toBe(true);
    expect(loads).toEqual(['loading', 'ok', 'ok']);
    reader.unsubscribe();
  });
});
