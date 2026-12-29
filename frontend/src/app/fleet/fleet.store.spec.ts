import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {describe, expect, it} from 'vitest';

import {FleetStore} from './fleet.store';

describe('FleetStore.reload', () => {
  it('fetches again and settles only once the new summary has landed (the pull indicator waits on it)', async () => {
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    const http = TestBed.inject(HttpTestingController);
    const store = TestBed.inject(FleetStore);
    expect(store.load().kind).toBe('loading');
    await new Promise(resolve => setTimeout(resolve, 0)); // the poll's first tick
    http.expectOne('/api/fleet').flush({generated_epoch: 1, valid: true});

    let settled = false;
    const done = store.reload().then(() => {
      settled = true;
    });
    const again = http.expectOne('/api/fleet');
    await Promise.resolve();
    expect(settled).toBe(false);

    again.flush({generated_epoch: 2, valid: true});
    await done;
    expect(settled).toBe(true);
  });
});
