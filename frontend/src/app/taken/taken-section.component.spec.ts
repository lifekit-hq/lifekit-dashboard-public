import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {afterEach, beforeEach, vi} from 'vitest';

import {type TakenAction, type TakenPayload} from './taken.model';
import {TakenSectionComponent} from './taken-section.component';

const NOW_ISO = '2026-11-09T12:00:00Z';
const NOW = Date.parse(NOW_ISO) / 1000;

const action = (over: Partial<TakenAction> = {}): TakenAction => ({
  id: 'p16-0123456789abcdef',
  ts: NOW - 600,
  ruling: 'P8',
  subject: 'lifekit-dashboard#212',
  outcome: 'merged',
  line: 'merged lifekit-dashboard#212 (P8)',
  home_id: 'fm-vps',
  ...over,
});

const many = (count: number): TakenAction[] =>
  Array.from({length: count}, (_, n) =>
    action({
      id: `p16-${String(n).padStart(16, '0')}`,
      ts: NOW - 60 * (n + 1),
      ruling: `P${n + 20}`,
      subject: `demo-app#${n}`,
      line: `merged demo-app#${n} (P${n + 20})`,
    })
  );

const payload = (items: TakenAction[], generated: number | null = NOW - 60): TakenPayload => ({
  schema: 'fleet-taken.v1',
  status: items.length ? 'ok' : 'empty',
  generated_epoch: generated,
  items,
});

describe('TakenSectionComponent', () => {
  let http: HttpTestingController;
  let view: ComponentFixture<TakenSectionComponent>;

  const root = (): HTMLElement => view.nativeElement as HTMLElement;
  const q = <T extends Element = HTMLElement>(sel: string): T | null =>
    root().querySelector<T>(sel);
  const rows = (): HTMLElement[] =>
    Array.from(
      root().querySelectorAll('li[data-testid^="taken-"]:not([data-testid^="taken-group-"])')
    );

  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    await view.whenStable();
  }

  async function reply(body: object, status = 200): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    http
      .expectOne(r => r.url === '/api/fleet/taken')
      .flush(body, {status, statusText: String(status)});
    await settle();
  }

  const providers = [
    provideZonelessChangeDetection(),
    provideHttpClient(),
    provideHttpClientTesting(),
  ];

  const tap = async (sel: string): Promise<void> => {
    q(`${sel} button`)?.click();
    await settle();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW_ISO));
    TestBed.configureTestingModule({providers});
    http = TestBed.inject(HttpTestingController);
    view = TestBed.createComponent(TakenSectionComponent);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('says it is loading until the first answer, never "nothing"', async () => {
    await vi.advanceTimersByTimeAsync(0);

    expect(root().textContent).toContain('Loading');
    expect(q('[data-testid="taken-empty"]')).toBeNull();
  });

  it('says "Nothing taken for you yet." for an empty feed', async () => {
    await reply(payload([], null));

    expect(q('[data-testid="taken-empty"]')?.textContent).toContain('Nothing taken for you yet.');
    expect(root().textContent).not.toContain('Loading');
    expect(q('h2')?.textContent).toContain('Taken for you');
  });

  it('draws one row per line: subject, then outcome, ruling, home and age', async () => {
    await reply(payload([action()]));

    const row = q('[data-testid="taken-p16-0123456789abcdef"]');
    expect(row?.textContent).toContain('lifekit-dashboard#212');
    expect(row?.textContent).toContain('merged · P8 · vps · 10 min ago');
    expect(q('[data-testid="taken-stale"]')).toBeNull();
  });

  it('keeps a long subject whole in the row, wrapped', async () => {
    const subject = `${'a-very-long-subject-'.repeat(8)}end`;
    await reply(payload([action({subject, line: `merged ${subject} (P8)`})]));

    const p = q('[data-testid="taken-p16-0123456789abcdef"] p');
    expect(p?.textContent).toContain(subject);
    expect(p?.className).toContain('break-words');
  });

  it('shows five lines of many and the rest behind Show all, then fewer again', async () => {
    await reply(payload(many(12)));

    expect(rows()).toHaveLength(5);
    expect(q('[data-testid="taken-toggle"]')?.textContent).toContain('Show all 12');

    await tap('[data-testid="taken-toggle"]');
    expect(rows()).toHaveLength(12);
    expect(q('[data-testid="taken-toggle"]')?.textContent).toContain('Show fewer');

    await tap('[data-testid="taken-toggle"]');
    expect(rows()).toHaveLength(5);
  });

  it('has no Show all for five lines or fewer', async () => {
    await reply(payload(many(5)));

    expect(rows()).toHaveLength(5);
    expect(q('[data-testid="taken-toggle"]')).toBeNull();
  });

  it('folds repeats of one rule on one day into one line whose count opens the list', async () => {
    const held = (n: number): TakenAction =>
      action({
        id: `p16-held${n}`,
        ts: NOW - 60 * (n + 1),
        outcome: 'blocked',
        ruling: 'agent-behavior.md#P16',
        subject: `note ${n}`,
        line: `blocked note ${n} (agent-behavior.md#P16)`,
      });
    await reply(payload([held(1), held(2), held(3), action()]));

    expect(rows()).toHaveLength(1);
    const group = q('[data-testid^="taken-group-"]');
    expect(group?.textContent).toContain('message held back · P16 · 3 times');
    expect(root().textContent).not.toContain('agent-behavior.md');

    await tap('[data-testid^="taken-group-"]');
    expect(rows()).toHaveLength(4);
    expect(rows()[0].textContent).toContain('message held back · P16 · vps');

    await tap('[data-testid^="taken-group-"]');
    expect(rows()).toHaveLength(1);
  });

  it('folds repeats of an outcome that names no rule of its own without repeating the word', async () => {
    const own = (n: number): TakenAction =>
      action({
        id: `p16-own${n}`,
        ts: NOW - 60 * (n + 1),
        outcome: 'self-answered',
        ruling: 'self-answered',
        subject: `question ${n}`,
        line: `self-answered question ${n} (self-answered)`,
      });
    await reply(payload([own(1), own(2)]));

    expect(q('[data-testid^="taken-group-"]')?.textContent).toContain('answered itself · 2 times');
    expect(root().textContent).not.toContain('self-answered');
  });

  // Intent: the relay no longer takes reversals, so the list is read-only.
  it('offers no action on a line, by button or by swipe', async () => {
    await reply(payload([action()]));

    expect(rows()).toHaveLength(1);
    expect(root().querySelectorAll('button')).toHaveLength(0);
    expect(root().textContent).not.toContain('Reverse');
  });

  it('says it is unavailable, never empty, when the feed cannot be read', async () => {
    await reply({}, 500);

    expect(q('[data-testid="taken-note"]')?.textContent).toContain(
      'Taken for you is unavailable right now.'
    );
    expect(q('[data-testid="taken-empty"]')).toBeNull();
    expect(root().textContent).not.toContain('Loading');
  });

  it('says it is unavailable too when the first answer is not the feed’s shape', async () => {
    await reply({unexpected: true});

    expect(q('[data-testid="taken-note"]')?.textContent).toContain('unavailable');
    expect(q('[data-testid="taken-empty"]')).toBeNull();
  });

  it('keeps the last good list, with a note, when a refresh fails', async () => {
    await reply(payload([action()]));
    await vi.advanceTimersByTimeAsync(60_000);
    http.expectOne('/api/fleet/taken').flush({}, {status: 500, statusText: 'x'});
    await settle();

    expect(q('[data-testid="taken-p16-0123456789abcdef"]')).not.toBeNull();
    expect(q('[data-testid="taken-note"]')?.textContent).toContain('showing the last list');
  });

  it('keeps the lines but says so when the feed is old', async () => {
    await reply(payload([action()], NOW - 3 * 3600));

    expect(q('[data-testid="taken-stale"]')?.textContent).toContain(
      'Last updated 3 h ago; this list may be out of date.'
    );
    expect(q('[data-testid="taken-p16-0123456789abcdef"]')).not.toBeNull();
  });

  it('says an old, empty feed is old too', async () => {
    await reply(payload([], NOW - 3 * 3600));

    expect(q('[data-testid="taken-empty"]')).not.toBeNull();
    expect(q('[data-testid="taken-stale"]')).not.toBeNull();
  });
});
