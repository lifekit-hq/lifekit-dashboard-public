import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {provideServiceWorker} from '@angular/service-worker';
import {afterEach, beforeEach, vi} from 'vitest';

import {FleetPageComponent} from './fleet-page.component';
import fixture from './testing/fleet-summary.json';
import items from './testing/fleet-summary-items.json';
import pipeline from './testing/fleet-summary-pipeline.json';
import scheduled from './testing/fleet-summary-scheduled.json';
import stalled from './testing/fleet-summary-stalled.json';
import statusPage from './testing/fleet-summary-status-page.json';

const POLL_MS = 30_000;
const GENERATED = 1_000_000;

// Fixture JSON only: the tests never reach the live summary file.
describe('FleetPageComponent', () => {
  let http: HttpTestingController;
  let view: ComponentFixture<FleetPageComponent>;

  const root = (): HTMLElement => view.nativeElement as HTMLElement;
  const region = (name: string): HTMLElement =>
    root().querySelector<HTMLElement>(`section[aria-label="${name}"]`) as HTMLElement;
  const health = (): string =>
    root().querySelector('[data-testid="health"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    await view.whenStable();
  }

  async function poll(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
  }

  async function reply(body: object, status = 200): Promise<void> {
    await poll();
    http.expectOne('/api/fleet').flush(body, {status, statusText: String(status)});
    await settle();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime((GENERATED + 60) * 1000);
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
    view = TestBed.createComponent(FleetPageComponent);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('draws the page-shaped skeleton at once until the first summary arrives', async () => {
    await poll();
    await settle();

    expect(root().querySelector('cmn-page cmn-skeleton')).not.toBeNull();
    expect(root().querySelector('cmn-async-state')).toBeNull();

    http.expectOne('/api/fleet').flush(fixture);
    await vi.advanceTimersByTimeAsync(0);

    expect(root().querySelector('cmn-page cmn-skeleton')).toBeNull();
  });

  it('puts the running work in Now and the calls in Needs you', async () => {
    await reply(fixture);

    expect(region('Needs you').textContent).toContain('Which export format should the ledger use?');
    expect(region('Needs you').textContent).toContain('Pick the logo');
    expect(region('Needs you').textContent).toContain('Unroutable item');
    expect(region('Now').textContent).toContain('Edge IdP');
    expect(region('Now').textContent).toContain('11m');
    expect(region('Now').textContent).toContain('working');
    const button = region('Now').querySelector('[data-testid="open-board"]');
    expect(button?.textContent).toContain('Open board');
    expect(button?.getAttribute('title')).toBe('https://boards.example/scout-a');
  });

  it('shows This week first, then the sections in the status page order, the Pace rail last', async () => {
    await reply(fixture);

    const labels = Array.from(root().querySelectorAll('section[aria-label]')).map(s =>
      s.getAttribute('aria-label')
    );
    expect(labels).toEqual([
      'This week',
      'Freshness',
      'Needs you',
      'Now',
      'Queue runway',
      'Projects',
      'Next',
      'Delivered',
      'Decisions delivered',
      'Taken for you',
      'Parked',
      'Queues',
      'Scheduled',
      'Daily journal',
      'Intake',
      'How it works',
      'Pace',
      'Allowance',
    ]);
  });

  it('leads with This week: each ranked goal, its landed count and its outcome lines', async () => {
    await reply(statusPage);

    const week = region('This week');
    expect(root().querySelector('section[aria-label]')).toBe(week);
    const goals = Array.from(week.querySelectorAll('[data-testid="week-goal"]'));
    expect(goals.map(g => g.querySelector('[data-testid="week-goal-name"]')?.textContent)).toEqual([
      'Focus area',
      'Finance',
      'Basket',
    ]);
    expect(week.querySelectorAll('[data-testid="week-outcome"]').length).toBe(3);
    // The silent goal keeps its zero in the same place.
    expect(goals[2].querySelector('[data-testid="week-goal-count"]')?.textContent).toBe('0');
    expect(week.textContent).not.toMatch(/\b(working|queued|held|stalled|fm-vps|firstmate)\b/);
  });

  it('says the publisher has not published goal outcomes when the key is missing', async () => {
    await reply(fixture);

    const week = region('This week');
    expect(week.querySelector('[data-testid="week-missing"]')?.textContent?.trim()).toBe(
      'The publisher has not published goal outcomes yet.'
    );
    expect(week.querySelector('[data-testid="week-goal"]')).toBeNull();
  });

  function stalledHeader(): string | undefined {
    return region('Stalled').querySelector('button .text-cmn-xs')?.textContent?.trim();
  }

  it('shows a Stalled group per owner beside Parked from the publisher stalled keys', async () => {
    await reply(stalled);

    const group = region('Stalled');
    expect(group).not.toBeNull();
    expect(group.querySelectorAll('[data-testid="stalled-group"]').length).toBe(3);
    expect(group.querySelectorAll('[data-testid="stalled-row"]').length).toBe(4);
    expect(stalledHeader()).toBe('4');
    expect(group.textContent).toContain('No change for 9 days, past 7 days');
    expect(
      group.querySelector<HTMLAnchorElement>('a[href^="https://github.com/"]')?.textContent?.trim()
    ).toBe('Old issue that nobody touched');
    // Beside Parked, in the same place in the page; no new panel, no notification.
    const labels = Array.from(root().querySelectorAll('section[aria-label]')).map(s =>
      s.getAttribute('aria-label')
    );
    expect(labels.indexOf('Stalled')).toBe(labels.indexOf('Parked') - 1);
    // Four stalled items, none of them a blocked worker of this fixture's: no double count.
    expect(health()).toContain('tasks are stuck');
  });

  it('shows no Stalled group when the summary has no stalled keys', async () => {
    await reply(statusPage);

    expect(root().querySelector('section[aria-label="Stalled"]')).toBeNull();
  });

  it('lists the open items by owner and says which sources were not read', async () => {
    await reply({...statusPage, status_page: {...statusPage.status_page, ...items.status_page}});

    const open = region('Open items');
    expect(open.querySelectorAll('[data-testid="item-group"]').length).toBe(3);
    expect(open.querySelectorAll('[data-testid="item-row"]').length).toBe(3);
    expect(open.textContent).toContain('finance-db');
    expect(open.textContent).toContain('jobq · queued');
    expect(open.querySelector('[data-testid="item-source-unread"]')?.textContent?.trim()).toBe(
      'needs you not read: needs-you ledger missing'
    );
  });

  it('shows Open items as - with no empty line when the list is empty but a source is unread', async () => {
    await reply({
      ...statusPage,
      status_page: {...statusPage.status_page, ...items.status_page, items: []},
    });

    const open = region('Open items');
    expect(open.querySelectorAll('[data-testid="item-row"]').length).toBe(0);
    expect(open.querySelector('[data-testid="item-source-unread"]')?.textContent?.trim()).toBe(
      'needs you not read: needs-you ledger missing'
    );
    expect(open.querySelector('button .text-cmn-xs')?.textContent?.trim()).toBe('-');
    expect(open.textContent).not.toContain('No open items.');
  });

  it('keeps Stalled visible with a not-read line per unread source when nothing stalled', async () => {
    await reply({...statusPage, status_page: {...statusPage.status_page, ...items.status_page}});

    const lines = Array.from(
      region('Stalled').querySelectorAll('[data-testid="stalled-source-unread"]'),
      e => e.textContent?.trim()
    );
    expect(lines).toEqual([
      'a2a not read: no relay or session records reachable',
      'scout not read: FLEET_SCOUT_STATE is not set',
    ]);
    expect(region('Stalled').querySelectorAll('[data-testid="stalled-row"]').length).toBe(0);
    expect(stalledHeader()).toBe('-');
  });

  it('says Stalled and Open items are unavailable when their sources map is null', async () => {
    await reply({
      ...statusPage,
      status_page: {
        ...statusPage.status_page,
        stalled: null,
        stalled_sources: null,
        items: null,
        item_sources: null,
        errors: ['stalled file unreadable'],
      },
    });

    expect(
      region('Stalled').querySelector('[data-testid="stalled-source-unread"]')?.textContent?.trim()
    ).toBe('Unavailable: stalled file unreadable.');
    expect(
      region('Open items').querySelector('[data-testid="item-source-unread"]')?.textContent?.trim()
    ).toBe('Unavailable: stalled file unreadable.');
    expect(region('Open items').textContent).not.toContain('No open items.');
    expect(stalledHeader()).toBe('-');
  });

  it('shows the Queues table by stage from the status page, an unread queue as dashes', async () => {
    await reply({...fixture, status_page: pipeline.status_page});

    const queues = region('Queues');
    expect(queues.querySelectorAll('[data-testid="pipeline-stage"]').length).toBe(6);
    expect(queues.querySelectorAll('[data-testid="pipeline-row"]').length).toBe(8);
    expect(queues.querySelector('[data-unread]')?.textContent).toContain('Not read: unrouted');
  });

  it('says the Queues group is unavailable when the status page has no pipeline', async () => {
    await reply(fixture);

    expect(region('Queues').querySelector('[data-testid="unavailable"]')?.textContent).toContain(
      'has not published the status page'
    );
  });

  it('shows the Scheduled group from the summary, soonest next run first', async () => {
    await reply(scheduled);

    const rows = region('Scheduled').querySelectorAll('[data-testid="scheduled-row"]');
    expect(rows.length).toBe(5);
    expect(rows[0].textContent).toContain('lifekit-fleet-publisher.timer');
    expect(region('Scheduled').querySelector('[data-flag="failed"]')?.textContent).toContain(
      'Last run failed: error'
    );
  });

  it('says the Scheduled group is unavailable when the summary has no scheduled list', async () => {
    await reply(fixture);

    expect(region('Scheduled').querySelector('[data-testid="unavailable"]')?.textContent).toContain(
      'has not published the scheduled list'
    );
  });

  it('says each status page section is unavailable when the summary has no status_page', async () => {
    await reply(fixture);

    for (const name of ['Projects', 'Next', 'Intake', 'How it works']) {
      expect(region(name).querySelector('[data-testid="unavailable"]')?.textContent?.trim()).toBe(
        'Unavailable: the fleet publisher has not published the status page.'
      );
    }
    // The sections built from the summary's own lists keep working.
    expect(region('Next').textContent).toContain('Weekly scout');
    expect(region('Delivered').querySelectorAll('a[href]').length).toBeGreaterThan(0);
  });

  it('shows the queue runway from the summary, and says when its block is stale', async () => {
    const runway = {
      schema: 'fleet-queue-runway.v1',
      computed_epoch: GENERATED,
      workable_queue: 110,
      yield_per_percent: 1.203,
      capacity: 79.4,
      balance: -30.6,
      clear_by_epoch: Date.parse('2026-12-25T00:49:29Z') / 1000,
      clear_by_state: 'forecast',
      host_steps_waiting: 28,
      inputs: {weekly_percent_left: 66},
      unknown: {},
    };
    await reply({...fixture, queue_runway: runway});

    const card = region('Queue runway');
    const text = (id: string): string =>
      card.querySelector(`[data-testid="${id}"]`)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    expect(text('runway-balance')).toContain('31 items carried into next week');
    expect(text('runway-clear-by')).toContain('Fri 25 Dec');
    expect(text('runway-w')).toBe('W 110');
    expect(text('runway-c')).toBe('C 79');
    expect(text('runway-host-steps')).toContain('28 host steps waiting for hands');
    expect(text('runway-computed')).toBe('Computed 1m ago');

    // The next poll brings the same block, now 20 minutes old.
    vi.setSystemTime((GENERATED + 20 * 60) * 1000);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    http.expectOne('/api/fleet').flush({...fixture, queue_runway: runway});
    await settle();
    expect(text('runway-computed')).toContain('Stale: computed 20m ago');
  });

  it('reads unknown, never 0, when the summary has no queue runway', async () => {
    await reply(fixture);

    const card = region('Queue runway');
    expect(card.querySelector('[data-testid="runway-balance"]')?.textContent).toContain('unknown');
    expect(card.querySelector('[data-testid="runway-host-steps"]')?.textContent).toContain(
      'unknown'
    );
    expect(card.textContent).not.toMatch(/\b0\b/);
    expect(card.querySelector('[data-testid="runway-reason"]')?.textContent).toContain(
      'has not published the queue runway'
    );
  });

  it('links the Grafana box dashboard in the header, labelled by its title, and nothing without one', async () => {
    await reply(statusPage);
    const link = root().querySelector<HTMLAnchorElement>('[data-testid="box-dashboard"]');
    expect(link?.textContent?.trim()).toBe('Box at a glance');
    expect(link?.getAttribute('href')).toBe('https://grafana.lifekit.example/d/lifekit-box');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');

    await vi.advanceTimersByTimeAsync(POLL_MS);
    await reply({...statusPage, status_page: {...statusPage.status_page, box_dashboard: null}});
    expect(root().querySelector('[data-testid="box-dashboard"]')).toBeNull();
  });

  it('shows no Capacity section and no self-check line', async () => {
    await reply(statusPage);
    expect(root().querySelector('section[aria-label="Capacity"]')).toBeNull();
    expect(root().querySelector('[data-testid="self-check"]')).toBeNull();
  });

  it("renders every status page section from the publisher's status_page", async () => {
    await reply(statusPage);

    const chips = Array.from(
      region('Freshness').querySelectorAll('[data-testid="freshness-chip"]')
    );
    expect(
      chips.map(c =>
        Array.from(c.querySelectorAll('span, button'))
          .map(x => x.textContent?.trim())
          .filter(Boolean)
      )
    ).toEqual([
      ['vps', 'valid', '· just now'],
      ['main', 'invalid, stale', '· 17m ago', '· started work with no worker record'],
      ['pc', 'idle', '· seen 6m ago'],
    ]);

    const projects = Array.from(region('Projects').querySelectorAll('[data-testid="project-row"]'));
    expect(projects.length).toBe(4);
    expect(projects[0].textContent?.replace(/\s+/g, ' ')).toContain(
      '0 in flight · 1 queued · 1 held · 2 open PRs'
    );
    expect(projects[0].textContent).toContain('Last landed: Publish the status page data');
    expect(projects[0].querySelector('a')?.getAttribute('href')).toBe(
      'https://github.com/lifekit-hq/lifekit-stack'
    );
    expect(projects[2].textContent).toContain('open PRs unknown');
    expect(projects[3].textContent).toContain('no project');
    expect(projects[3].textContent).not.toContain('open PRs');
    expect(projects[3].querySelector('[data-testid="no-project-records"]')?.textContent).toContain(
      '2 open without a repo'
    );

    expect(region('Next').querySelector('[data-testid="queue-line"]')?.textContent).toContain(
      '3 queued · 3 held (1 held item is a call above)'
    );
    expect(region('Next').textContent).toContain(
      'About a day at 2 merged a day, counting the 2 ready.'
    );
    expect(region('Next').querySelectorAll('[data-testid="queue-row"]').length).toBe(3);
    expect(region('Next').querySelector('[data-testid="unavailable"]')).toBeNull();

    (region('Parked').querySelector('button') as HTMLButtonElement).click();
    await settle();
    const parked = region('Parked').textContent ?? '';
    expect(parked).toContain('Waiting on someone outside');
    expect(parked).toContain('When the sheet API key is issued');
    expect(parked).toContain('Until 2026-11-03');
    // The open call is in Needs you, not parked.
    expect(parked).not.toContain('Vault minimum set');

    expect(region('Intake').textContent).toContain('2 waiting · 1 running · 5 done in 24 h');
    const how = Array.from(region('How it works').querySelectorAll('a')).map(a =>
      a.textContent?.trim()
    );
    expect(how).toEqual(['A task from queue to merge']);
    // The library's link style (accent colour), not plain text; a heading stays unstyled.
    for (const a of Array.from(region('How it works').querySelectorAll('a'))) {
      expect(a.classList.contains('cmn-link')).toBe(true);
    }
    expect(region('How it works').querySelector('h2')?.classList.contains('cmn-link')).toBe(false);
  });

  it('marks only the missing part unavailable, with the errors line', async () => {
    await reply({
      ...statusPage,
      status_page: {
        ...statusPage.status_page,
        intake: null,
        errors: ['intake depth unreadable (OSError)'],
      },
    });

    expect(region('Intake').textContent).toContain(
      'Unavailable: intake depth unreadable (OSError).'
    );
    expect(region('Projects').querySelector('[data-testid="unavailable"]')).toBeNull();
  });

  it('folds the counts into one fixed-height status line', async () => {
    await reply(fixture);

    const strip = root().querySelector('[data-testid="strip"]') as HTMLElement;
    expect(strip.className).toContain('h-10');
    expect(strip.querySelector('[data-testid="strip-working"]')?.textContent).toContain(
      '1 working'
    );
    expect(strip.querySelector('[data-testid="strip-calls"]')?.textContent).toContain('4 need you');
    expect(root().querySelector('[aria-label="Counts"]')).toBeNull();
  });

  it('shows each home as a state and last seen, never as a count', async () => {
    await reply({
      ...fixture,
      homes: [
        {id: 'fm-vps', published: true, valid: true, generated_epoch: GENERATED + 50},
        {id: 'firstmate', published: true, valid: true, generated_epoch: GENERATED + 50},
        {id: 'pc', published: true, valid: true, generated_epoch: GENERATED + 50},
      ],
      landed: [...fixture.landed],
    });

    const homes = Array.from(root().querySelectorAll('[data-testid="strip-home"]'));
    expect(homes.map(h => h.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'vps idleidle',
      'main idleidle',
      'pc idleidle',
    ]);
    expect(homes[2].getAttribute('title')).toMatch(/^pc idle, last seen /);
    expect(homes.every(h => !/\d/.test(h.textContent ?? ''))).toBe(true);
  });

  it('lists every open call under a plain Needs you heading on a Wednesday', async () => {
    vi.setSystemTime(Date.UTC(2026, 9, 21, 9, 0, 0));
    await reply(fixture);

    expect(region('Needs you').querySelectorAll('lkd-ask-row').length).toBe(4);
    expect(region('Needs you').querySelector('h2')?.textContent?.trim()).toBe('Needs you');
    expect(root().querySelector('[data-testid="due-label"]')).toBeNull();
  });

  it('keeps held items out of Needs you and parks them behind a collapsed Parked', async () => {
    await reply(fixture);

    expect(region('Needs you').textContent).not.toContain('Weekly scout');
    const toggle = region('Parked').querySelector('button') as HTMLButtonElement;
    const body = (): HTMLElement =>
      region('Parked').querySelector('[hidden], [id^="cmn-disclosure-row-"]') as HTMLElement;
    expect(toggle.textContent).toContain('7');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(body().hidden).toBe(true);
    toggle.click();
    await settle();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(body().hidden).toBe(false);
    expect(body().textContent).toContain('Waiting on proposals');
    expect(region('Parked').textContent).not.toContain('Weekly scout');
    expect(region('Parked').textContent).not.toContain('Unroutable item');
  });

  it('puts the dated and plain queue items in Next, dated first', async () => {
    await reply(fixture);

    const text = region('Next').textContent ?? '';
    expect(text).toContain('Weekly scout');
    expect(text).toContain('Just queued');
    expect(text.indexOf('Weekly scout')).toBeLessThan(text.indexOf('Just queued'));
    expect(text).not.toContain('External system hold');
  });

  it('shows five delivered rows, dims the one without a link and expands on request', async () => {
    await reply(fixture);

    const rows = (): number =>
      region('Delivered').querySelectorAll('a[href], [data-testid="landed-no-link"]').length;
    expect(rows()).toBe(5);
    expect(region('Delivered').querySelectorAll('[data-testid="landed-no-link"]').length).toBe(3);
    expect(region('Delivered').querySelectorAll('a[href]').length).toBe(2);
    expect(region('Delivered').textContent).not.toContain('Show all');
  });

  it('never prints run ids, task kinds or status words', async () => {
    await reply(fixture);

    const text = root().textContent ?? '';
    expect(text).not.toMatch(/01HZ|scout-a|run:|needs-decision|harness busy|waiting on CI/);
  });

  it('says there is nothing waiting when the summary has no asks', async () => {
    await reply({generated_epoch: GENERATED, valid: true, active_children: [], decisions_open: []});

    expect(region('Needs you').textContent).toContain('Nothing waiting on you.');
    expect(health()).toContain('Up to date');
  });

  it('renders every section on a feed without started_at, landed_at, priority or a pc home', async () => {
    await reply({
      generated_epoch: GENERATED,
      valid: true,
      active_children: [{id: 'a', state: 'working', name: 'Ship: a thing'}],
      queued: [{id: 'q', title: 'Next thing'}],
      landed: [{id: 'l', title: 'Done thing'}],
      decisions_open: [{id: 'd', summary: 'Create the account'}],
    });

    expect(region('Now').textContent).toContain('A thing');
    expect(region('Next').textContent).toContain('Next thing');
    expect(region('Delivered').textContent).toContain('Done thing');
    expect(region('Needs you').textContent).toContain('Create the account');
    expect(root().textContent).not.toMatch(/undefined|NaN|null/);
    expect(root().querySelectorAll('[data-testid="strip-home"]').length).toBe(1);
  });

  it('puts every problem on one health line instead of banners', async () => {
    await reply({...fixture, valid: false, reason: 'child ship-x has no backlog'});

    expect(health()).toContain('incomplete');
    expect(health()).toContain('1 task is stuck');
    expect(health()).not.toContain('ship-x');
    expect(root().querySelector('cmn-alert')).toBeNull();
    expect(region('Now').textContent).toContain('Edge IdP');
  });

  const callsInStrip = (): string | undefined =>
    root().querySelector('[data-testid="strip-calls"]')?.textContent?.replace(/\s+/g, ' ').trim();

  it.each([['valid:false', {valid: false}]])(
    'shows an unknown call count instead of 0 when the summary is %s',
    async (_, state) => {
      await reply({generated_epoch: GENERATED, ...state, active_children: [], decisions_open: []});

      expect(callsInStrip()).toBe('- need you');
      expect(health()).toContain('incomplete');
    }
  );

  it('keeps the call count known but the health line hedged when only contribution coverage is partial', async () => {
    await reply({
      generated_epoch: GENERATED,
      valid: true,
      contributions: {complete: false},
      active_children: [],
      decisions_open: [],
    });

    expect(callsInStrip()).toBe('0 need you');
    expect(health()).toContain('incomplete');
  });

  it('keeps a known call count when the summary is incomplete', async () => {
    const ask = {question: 'Ship it?', options: [{label: 'Yes'}]};
    await reply({
      ...fixture,
      valid: false,
      decisions_open: [
        {id: 'a', summary: 'A', ask},
        {id: 'b', summary: 'B', ask},
      ],
    });

    expect(callsInStrip()).toBe('2 need you');
    expect(health()).toContain('incomplete');
  });

  it('keeps a 0 call count when the summary is complete', async () => {
    await reply({generated_epoch: GENERATED, valid: true, contributions: {complete: true}});

    expect(callsInStrip()).toBe('0 need you');
    expect(health()).not.toContain('incomplete');
  });

  it('reads as complete when the only invalidity is finished work awaiting merge', async () => {
    await reply({
      generated_epoch: GENERATED,
      valid: false,
      invalidity: {kind: 'terminal_in_flight', ids: ['t1']},
      homes: [
        {
          id: 'fm-vps',
          published: true,
          valid: false,
          generated_epoch: GENERATED,
          invalidity: {kind: 'terminal_in_flight', ids: ['t1']},
        },
      ],
      active_children: [],
      decisions_open: [],
    });

    expect(callsInStrip()).toBe('0 need you');
    expect(health()).not.toContain('incomplete');
    expect(region('Needs you').textContent).toContain('Nothing waiting on you.');
  });

  it('hedges the empty Needs you section when the summary is incomplete', async () => {
    await reply({
      generated_epoch: GENERATED,
      valid: false,
      active_children: [],
      decisions_open: [],
    });

    expect(region('Needs you').textContent).toContain('No open questions in the summary.');
  });

  it('flags the last summary as offline and ages it when a refresh fails', async () => {
    await reply(fixture);

    vi.setSystemTime((GENERATED + 60 + 3600) * 1000);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    http.expectOne('/api/fleet').error(new ProgressEvent('error'));
    await settle();

    expect(health()).toContain('Offline, showing the update from 1h ago');
    expect(region('Now').textContent).toContain('Edge IdP');
  });

  it('shows the missing-file state on 404', async () => {
    await reply({}, 404);

    expect(root().textContent).toContain('fleet publisher has not written');
  });

  it('offers Check again on the missing-file state, which reads the summary once more', async () => {
    await reply({}, 404);

    const again = Array.from(root().querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Check again'
    ) as HTMLButtonElement;
    again.click();
    await poll();
    http.expectOne('/api/fleet').flush(fixture);
    await settle();

    expect(root().textContent).not.toContain('fleet publisher has not written');
    expect(region('Needs you').querySelectorAll('lkd-ask-row').length).toBe(4);
  });

  it('shows an unavailable state on 503', async () => {
    await reply({}, 503);

    expect(root().textContent).toContain('unavailable');
  });

  it('shows the offline state, not an error, when the first request never reaches the backend', async () => {
    await poll();
    http.expectOne('/api/fleet').error(new ProgressEvent('error'));
    await settle();

    expect(root().textContent).toContain("You're offline");
    expect(root().textContent).not.toContain('unavailable');
    expect(root().textContent).not.toContain('No fleet data yet');
  });

  it('keeps the last good summary under an error banner when a refresh fails with 503', async () => {
    await reply(fixture);

    await vi.advanceTimersByTimeAsync(POLL_MS);
    http.expectOne('/api/fleet').flush({}, {status: 503, statusText: '503'});
    await settle();

    expect(root().textContent).toContain('Fleet data unavailable right now.');
    expect(region('Needs you').textContent).toContain('Which export format should the ledger use?');
    expect(region('Now').textContent).toContain('Edge IdP');
  });

  it('drops the error banner once a later refresh succeeds', async () => {
    await reply(fixture);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    http.expectOne('/api/fleet').flush({}, {status: 503, statusText: '503'});
    await settle();

    await vi.advanceTimersByTimeAsync(POLL_MS);
    http.expectOne('/api/fleet').flush(fixture);
    await settle();

    expect(root().textContent).not.toContain('Fleet data unavailable right now.');
    expect(region('Now').textContent).toContain('Edge IdP');
  });

  it('offers Retry on an error, which fetches again, and never reads as empty', async () => {
    await reply({}, 503);

    expect(root().textContent).not.toContain('No fleet data yet');
    const retry = Array.from(root().querySelectorAll('button')).find(b =>
      b.textContent?.includes('Retry')
    ) as HTMLElement;
    expect(retry).toBeDefined();

    retry.click();
    await settle();

    http.expectOne('/api/fleet').flush(fixture);
    await settle();
    expect(region('Needs you').textContent).toContain('Which export format should the ledger use?');
  });
});
