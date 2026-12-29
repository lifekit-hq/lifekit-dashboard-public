import type {FleetSummary} from '../fleet/fleet.model';
import type {StatusRecord} from '../fleet/status-page.model';
import {domainOf, DOMAINS, overviewOf, quotaOf, rowsOf} from './overview.model';

const NOW = Date.parse('2026-11-23T12:00:00Z') / 1000;

const rec = (over: Partial<StatusRecord> & {id: string}): StatusRecord => ({
  home_id: 'fm-vps',
  title: over.id,
  state: 'queued',
  repo: 'basket',
  ...over,
});

const summaryOf = (records: StatusRecord[], extra: Partial<FleetSummary> = {}): FleetSummary => ({
  generated_epoch: NOW,
  status_page: {records},
  ...extra,
});

describe('domainOf', () => {
  it('maps a repo to its domain', () => {
    expect(domainOf({repo: 'lifekit-stack'})).toBe('stack');
    expect(domainOf({repo: 'lifekit-dashboard'})).toBe('dashboard');
    expect(domainOf({repo: 'fleet-policy'})).toBe('policy');
  });

  it('puts wger tasks in fitness even when they live in lifekit-stack', () => {
    expect(domainOf({repo: 'lifekit-stack', title: 'wger: Kit fills the profile'})).toBe('fitness');
  });

  it('files host steps under the stack and an unplaceable record under other', () => {
    expect(domainOf({repo: null, title: 'Host steps for PR 562'})).toBe('stack');
    expect(domainOf({repo: 'memory', title: 'Trim tokens'})).toBe('other');
    expect(domainOf({repo: null, title: 'x'})).toBe('other');
  });
});

const fail = (id: string): never => {
  throw new Error(`no row ${id}`);
};

describe('rowsOf', () => {
  const row = (rows: ReturnType<typeof rowsOf>, id: string) =>
    rows.find(r => r.id === id) ?? fail(id);

  it('has one row per domain, no-source ones included', () => {
    const rows = rowsOf(summaryOf([]), NOW);
    expect(rows.map(r => r.id)).toEqual(DOMAINS.map(d => d.id));
    for (const id of ['focus-area', 'clip-channel-a', 'clip-channel-b', 'clip-channel-c']) {
      expect(row(rows, id).noSource).toBeTruthy();
    }
    expect(row(rows, 'basket').noSource).toBeNull();
  });

  it('counts running, queued (next by priority) and done this week only', () => {
    const rows = rowsOf(
      summaryOf([
        rec({id: 'a', state: 'in_flight', title: 'Running one'}),
        rec({id: 'b', state: 'queued', priority: 2, title: 'Later'}),
        rec({id: 'c', state: 'queued', priority: 0, title: 'First'}),
        rec({id: 'd', state: 'done', closed: '2026-11-20'}),
        rec({id: 'e', state: 'done', closed: '2026-11-10'}),
      ]),
      NOW
    );
    const basket = row(rows, 'basket');
    expect(basket.running).toMatchObject({count: 1, lead: 'Running one'});
    expect(basket.queued).toMatchObject({count: 2, lead: 'First'});
    expect(basket.done.count).toBe(1);
  });

  it('counts a call on the record it names and a captain hold once', () => {
    const rows = rowsOf(
      summaryOf(
        [
          rec({id: 'iss-1', state: 'held', repo: 'finance-sentry', hold: {owner: 'captain'}}),
          rec({id: 'iss-2', state: 'held', repo: 'finance-sentry', hold: {owner: 'captain'}}),
          rec({id: 'iss-3', state: 'held', repo: 'finance-sentry', hold: {owner: 'external'}}),
        ],
        {
          decisions_open: [
            {id: 'iss-1', home_id: 'fm-vps', summary: 'Allow it?'},
            {id: 'lonely', home_id: 'fm-vps', summary: 'No record'},
          ],
        }
      ),
      NOW
    );
    expect(row(rows, 'finance-sentry').waiting.count).toBe(2);
    expect(row(rows, 'policy').waiting).toMatchObject({count: 1, lead: 'No record'});
    const total = rows.reduce((n, r) => n + (r.waiting.count ?? 0), 0);
    expect(total).toBe(3);
  });

  it('carries the lead record board address, and drops an unsafe one', () => {
    const board = 'http://dashboard-host.example.ts.net:4387/session/12b5d64c38b4ae60';
    const rows = rowsOf(
      summaryOf([
        rec({id: 'a', state: 'in_flight', open_url: board}),
        rec({id: 'b', state: 'queued', priority: 0, board_url: board}),
        rec({id: 'c', state: 'queued', repo: 'lifekit-dashboard', open_url: 'javascript:alert(1)'}),
        rec({id: 'd', state: 'in_flight', repo: 'lifekit-dashboard'}),
      ]),
      NOW
    );
    expect(row(rows, 'basket').running.leadBoardUrl).toBe(board);
    expect(row(rows, 'basket').queued.leadBoardUrl).toBe(board);
    expect(row(rows, 'dashboard').queued.leadBoardUrl).toBeNull();
    expect(row(rows, 'dashboard').running.leadBoardUrl).toBeNull();
    expect(row(rows, 'basket').done.leadBoardUrl).toBeNull();
  });

  it('shows a missing status page as gaps, not zeros', () => {
    const view = overviewOf({generated_epoch: NOW}, null, NOW);
    expect(view.unavailable).toBe(true);
    expect(view.rows).toHaveLength(DOMAINS.length);
    for (const r of view.rows) {
      expect([r.running.count, r.queued.count, r.done.count]).toEqual([null, null, null]);
      expect(r.waiting.count).toBe(0);
    }
  });

  it('keeps a positive count and a gap for an empty one when the summary may miss items', () => {
    const rows = rowsOf(
      summaryOf([rec({id: 'iss-1', state: 'in_flight', repo: 'finance-sentry'})], {valid: false}),
      NOW
    );
    expect(row(rows, 'finance-sentry').running.count).toBe(1);
    expect(row(rows, 'finance-sentry').queued.count).toBeNull();
    expect(row(rows, 'finance-sentry').waiting.count).toBeNull();
  });
});

describe('quotaOf', () => {
  it('says so without a payload or a reading', () => {
    expect(quotaOf(null).text).toBe('Allowance unavailable');
    expect(
      quotaOf({
        schema: 'fleet-quota.v1',
        status: 'empty',
        now: NOW,
        days: 8,
        history_stale: false,
        rows: [],
        snapshot: null,
      }).text
    ).toBe('No allowance reading yet');
  });
});
