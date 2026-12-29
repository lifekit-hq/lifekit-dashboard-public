import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {describe, expect, it} from 'vitest';

import {QuotaService} from './quota.service';

const PAYLOAD = {
  schema: 'fleet-quota.v1',
  status: 'ok',
  now: 1,
  days: 36,
  rows: [],
  snapshot: null,
};

describe('QuotaService.reload', () => {
  it('fetches the allowance again and settles only once the new reading has landed', async () => {
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    const http = TestBed.inject(HttpTestingController);
    const service = TestBed.inject(QuotaService);
    const reader = service.poll().subscribe();
    await new Promise(resolve => setTimeout(resolve, 0)); // the poll's first tick
    http.expectOne(req => req.url === '/api/fleet/quota').flush(PAYLOAD);

    let settled = false;
    const done = service.reload().then(() => {
      settled = true;
    });
    const again = http.expectOne(req => req.url === '/api/fleet/quota');
    await Promise.resolve();
    expect(settled).toBe(false);

    again.flush(PAYLOAD);
    await done;
    expect(settled).toBe(true);
    reader.unsubscribe();
  });
});
