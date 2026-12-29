import {type FleetSummary} from './fleet.model';
import {
  boxDashboardOf,
  deliveredDecisionsOf,
  etaOf,
  FRESH_FOR_SECONDS,
  freshnessOf,
  heldCallsOf,
  howItWorksOf,
  intakeOf,
  itemsOf,
  parkedOf,
  plainReason,
  projectsOf,
  queueOf,
  stalledKeys,
  stalledOf,
  stalledUnreadOf,
  type StatusPage,
  unavailableText,
  unreadSourcesOf,
} from './status-page.model';
import itemsFixture from './testing/fleet-summary-items.json';
import stalledFixture from './testing/fleet-summary-stalled.json';
import fixture from './testing/fleet-summary-status-page.json';

const SUMMARY = fixture as unknown as FleetSummary;
const PAGE = SUMMARY.status_page as StatusPage;
const NOW = 1_000_060;

describe('status page model', () => {
  describe('unavailableText', () => {
    it('says the status page is not published when it is null', () => {
      expect(unavailableText(null)).toBe(
        'Unavailable: the fleet publisher has not published the status page.'
      );
    });

    it("carries the publisher's errors line when a part is missing", () => {
      expect(
        unavailableText({
          errors: ['intake depth unreadable (OSError)', 'fm-vps: capacity unreadable'],
        })
      ).toBe('Unavailable: intake depth unreadable (OSError); fm-vps: capacity unreadable.');
      expect(unavailableText({errors: []})).toBe(
        'Unavailable: the publisher sent nothing for this part.'
      );
    });
  });

  describe('freshnessOf', () => {
    it('gives every home a chip, the PC with its state and last seen only', () => {
      const chips = freshnessOf(SUMMARY, NOW);

      expect(chips.map(c => [c.label, c.status, c.tone])).toEqual([
        ['vps', 'valid', 'ok'],
        // The main home's own summary is 1060s old: past the 10 minutes.
        ['main', 'invalid, stale', 'warn'],
        ['pc', 'idle', 'ok'],
      ]);
      expect(chips[1].reason).toBe('started work with no worker record');
      expect(chips[1].detail).toBe(
        'in-flight backlog item has no child metadata: records-review-exec'
      );
      expect(chips[0].reason).toBeNull();
      expect(chips[2].when).toMatch(/^seen /);
    });

    it('marks a home stale once its own summary is older than 10 minutes', () => {
      const summary: FleetSummary = {
        generated_epoch: 1000,
        homes: [
          {id: 'fm-vps', published: true, valid: true, generated_epoch: 1000},
          {
            id: 'firstmate',
            published: true,
            valid: true,
            generated_epoch: 1000 - FRESH_FOR_SECONDS,
          },
        ],
      };

      const chips = freshnessOf(summary, 1000 + 1);

      expect(chips.map(c => [c.status, c.tone])).toEqual([
        ['valid', 'ok'],
        ['valid, stale', 'warn'],
      ]);
    });

    it('marks a PC stale once last seen more than 10 minutes ago, or never, unless it is off', () => {
      const pc = {published: true, remote: true, valid: true};
      const summary: FleetSummary = {
        generated_epoch: 1000,
        homes: [
          {...pc, id: 'pc', state: 'working', last_seen_epoch: 1000 - FRESH_FOR_SECONDS},
          {...pc, id: 'pc2', state: 'idle', last_seen_epoch: 1000 - FRESH_FOR_SECONDS - 1},
          {...pc, id: 'pc3', state: 'idle', last_seen_epoch: null},
        ],
      };

      const chips = freshnessOf(summary, 1000);

      expect(chips.map(c => [c.status, c.tone])).toEqual([
        ['working', 'ok'],
        ['idle, stale', 'warn'],
        ['idle, stale', 'warn'],
      ]);
    });

    it('shows an unpublished home and an off PC as off', () => {
      const summary: FleetSummary = {
        generated_epoch: 1000,
        homes: [
          {id: 'firstmate', published: false, valid: false, reason: 'summary missing'},
          {
            id: 'pc',
            published: true,
            remote: true,
            valid: true,
            state: 'off',
            last_seen_epoch: null,
          },
        ],
      };

      const chips = freshnessOf(summary, 1000);

      expect(chips.map(c => [c.status, c.tone, c.reason, c.when])).toEqual([
        ['not published', 'off', 'publisher reports a problem', null],
        ['off', 'off', null, null],
      ]);
    });

    it('keeps finished work waiting on merge from reading as a warning', () => {
      const chips = freshnessOf(
        {
          generated_epoch: 1000,
          homes: [
            {
              id: 'fm-vps',
              published: true,
              valid: false,
              reason: 'terminal in flight',
              invalidity: {kind: 'terminal_in_flight', ids: ['a']},
              generated_epoch: 1000,
            },
          ],
        },
        1000
      );

      expect(chips[0].tone).toBe('ok');
      expect(chips[0].status).toBe('invalid');
      expect(chips[0].reason).toBe('finished work waiting to merge');
      expect(chips[0].detail).toBe('terminal in flight');
    });

    it('words a raw publisher reason with task ids in short words, keeping the raw one as detail', () => {
      const raw = 'in-flight backlog item has terminal child state: iss-fs-h1487=done';
      const live =
        'live child state has no in-flight backlog item: devclaw-console-polish-scout=working';
      const blind = 'cannot see pc, vps';
      const chips = freshnessOf(
        {
          generated_epoch: 1000,
          homes: [
            {id: 'fm-vps', published: true, valid: false, reason: raw, generated_epoch: 1000},
            {id: 'firstmate', published: true, valid: false, reason: live, generated_epoch: 1000},
            {id: 'fm-lab', published: true, valid: false, reason: blind, generated_epoch: 1000},
            {
              id: 'fm-x',
              published: true,
              valid: false,
              reason: 'stuck iss-fs-h1487',
              generated_epoch: 1000,
            },
            {id: 'fm-ok', published: true, valid: true, reason: raw, generated_epoch: 1000},
          ],
        },
        1000
      );

      expect(chips.map(c => c.reason)).toEqual([
        'finished work waiting to merge',
        'running work missing from the backlog',
        'cannot see pc, vps',
        'publisher reports a problem',
        null,
      ]);
      expect(chips.map(c => c.detail)).toEqual([raw, live, blind, 'stuck iss-fs-h1487', null]);
      expect(chips.every(c => !(c.reason ?? '').includes('iss-fs'))).toBe(true);
    });

    it('words every known invalidity kind in short words, the raw reason kept as detail', () => {
      const cases: [string, string, string[], string][] = [
        [
          'terminal_in_flight',
          'in-flight backlog item has terminal child state: iss-ld-297=done',
          ['iss-ld-297'],
          'finished work waiting to merge',
        ],
        [
          'unowned_current',
          'live child state has no in-flight backlog item: iss-ld-297=working',
          ['iss-ld-297'],
          'running work missing from the backlog',
        ],
        [
          'orphan_in_flight',
          'in-flight backlog item has no child metadata: iss-ld-297',
          ['iss-ld-297'],
          'started work with no worker record',
        ],
        ['missing_backlog', 'missing structured backlog', [], 'backlog missing'],
        ['unstructured_current', 'unstructured current backlog row', [], 'backlog row unreadable'],
        [
          'child_current_unavailable',
          'child current state unavailable: pc, fm-vps',
          ['pc', 'fm-vps'],
          'cannot see pc, vps',
        ],
        [
          'child_current_unavailable',
          'child current state unavailable: iss-ld-297, iss-ld-298',
          ['iss-ld-297', 'iss-ld-298'],
          'cannot see 2 workers',
        ],
      ];
      for (const [kind, raw, ids, words] of cases) {
        const [chip] = freshnessOf(
          {
            generated_epoch: 1000,
            homes: [
              {
                id: 'firstmate',
                published: true,
                valid: false,
                reason: raw,
                invalidity: {kind, ids},
                generated_epoch: 1000,
              },
            ],
          },
          1000
        );
        expect([kind, chip.reason]).toEqual([kind, words]);
        expect(chip.detail).toBe(raw);
        expect(chip.reason).not.toContain('iss-ld');
      }
    });

    it('reads a reason sent without its kind by its wording', () => {
      expect(plainReason('in-flight backlog item has no child metadata: a', null)).toBe(
        'started work with no worker record'
      );
      expect(plainReason('child current state unavailable: pc', null)).toBe('cannot see pc');
      expect(plainReason('missing structured backlog', undefined)).toBe('backlog missing');
      expect(plainReason(null, null)).toBeNull();
    });

    it('falls back to a generic line for an unknown kind, the raw reason behind the tap', () => {
      const [chip] = freshnessOf(
        {
          generated_epoch: 1000,
          homes: [
            {
              id: 'fm-vps',
              published: true,
              valid: false,
              reason: 'ledger checksum mismatch: iss-ld-297',
              invalidity: {kind: 'ledger_mismatch', ids: ['iss-ld-297']},
              generated_epoch: 1000,
            },
          ],
        },
        1000
      );

      expect(chip.reason).toBe('publisher reports a problem');
      expect(chip.detail).toBe('ledger checksum mismatch: iss-ld-297');
    });

    it('reads a legacy summary without homes[] as the one vps home', () => {
      const chips = freshnessOf({generated_epoch: 1000, valid: false, reason: 'broken'}, 1000);

      expect(chips.map(c => [c.label, c.status, c.reason])).toEqual([
        ['vps', 'invalid', 'publisher reports a problem'],
      ]);
    });
  });

  describe('projectsOf', () => {
    it('gives one row per repo, busiest first as published, and "no project" last', () => {
      const rows = projectsOf(PAGE) ?? [];

      expect(rows.map(r => r.name)).toEqual([
        'lifekit-stack',
        'memory',
        'lifekit-dashboard',
        'no project',
      ]);
      expect(rows[0]).toEqual({
        key: 'lifekit-stack',
        name: 'lifekit-stack',
        noProject: false,
        href: 'https://github.com/lifekit-hq/lifekit-stack',
        inFlight: 0,
        queued: 1,
        held: 1,
        lastLanded: {
          title: 'Publish the status page data',
          closed: '2026-10-27',
          href: 'https://github.com/lifekit-hq/lifekit-stack/pull/420',
        },
        openPrs: 2,
        planUrl: 'https://github.com/example-owner/memory/blob/main/projects/lifekit-stack/plan.md',
        records: [],
      });
      // Not counted is unknown, never 0.
      expect(rows[2].openPrs).toBeNull();
      expect(rows[1].planUrl).toBeNull();
    });

    it('lists the open records without a repo under "no project", so they can be fixed', () => {
      const none = (projectsOf(PAGE) ?? []).find(r => r.noProject);

      expect(none?.href).toBeNull();
      expect(none?.records).toEqual([
        {key: 'firstmate/repo-required', title: 'Require repo on every record', home: 'main'},
        {key: 'fm-vps/bs-dryrun-throwaway', title: 'Dry run on a throwaway sheet', home: 'vps'},
      ]);
    });

    it('drops a plan or PR link that is not http(s)', () => {
      const rows = projectsOf({
        projects: [
          {
            repo: 'x',
            name: 'x',
            plan_url: 'javascript:alert(1)',
            last_landed: {id: 'l', title: 'L', pr_url: 'data:text/html,x'},
          },
        ],
      });

      expect(rows?.[0].planUrl).toBeNull();
      expect(rows?.[0].lastLanded?.href).toBeNull();
    });

    it('is null when the projects part is missing', () => {
      expect(projectsOf(null)).toBeNull();
      expect(projectsOf({projects: null})).toBeNull();
    });
  });

  describe('queueOf and etaOf', () => {
    it('gives the count, the top items and an ETA from the 7-day throughput', () => {
      const queue = queueOf(SUMMARY);

      expect(queue?.count).toBe(3);
      expect(queue?.held).toBe(3);
      expect(queue?.top.map(t => [t.title, t.home, t.repo, t.blocked])).toEqual([
        ['Publish the PC capacity', 'vps', 'lifekit-stack', false],
        ['Write the intake owner page', 'vps', 'memory', true],
        ['Require repo on every record', 'main', null, false],
      ]);
      // 14 merged over 7 days is 2 a day. One of the 3 waits on another task, so the estimate
      // counts the 2 ready ones, not all 3 (3 would read as 2 days).
      expect(queue?.eta).toBe('About a day at 2 merged a day, counting the 2 ready.');
      expect(queue?.heldCalls).toBe('1 held item is a call above');
    });

    it('carries a queued item board address from open_url or board_url, never an unsafe one', () => {
      const board = 'http://dashboard-host.example.ts.net:4387/session/12b5d64c38b4ae60';
      const summary = {
        status_page: {
          queue: {
            count: 4,
            held: 0,
            top: [
              {id: 'a', title: 'A', open_url: board},
              {id: 'b', title: 'B', board_url: board},
              {id: 'c', title: 'C', open_url: 'javascript:alert(1)'},
              {id: 'd', title: 'D'},
            ],
          },
        },
      } as unknown as FleetSummary;

      expect(queueOf(summary)?.top.map(t => t.boardUrl)).toEqual([board, board, null, null]);
    });

    it('counts only ready items: a blocked case and an allowed case', () => {
      const throughput = {merged_prs: 14, days_with_data: 7};
      const withRecords = (blocked: boolean): FleetSummary =>
        ({
          status_page: {
            queue: {count: 6, held: 0, top: [], throughput},
            records: [
              {id: 'a', state: 'queued', blocked},
              {id: 'b', state: 'queued', blocked},
              {id: 'c', state: 'queued', blocked},
              {id: 'd', state: 'queued', blocked},
              {id: 'e', state: 'queued'},
              {id: 'f', state: 'queued'},
            ],
          },
        }) as unknown as FleetSummary;

      // 4 of 6 blocked: 2 ready at 2 a day is a day, not 3 days.
      expect(queueOf(withRecords(true))?.eta).toBe(
        'About a day at 2 merged a day, counting the 2 ready.'
      );
      // Nothing blocked: all 6 are ready.
      expect(queueOf(withRecords(false))?.eta).toBe('About 3 days at 2 merged a day.');
    });

    it('labels the estimate when the records that say what is blocked were not published', () => {
      const summary = {
        status_page: {
          queue: {count: 6, held: 0, top: [], throughput: {merged_prs: 14, days_with_data: 7}},
        },
      } as unknown as FleetSummary;

      expect(queueOf(summary)?.eta).toBe('About 3 days at 2 merged a day, if nothing is blocked.');
    });

    it('says how many held items are calls, and nothing when none are', () => {
      expect(heldCallsOf(SUMMARY)).toBe('1 held item is a call above');
      expect(heldCallsOf({...SUMMARY, decisions_open: []})).toBeNull();
    });

    it('says when there is nothing to estimate from', () => {
      expect(etaOf(0, {merged_prs: 5, days_with_data: 7})).toBe('Nothing queued.');
      expect(etaOf(0, {merged_prs: 5, days_with_data: 7}, 0)).toBe('Nothing queued.');
      expect(etaOf(0, {merged_prs: 5, days_with_data: 7}, 4)).toBe(
        'Nothing ready: 4 wait on another task.'
      );
      expect(etaOf(0, {merged_prs: 5, days_with_data: 7}, 1)).toBe(
        'Nothing ready: 1 waits on another task.'
      );
      expect(etaOf(4, {merged_prs: 0, days_with_data: 7})).toBe(
        'No ETA: nothing merged in the last 7 days.'
      );
      expect(etaOf(4, {merged_prs: 0, days_with_data: 0})).toBe(
        'No ETA: no throughput recorded in the last 7 days.'
      );
      expect(etaOf(4, null)).toBe('No ETA: no throughput recorded in the last 7 days.');
      expect(etaOf(1, {merged_prs: 9, days_with_data: 3}, 0)).toBe(
        'About a day at 3 merged a day.'
      );
      expect(etaOf(10, {merged_prs: 3, days_with_data: 7}, 0)).toBe(
        'About 24 days at 0.4 merged a day.'
      );
    });

    it('is null when the queue part is missing', () => {
      expect(queueOf({status_page: null} as unknown as FleetSummary)).toBeNull();
      expect(queueOf({status_page: {queue: null}} as unknown as FleetSummary)).toBeNull();
    });
  });

  describe('parkedOf', () => {
    it('groups every hold by who restarts it, with the restart condition, leaving out open calls', () => {
      expect(parkedOf(SUMMARY)).toEqual([
        {
          owner: 'external',
          label: 'Waiting on someone outside',
          items: [
            {
              key: 'fm-vps/bs-dryrun-throwaway',
              title: 'Dry run on a throwaway sheet',
              meta: 'vps',
              note: 'When the sheet API key is issued',
            },
          ],
        },
        {
          owner: 'firstmate',
          label: 'Firstmate restarts it',
          items: [
            {
              key: 'firstmate/weekly-scout',
              title: 'Weekly ecosystem scout',
              meta: 'main · lifekit-stack',
              note: 'Until 2026-11-03',
            },
          ],
        },
      ]);
    });

    it('shows a captain hold that is not an open call, and an unknown owner as firstmate', () => {
      const groups = parkedOf({
        generated_epoch: 1,
        status_page: {
          records: [
            {id: 'a', title: 'A', hold: {owner: 'captain', until: '2026-11-02', reason: 'Pick'}},
            {id: 'b', title: 'B', hold: {owner: 'someone', until: null, reason: null}},
            {id: 'c', title: 'C', hold: null},
          ],
        },
      });

      expect(groups?.map(g => [g.label, g.items.map(i => [i.title, i.note])])).toEqual([
        ['Waiting on you', [['A', 'Until 2026-11-02 · Pick']]],
        ['Firstmate restarts it', [['B', null]]],
      ]);
    });

    it('is null without the records part, so the summary holds stand in', () => {
      expect(parkedOf({generated_epoch: 1})).toBeNull();
      expect(parkedOf({generated_epoch: 1, status_page: null})).toBeNull();
    });
  });

  describe('intakeOf', () => {
    it('reads the job queue depth', () => {
      expect(intakeOf(PAGE)).toEqual({waiting: 2, running: 1, done: 5, failed: 0});
    });

    it('is null when intake was not read', () => {
      expect(intakeOf({intake: null})).toBeNull();
      expect(intakeOf(null)).toBeNull();
    });
  });

  describe('boxDashboardOf', () => {
    const LINK = 'https://grafana.lifekit.example/d/lifekit-box';

    it('is the published link, labelled by its published title', () => {
      expect(boxDashboardOf({box_dashboard: {title: 'Box at a glance', link: LINK}})).toEqual({
        title: 'Box at a glance',
        href: LINK,
      });
      // A missing title labels the link with its own address, never an invented name.
      expect(boxDashboardOf({box_dashboard: {title: '  ', link: LINK}})?.title).toBe(LINK);
    });

    it('is null when the publisher sent none, or a link that is not https', () => {
      expect(boxDashboardOf({})).toBeNull();
      expect(boxDashboardOf({box_dashboard: null})).toBeNull();
      expect(boxDashboardOf({box_dashboard: {title: 'Box at a glance', link: null}})).toBeNull();
      expect(
        boxDashboardOf({box_dashboard: {title: 'Box', link: 'http://grafana/d/lifekit-box'}})
      ).toBeNull();
      expect(
        boxDashboardOf({box_dashboard: {title: 'Box', link: 'javascript:alert(1)'}})
      ).toBeNull();
      expect(boxDashboardOf({box_dashboard: {title: 'Box', link: 'https://'}})).toBeNull();
      expect(boxDashboardOf(null)).toBeNull();
    });
  });

  describe('deliveredDecisionsOf', () => {
    const delivered = (id: string, epoch: number, lines: string[]) => ({
      id,
      title: `Decision ${id}`,
      date: '2026-11-01',
      delivered_epoch: epoch,
      lines,
      items: [],
    });

    it('lists the decisions newest first with their three outcome lines', () => {
      const page: StatusPage = {
        delivered: [
          delivered('0015', 100, ['shipped a', 'changed a', 'still open a']),
          delivered('0016', 200, ['shipped b', 'changed b', 'nothing from this decision']),
        ],
      };
      const list = deliveredDecisionsOf(page);
      expect(list?.map(d => d.id)).toEqual(['0016', '0015']);
      expect(list?.[0].lines).toEqual(['shipped b', 'changed b', 'nothing from this decision']);
      expect(list?.[0].title).toBe('Decision 0016');
    });

    it('is null when the publisher could not read its marks, empty when it sent none', () => {
      expect(deliveredDecisionsOf({delivered: null})).toBeNull();
      expect(deliveredDecisionsOf(null)).toBeNull();
      expect(deliveredDecisionsOf({})).toEqual([]);
      expect(deliveredDecisionsOf({delivered: []})).toEqual([]);
    });
  });

  describe('howItWorksOf', () => {
    it('keeps only the workflows whose owner page exists', () => {
      expect(howItWorksOf(PAGE)).toEqual([
        {
          id: 'queue-to-merge',
          title: 'A task from queue to merge',
          url: 'https://github.com/example-owner/memory/blob/main/workflows/queue-to-merge.md',
        },
      ]);
      expect(howItWorksOf({how_it_works: [{id: 'x', title: 'X', url: null}]})).toEqual([]);
    });

    it('is null when the part is missing', () => {
      expect(howItWorksOf(null)).toBeNull();
    });
  });

  describe('stalledOf', () => {
    const stalledPage = (stalledFixture as unknown as FleetSummary).status_page as StatusPage;
    const now = (stalledFixture as unknown as FleetSummary).generated_epoch;

    it('groups the publisher rows by owner with how long and the threshold crossed', () => {
      const groups = stalledOf(stalledPage, now);

      expect(groups?.map(g => [g.label, g.items.length])).toEqual([
        ['Dev', 1],
        ['Ops', 2],
        ['Firstmate', 1],
      ]);
      expect(groups?.[0].items[0]).toEqual({
        key: 'fm-vps/lifekit-dashboard#101',
        title: 'Old issue that nobody touched',
        meta: 'vps · issue',
        how: 'No change for 9 days, past 7 days',
        href: 'https://github.com/lifekit-hq/lifekit-dashboard/issues/101',
      });
      // Hours under three days unless exact days, and an item with no link has none.
      expect(groups?.[2].items[0].how).toBe('No change for 60 hours, past 2 days');
      expect(groups?.[2].items[0].href).toBeNull();
    });

    it('says what the publisher said when it could not read an age, never a guess', () => {
      const thread = stalledOf(stalledPage, now)?.[1].items[1];

      expect(thread?.how).toBe('Thread records are not reachable, so its age is unknown');
    });

    it('is null without the keys, so an older publisher renders as before', () => {
      expect(stalledOf(PAGE, NOW)).toBeNull();
      expect(stalledOf(null, NOW)).toBeNull();
      expect(stalledOf({...PAGE, stalled: []}, NOW)).toBeNull();
      expect(stalledOf({...PAGE, stalled: [{owner: 'dev', count: 0, items: []}]}, NOW)).toBeNull();
    });

    it('falls back to records[].stalled when the section is missing', () => {
      const withoutSection = {...stalledPage, stalled: undefined};
      const groups = stalledOf(withoutSection, now);

      expect(groups?.map(g => g.owner)).toEqual(['dev']);
      expect(groups?.[0].items[0].title).toContain('Living status page');
    });

    it('falls back to queue.top[].stalled when only the queue marks items, once per item', () => {
      const mark = {since: now - 86400 * 3, threshold: 86400, owner: 'ops'};
      const queueOnly: StatusPage = {
        ...stalledPage,
        stalled: undefined,
        records: [],
        queue: {
          count: 2,
          top: [
            {id: 'pc-capacity', home_id: 'fm-vps', title: 'Publish the PC capacity', stalled: mark},
            {id: 'pc-capacity', home_id: 'fm-vps', title: 'Publish the PC capacity', stalled: mark},
            {id: 'repo-required', home_id: 'firstmate', title: 'Require repo'},
          ],
        },
      };
      const groups = stalledOf(queueOnly, now);

      expect(groups?.map(g => [g.owner, g.items.length])).toEqual([['ops', 1]]);
      expect(groups?.[0].items[0].key).toBe('fm-vps/pc-capacity');
      expect(groups?.[0].items[0].how).toBe('No change for 3 days, past 1 day');
    });

    it('lists the (home, id) keys of every stalled row', () => {
      expect([...stalledKeys(stalledPage)].sort()).toEqual([
        'firstmate/records-review-exec',
        'fm-vps/job-4821',
        'fm-vps/lifekit-dashboard#101',
        'fm-vps/thread-77',
      ]);
    });
  });

  describe('unreadSourcesOf', () => {
    it('writes one not-read line per source the publisher could not read, in its order', () => {
      expect(
        unreadSourcesOf({
          backlog: {read: true, reason: null},
          a2a: {read: false, reason: 'no relay or session records reachable'},
          kit_held: {read: false, reason: ' FLEET_KIT_HELD_CMD is not set '},
        })
      ).toEqual([
        'a2a not read: no relay or session records reachable',
        'kit held not read: FLEET_KIT_HELD_CMD is not set',
      ]);
    });

    it('still says a source is not read when the publisher gave no reason', () => {
      expect(unreadSourcesOf({scout: {read: false}})).toEqual(['scout not read: no reason given']);
    });

    it('adds nothing for a missing map or sources that were all read', () => {
      expect(unreadSourcesOf(undefined)).toEqual([]);
      expect(unreadSourcesOf(null)).toEqual([]);
      expect(unreadSourcesOf({github: {read: true}, clip: null})).toEqual([]);
    });
  });

  describe('stalledUnreadOf', () => {
    it('names the unread stalled sources even when nothing stalled was found', () => {
      const page = itemsFixture.status_page as unknown as StatusPage;
      expect(stalledOf(page, NOW)).toBeNull();
      expect(stalledUnreadOf(page)).toEqual([
        'a2a not read: no relay or session records reachable',
        'scout not read: FLEET_SCOUT_STATE is not set',
      ]);
    });

    it('is the Unavailable line when the publisher could not read the stalled file', () => {
      expect(
        stalledUnreadOf({stalled: null, stalled_sources: null, errors: ['stalled file unreadable']})
      ).toEqual(['Unavailable: stalled file unreadable.']);
    });

    it('is empty for an older page with no stalled_sources', () => {
      expect(stalledUnreadOf(PAGE)).toEqual([]);
      expect(stalledUnreadOf(null)).toEqual([]);
    });
  });

  describe('itemsOf', () => {
    const page = itemsFixture.status_page as unknown as StatusPage;

    it('groups the items by owner, oldest first, with store, stage and since', () => {
      const view = itemsOf(page, NOW);
      expect(view?.groups?.map(g => g.label)).toEqual(['Finance', 'Reader', 'Scout']);
      const finance = view?.groups?.[0].items ?? [];
      expect(finance.map(i => i.title)).toEqual(['V: Promote thesis revision to decide']);
      expect(finance[0]).toMatchObject({store: 'finance-db', stage: null, href: null});
      expect(finance[0].since).toBe('2d ago');
      // A doc-door document's stage is its open state; a job's is its queue stage.
      expect(view?.groups?.[1].items[0].stage).toBe('drive-pending');
      expect(view?.groups?.[2].items[0]).toMatchObject({store: 'jobq', stage: 'queued'});
    });

    it('carries a line per unread item source', () => {
      expect(itemsOf(page, NOW)?.unread).toEqual(['needs you not read: needs-you ledger missing']);
    });

    it('leaves out since when the item has no time of its own', () => {
      const view = itemsOf({items: [{id: 'jobq:1', owner: 'ops', since: null}]}, NOW);
      expect(view?.groups?.[0].items[0]).toMatchObject({title: 'jobq:1', since: null});
    });

    it('is the Unavailable line when the publisher sent no item sources at all', () => {
      expect(itemsOf({items: null, item_sources: null}, NOW)).toEqual({
        groups: null,
        unread: ['Unavailable: the publisher sent nothing for this part.'],
      });
    });

    it('keeps the unread lines when the items list is missing, and is null with neither', () => {
      expect(itemsOf({item_sources: {finance: {read: false, reason: 'x'}}}, NOW)).toEqual({
        groups: null,
        unread: ['finance not read: x'],
      });
      expect(itemsOf(PAGE, NOW)).toBeNull();
      expect(itemsOf(null, NOW)).toBeNull();
    });
  });
});
