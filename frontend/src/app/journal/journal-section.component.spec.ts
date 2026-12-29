import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {afterEach, beforeEach, vi} from 'vitest';

import {type JournalPayload, type JournalRow, UNAVAILABLE} from './journal.model';
import {JournalSectionComponent} from './journal-section.component';

const row = (date: string, over: Partial<JournalRow> = {}): JournalRow => ({
  date,
  merged_prs_by_repo: {'lifekit-hq/lifekit-dashboard': 3, 'lifekit-hq/lifekit-stack': 1},
  decisions_owner: 2,
  decisions_taken_for_owner: {total: 4, by_ruling: {P8: 3, Q3: 1}},
  failed_tasks: 0,
  red_ci_runs: 1,
  stalled_task_hours: 2.5,
  fleet_weighted_tokens: 123456,
  devclaw_sessions: 7,
  openclaw_runs: 12,
  openclaw_errors: 0,
  ...over,
});

const payload = (days: JournalRow[], retro: JournalPayload['retro'] = null): JournalPayload => ({
  schema: 'fleet-journal.v1',
  status: days.length ? 'ok' : 'empty',
  days,
  retro,
});

const fourteen = (): JournalRow[] =>
  Array.from({length: 14}, (_, n) => row(`2026-11-${String(n + 1).padStart(2, '0')}`));

describe('JournalSectionComponent', () => {
  let http: HttpTestingController;
  let view: ComponentFixture<JournalSectionComponent>;

  const root = (): HTMLElement => view.nativeElement as HTMLElement;
  const text = (testid: string): string =>
    root().querySelector(`[data-testid="${testid}"]`)?.textContent?.replace(/\s+/g, ' ').trim() ??
    '';

  async function reply(body: object, status = 200): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    http
      .expectOne(r => r.url === '/api/fleet/journal')
      .flush(body, {status, statusText: String(status)});
    await vi.advanceTimersByTimeAsync(0);
    await view.whenStable();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    view = TestBed.createComponent(JournalSectionComponent);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the 14 days newest first with every field', async () => {
    await reply(payload(fourteen()));

    const rows = root().querySelectorAll('ol > li');
    expect(rows.length).toBe(14);
    expect(rows[0].getAttribute('data-testid')).toBe('journal-2026-11-14');
    expect(rows[13].getAttribute('data-testid')).toBe('journal-2026-11-01');
    const day = '2026-11-14';
    expect(text(`journal-${day}-merged`)).toContain('4');
    expect(text(`journal-${day}-merged`)).toContain('lifekit-dashboard 3, lifekit-stack 1');
    expect(text(`journal-${day}-decisions`)).toContain('2');
    expect(text(`journal-${day}-taken`)).toContain('4');
    expect(text(`journal-${day}-taken`)).toContain('P8 3, Q3 1');
    expect(text(`journal-${day}-failed`)).toContain('0');
    expect(text(`journal-${day}-redci`)).toContain('1');
    expect(text(`journal-${day}-stalled`)).toContain('2.5');
    expect(text(`journal-${day}-devclaw`)).toContain('7');
    expect(text(`journal-${day}-oc-runs`)).toContain('12');
    expect(text(`journal-${day}-oc-errors`)).toContain('0');
    expect(text(`journal-${day}-spend`)).toContain('123,456');
  });

  it('says unavailable for an unreadable spend and shows the number when it is read', async () => {
    await reply(
      payload([
        row('2026-11-18', {fleet_weighted_tokens: UNAVAILABLE}),
        row('2026-11-19', {fleet_weighted_tokens: 98765}),
      ])
    );

    const blocked = text('journal-2026-11-18-spend');
    expect(blocked).toContain('unavailable');
    expect(blocked).not.toMatch(/\b0\b/);
    const allowed = text('journal-2026-11-19-spend');
    expect(allowed).toContain('98,765');
    expect(allowed).not.toContain('unavailable');
  });

  it('never draws an unreadable counter as zero', async () => {
    await reply(
      payload([
        row('2026-11-18', {
          failed_tasks: UNAVAILABLE,
          merged_prs_by_repo: UNAVAILABLE,
          decisions_taken_for_owner: UNAVAILABLE,
          openclaw_errors: UNAVAILABLE,
        }),
      ])
    );

    for (const key of ['failed', 'merged', 'taken', 'oc-errors']) {
      expect(text(`journal-2026-11-18-${key}`)).toContain('unavailable');
    }
    // A real zero still reads as zero.
    expect(text('journal-2026-11-18-devclaw')).toContain('7');
  });

  it('links the latest retro board, or says there is none', async () => {
    await reply(
      payload([row('2026-11-18')], {
        from: '2026-11-01',
        to: '2026-11-14',
        url: '/api/fleet/journal/retro/2026-11-01_2026-11-14.md',
      })
    );
    const link = root().querySelector<HTMLAnchorElement>('[data-testid="journal-retro"] a');
    expect(link?.getAttribute('href')).toBe('/api/fleet/journal/retro/2026-11-01_2026-11-14.md');
    expect(link?.textContent).toContain('2026-11-01 to 2026-11-14');
    expect(root().querySelector('[data-testid="journal-retro-none"]')).toBeNull();
  });

  it('says no retro board exists yet', async () => {
    await reply(payload([row('2026-11-18')]));

    expect(text('journal-retro-none')).toContain('No retro board yet');
    expect(root().querySelector('[data-testid="journal-retro"]')).toBeNull();
  });

  it('says there are no days yet when the journal is empty', async () => {
    await reply(payload([]));

    expect(text('journal-empty')).toContain('No journal days yet');
  });

  it('says it is unavailable, not empty, when the read fails', async () => {
    await reply({status: 'error'}, 500);

    expect(text('journal-note')).toContain('unavailable right now');
    expect(root().querySelector('[data-testid="journal-empty"]')).toBeNull();
  });
});
