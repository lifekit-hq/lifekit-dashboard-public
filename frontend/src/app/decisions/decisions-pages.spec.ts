import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection, type Type} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router} from '@angular/router';
import {afterEach, beforeEach, vi} from 'vitest';

import fixture from '../fleet/testing/fleet-summary.json';
import statusPage from '../fleet/testing/fleet-summary-status-page.json';
import twoHomes from '../fleet/testing/fleet-summary-two-homes.json';
import {DecisionPageComponent} from './decision-page.component';
import {DecisionsPageComponent} from './decisions-page.component';

describe('decisions pages', () => {
  let http: HttpTestingController;
  async function open(
    component: Type<unknown>,
    id: string,
    body: object,
    status = 200,
    home?: string
  ): Promise<HTMLElement> {
    const view = TestBed.createComponent(component);
    if (id) {
      view.componentRef.setInput('id', id);
    }
    if (home) {
      view.componentRef.setInput('home', home);
    }
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne('/api/fleet').flush(body, {status, statusText: String(status)});
    await vi.advanceTimersByTimeAsync(0);
    await view.whenStable();
    return view.nativeElement as HTMLElement;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['list', DecisionsPageComponent],
    ['page', DecisionPageComponent],
  ])(
    'shows the library loading skeleton on the decision %s until the summary arrives',
    async (_, component) => {
      const view = TestBed.createComponent(component as Type<unknown>);
      // The page-shaped skeleton is drawn at once, in the page column, not behind a show delay.
      await vi.advanceTimersByTimeAsync(0);
      const skeleton = (): Element | null =>
        (view.nativeElement as HTMLElement).querySelector('cmn-page cmn-skeleton');

      expect(skeleton()).not.toBeNull();
      expect((view.nativeElement as HTMLElement).querySelector('cmn-async-state')).toBeNull();

      http.expectOne('/api/fleet').flush(fixture);
      await vi.advanceTimersByTimeAsync(0);

      expect(skeleton()).toBeNull();
    }
  );

  it('lists every open decision, asked or not, each linking to its own page', async () => {
    const page = await open(DecisionsPageComponent, '', fixture);

    expect(page.textContent).toContain('Which export format should the ledger use?');
    expect(page.textContent).toContain('Pick the logo');
    expect(page.textContent).toContain('Unroutable item');
    expect(page.textContent).not.toContain('Weekly scout');
    expect(page.querySelector('a[href="/decisions/export-format"]')).not.toBeNull();
  });

  it('shows the week measures strip under the calls, even with none waiting', async () => {
    const page = await open(DecisionsPageComponent, '', {
      generated_epoch: 1,
      valid: true,
      status_page: statusPage.status_page,
    });

    expect(page.querySelector('lkd-decision-measures')?.textContent).toContain(
      'Reached you this week 7 / 10'
    );
    expect(page.textContent).toContain('Nothing waiting on you');
    // The strip comes after the list, and the Taken-for-you feed follows it as the register.
    const order = Array.from(
      page.querySelectorAll('lkd-decision-measures, cmn-async-state, lkd-taken')
    ).map(el => el.tagName.toLowerCase());
    expect(order).toEqual(['cmn-async-state', 'lkd-decision-measures', 'lkd-taken']);
    expect(page.querySelector('lkd-taken h2')?.textContent).toContain('Done without you');
  });

  it('shows the strip as unknown when the summary has no measures', async () => {
    const page = await open(DecisionsPageComponent, '', fixture);

    expect(page.querySelector('lkd-decision-measures')?.textContent).toContain(
      'Reached you this week unknown'
    );
  });

  it('says nothing is waiting when there are no asks', async () => {
    const page = await open(DecisionsPageComponent, '', {generated_epoch: 1, valid: true});

    expect(page.textContent).toContain('Nothing waiting on you');
  });

  it.each([
    [
      'empty list',
      DecisionsPageComponent,
      '',
      {generated_epoch: 1, valid: true},
      'See what is running',
      '/fleet',
    ],
    ['gone decision', DecisionPageComponent, 'gone', fixture, 'See open calls', '/decisions'],
  ])('gives the %s one next step', async (_, component, id, body, label, url) => {
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const page = await open(component as Type<unknown>, id, body);

    (
      Array.from(page.querySelectorAll('button')).find(
        b => b.textContent?.trim() === label
      ) as HTMLButtonElement
    ).click();

    expect(go).toHaveBeenCalledWith(url);
  });

  it('shows one ask on its page', async () => {
    const page = await open(DecisionPageComponent, 'export-format', fixture);

    expect(page.querySelectorAll('lkd-ask-card')).toHaveLength(1);
    expect(page.textContent).toContain('Recommended');
    expect(page.querySelector('cmn-tag')?.getAttribute('variant') ?? '').not.toBe('info');
  });

  it('says a decision is not open any more instead of showing a blank page', async () => {
    const page = await open(DecisionPageComponent, 'gone', fixture);

    expect(page.textContent).toContain('not open any more');
    // The back chevron is the shell's (route `parent`); the page has no back link of its own.
    expect(page.querySelector('a[href="/decisions"]')).toBeNull();
  });

  it('lists the same decision id from two homes as two asks, each on its own page', async () => {
    const page = await open(DecisionsPageComponent, '', twoHomes);

    expect(page.querySelectorAll('lkd-ask-row')).toHaveLength(3);
    expect(page.querySelector('a[href="/decisions/fm-vps/export-format"]')).not.toBeNull();
    expect(page.querySelector('a[href="/decisions/firstmate/export-format"]')).not.toBeNull();
  });

  it('opens the ask of the home in the route, not another home with the same id', async () => {
    const vps = await open(DecisionPageComponent, 'export-format', twoHomes, 200, 'fm-vps');
    expect(vps.textContent).toContain('Which export format should the ledger use?');
    expect(vps.textContent).not.toContain('weekly report');
  });

  it('shows a main-home ask read-only on its page, its options listed', async () => {
    const main = await open(DecisionPageComponent, 'export-format', twoHomes, 200, 'firstmate');
    expect(main.textContent).toContain('Which format should the weekly report use?');
    expect(main.querySelector('[data-testid="answer-elsewhere"]')).not.toBeNull();
    expect(main.querySelectorAll('[data-testid="ask-options"] li')).toHaveLength(2);
    expect(main.querySelector('textarea, cmn-selectable-card')).toBeNull();
  });

  it('does not match a home-qualified ask from the legacy id-only route', async () => {
    // A complete summary, so "not open" is believable: the fixture's own invalid home would make
    // the miss unknown instead.
    const complete = {
      ...twoHomes,
      valid: true,
      homes: twoHomes.homes.map(h => ({...h, valid: true})),
    };
    const page = await open(DecisionPageComponent, 'export-format', complete);
    expect(page.textContent).toContain('not open any more');
  });

  it('says the list is unavailable when the summary cannot be read', async () => {
    const page = await open(DecisionsPageComponent, '', {}, 503);

    expect(page.textContent).toContain('unavailable');
  });

  it.each([
    ['list', DecisionsPageComponent, '', 'Nothing waiting on you'],
    ['page', DecisionPageComponent, 'export-format', 'not open any more'],
  ])(
    'never reads an unpublished summary as empty on the decision %s',
    async (_, component, id, emptyText) => {
      const page = await open(component as Type<unknown>, id, {status: 'missing'}, 404);

      expect(page.textContent).toContain('unavailable');
      expect(page.textContent).not.toContain(emptyText);
    }
  );

  describe.each([
    ['invalid', {valid: false}],
    ['unpublished home', {valid: true, homes: [{id: 'fm-vps', published: false}]}],
    ['invalid home', {valid: true, homes: [{id: 'fm-vps', published: true, valid: false}]}],
  ])('an %s summary', (_, extra) => {
    const body = {generated_epoch: 1, decisions_open: [], ...extra};

    it('is not read as "nothing waiting" on the decision list', async () => {
      const page = await open(DecisionsPageComponent, '', body);

      expect(page.textContent).toContain('unavailable');
      expect(page.textContent).not.toContain('Nothing waiting on you');
    });

    it('is not read as "not open any more" on the decision page', async () => {
      const page = await open(DecisionPageComponent, 'export-format', body, 200, 'fm-vps');

      expect(page.textContent).toContain('unavailable');
      expect(page.textContent).not.toContain('not open any more');
    });
  });

  describe('an empty list with partial contribution coverage and only finished work awaiting merge', () => {
    const inFlight = {kind: 'terminal_in_flight', ids: ['t1']};
    const body = {
      generated_epoch: 1,
      valid: false,
      invalidity: inFlight,
      contributions: {complete: false},
      decisions_open: [],
      homes: [{id: 'fm-vps', published: true, valid: false, invalidity: inFlight}],
    };

    it('reads as "nothing waiting" on the decision list', async () => {
      const page = await open(DecisionsPageComponent, '', body);

      expect(page.textContent).toContain('Nothing waiting on you');
    });

    it('reads as "not open any more" on the decision page', async () => {
      const page = await open(DecisionPageComponent, 'gone', body, 200, 'fm-vps');

      expect(page.textContent).toContain('not open any more');
    });
  });

  it('keeps a listed ask visible when the summary is incomplete', async () => {
    const page = await open(DecisionsPageComponent, '', {...fixture, valid: false});

    expect(page.textContent).toContain('Which export format should the ledger use?');
  });

  it('says a decision is gone when only another home is incomplete', async () => {
    const page = await open(
      DecisionPageComponent,
      'gone',
      {
        generated_epoch: 1,
        valid: true,
        decisions_open: [],
        homes: [
          {id: 'fm-vps', published: true, valid: true},
          {id: 'firstmate', published: false},
        ],
      },
      200,
      'fm-vps'
    );

    expect(page.textContent).toContain('not open any more');
  });

  it.each([
    ['list', DecisionsPageComponent, '', 'Nothing waiting on you'],
    ['page', DecisionPageComponent, 'export-format', 'not open any more'],
  ])(
    'shows the offline state, not empty, on the decision %s when the first request fails',
    async (_, component, id, emptyText) => {
      const view = TestBed.createComponent(component as Type<unknown>);
      if (id) {
        view.componentRef.setInput('id', id);
      }
      await vi.advanceTimersByTimeAsync(0);
      http.expectOne('/api/fleet').error(new ProgressEvent('error'));
      await vi.advanceTimersByTimeAsync(0);
      await view.whenStable();

      const page = view.nativeElement as HTMLElement;
      expect(page.textContent).toContain("You're offline");
      expect(page.textContent).not.toContain(emptyText);
    }
  );

  it('keeps the listed asks under an error banner when a refresh fails after a good load', async () => {
    const view = TestBed.createComponent(DecisionsPageComponent);
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne('/api/fleet').flush(fixture);
    await vi.advanceTimersByTimeAsync(30_000);
    http.expectOne('/api/fleet').flush({}, {status: 503, statusText: '503'});
    await vi.advanceTimersByTimeAsync(0);
    await view.whenStable();

    const page = view.nativeElement as HTMLElement;
    expect(page.textContent).toContain('Decisions are unavailable right now.');
    expect(page.textContent).toContain('Which export format should the ledger use?');
  });
});
