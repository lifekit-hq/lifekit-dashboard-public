import {
  asksOf,
  askVerb,
  askWaited,
  boardUrlIn,
  columnOf,
  healthOf,
  homeLabel,
  itemKey,
  landedOf,
  laterOf,
  linkSegments,
  plainTitle,
  reportHref,
  safeBoardUrl,
  stalledCount,
  stateSince,
  workingOf,
} from './fleet.model';
import fixture from './testing/fleet-summary.json';
import twoHomes from './testing/fleet-summary-two-homes.json';

describe('a board address only in the full question', () => {
  const board = 'http://dashboard-host.example.ts.net:4387/session/12b5d64c38b4ae60';

  it('finds it in question when the short title and the cut reason lack it', () => {
    const [ask] = asksOf({
      generated_epoch: 1,
      decisions_open: [
        {
          id: 'glossary-board-review',
          home_id: 'fm-vps',
          title_plain: 'Glossary board review',
          summary: 'Review the glossary',
          ask: {question: 'Review the glossary board'},
          reason:
            'The glossary board is ready for your review; open it and pick the wording for ever…',
          question: `Review the glossary board at ${board} and pick the wording, see also https://example.com/notes`,
        },
      ],
    } as never);
    expect(ask.boardUrl).toBe(board);
  });

  it('prefers the Lavish session address over another link in the question', () => {
    const [ask] = asksOf({
      generated_epoch: 1,
      decisions_open: [{id: 'a', question: `Notes https://example.com/a then the board ${board}`}],
    } as never);
    expect(ask.boardUrl).toBe(board);
  });
});

describe('a task row with a board address', () => {
  const board = 'http://dashboard-host.example.ts.net:4387/session/12b5d64c38b4ae60';

  it('carries open_url, else board_url, and nothing for an unsafe address', () => {
    const rows = workingOf(
      {
        generated_epoch: 1,
        active_children: [
          {id: 'a', state: 'working', open_url: board},
          {id: 'b', state: 'working', board_url: board},
          {id: 'c', state: 'working', board_url: 'javascript:alert(1)'},
        ],
      } as never,
      10
    );
    expect(rows.map(r => r.boardUrl)).toEqual([board, board, null]);
  });
});

describe('fleet helpers', () => {
  describe('addresses in a call text', () => {
    const LAVISH = 'https://dashboard-host.example.ts.net:4387/session/0123456789abcdef';

    it('splits a text into plain parts and whole addresses, without the sentence punctuation', () => {
      expect(
        linkSegments(`Board ${LAVISH}. Then (see http://127.0.0.1:4387/session/ab), done`)
      ).toEqual([
        {text: 'Board ', href: null},
        {text: LAVISH, href: LAVISH},
        {text: '. Then (see ', href: null},
        {text: 'http://127.0.0.1:4387/session/ab', href: 'http://127.0.0.1:4387/session/ab'},
        {text: '), done', href: null},
      ]);
      expect(linkSegments(null)).toEqual([]);
      expect(linkSegments('no address here')).toEqual([{text: 'no address here', href: null}]);
    });

    it('never links an address the publisher cut short, and links a whole one', () => {
      expect(linkSegments('Plan - Board https://lifekit-vps.ta…')).toEqual([
        {text: 'Plan - Board https://lifekit-vps.ta…', href: null},
      ]);
      expect(linkSegments('Plan - Board https://lifekit-vps.ta...')).toEqual([
        {text: 'Plan - Board https://lifekit-vps.ta...', href: null},
      ]);
      expect(boardUrlIn('Board https://lifekit-vps.ta…')).toBeNull();
      expect(linkSegments('See https://example.org/x.')).toEqual([
        {text: 'See ', href: null},
        {text: 'https://example.org/x', href: 'https://example.org/x'},
        {text: '.', href: null},
      ]);
    });

    it('never links another scheme', () => {
      expect(linkSegments('javascript:alert(1) data:text/html,x')).toEqual([
        {text: 'javascript:alert(1) data:text/html,x', href: null},
      ]);
    });

    it('prefers a Lavish board over another address, else takes the first', () => {
      expect(boardUrlIn('see https://example.org/x', `board ${LAVISH}`)).toBe(LAVISH);
      expect(boardUrlIn('see https://example.org/x and https://example.org/y')).toBe(
        'https://example.org/x'
      );
      expect(boardUrlIn('nothing', null)).toBeNull();
    });

    it('takes the board from the body when the payload has no board field', () => {
      const [ask] = asksOf({
        generated_epoch: 1,
        decisions_open: [
          {
            id: 'vibes',
            summary: `Nine vibe picks on the calibration board ${LAVISH} to confirm`,
            ask: {
              question: 'Which picks stand?',
              options: [{id: 'a', label: 'All nine', recommended: true}],
            },
          },
        ],
      });
      expect(ask.boardUrl).toBe(LAVISH);
    });

    it('lets the structured field win and leaves a call with no address alone', () => {
      const [withField, plain] = asksOf({
        generated_epoch: 1,
        decisions_open: [
          {id: 'a', summary: 'Look at https://example.org/x', board_url: LAVISH},
          {id: 'b', summary: 'Pick the logo'},
        ],
      });
      expect(withField.boardUrl).toBe(LAVISH);
      expect(plain.boardUrl).toBeNull();
    });
  });

  it('maps states to columns, defaulting unknown ones to Idle', () => {
    expect(columnOf('working')).toBe('working');
    expect(columnOf('failed')).toBe('blocked');
    expect(columnOf('needs-decision')).toBe('needs-you');
    expect(columnOf('something-new')).toBe('idle');
  });

  it('reads when a state began from either epoch field', () => {
    expect(stateSince({id: 'a', state: 'working', since_epoch: 940})).toBe(940);
    expect(stateSince({id: 'a', state: 'working', state_epoch: 940})).toBe(940);
    expect(stateSince({id: 'a', state: 'working'})).toBeNull();
  });

  it('only links http(s) boards', () => {
    expect(safeBoardUrl('https://x.example/b')).toBe('https://x.example/b');
    expect(safeBoardUrl('data:text/html,x')).toBeNull();
    expect(safeBoardUrl('not a url')).toBeNull();
    expect(safeBoardUrl(undefined)).toBeNull();
  });

  it('serves a published report through the backend and refuses anything else relative', () => {
    expect(reportHref('reports/abc-1/report.md')).toBe('/api/reports/abc-1/report.md');
    expect(reportHref('reports/../x/report.md')).toBeNull();
    expect(reportHref('https://x.example/r')).toBe('https://x.example/r');
    expect(reportHref(null)).toBeNull();
  });

  it('strips ids, kinds and commit prefixes from captain-facing titles', () => {
    expect(plainTitle('Scout: edge IdP run: 01HZZZZZZZZZZZZZZZZZZZZZZZ')).toBe('Edge IdP');
    expect(plainTitle('feat(home): add the thing')).toBe('Add the thing');
    expect(plainTitle('lifekit-dashboard#12 fleet view: Show the fleet')).toBe('Show the fleet');
    expect(plainTitle('Cut off mid wo…')).toBe('Cut off mid');
    expect(plainTitle('', 'Untitled task')).toBe('Untitled task');
  });

  it('strips web addresses and report paths from titles, keeping the words around them', () => {
    expect(plainTitle('Scout: pick a source https://github.com/lifekit-hq/clip/issues/12')).toBe(
      'Pick a source'
    );
    expect(plainTitle('Review the sources (https://example.com/a?b=1) before Friday')).toBe(
      'Review the sources before Friday'
    );
    expect(plainTitle('Answer needed, see data/clip-gta6-sources/report.md')).toBe(
      'Answer needed, see'
    );
    // Allowed: plain words that merely mention a domain or a data folder stay.
    expect(plainTitle('Move data to the new store')).toBe('Move data to the new store');
    expect(plainTitle('Fix the https redirect')).toBe('Fix the https redirect');
  });

  it('strips the addresses and report paths the live feed carries in its titles', () => {
    // Taken verbatim from the published home-summary.json of 2026-12-10.
    expect(
      plainTitle(
        'Issue: https://github.com/lifekit-hq/lifekit-stack/issues/895 host timers reinstall and after-hour measure'
      )
    ).toBe('Issue: host timers reinstall and after-hour measure');
    expect(
      plainTitle(
        'Re-check Infinitary (not before 2027-01-01): arm64 Linux builds, 1.0, firstmate README pointer, firstmate upstream maintenance; baseline data/infinitary-scout/report.md'
      )
    ).toBe(
      'Re-check Infinitary (not before 2027-01-01): arm64 Linux builds, 1.0, firstmate README pointer, firstmate upstream maintenance; baseline'
    );
    expect(
      plainTitle(
        'Which store is the single source of truth for secret values. Report data/scout-secrets-ssot/report.md section 7, issue https://github.com/lifekit-hq/lifekit-stack/issues/1009'
      )
    ).toBe('Which store is the single source of truth for secret values. Report section 7, issue');
  });

  describe('against the fixture', () => {
    const summary = fixture as never;

    it('treats every decisions_open item as an ask, asked or not, unroutable ids included', () => {
      const asks = asksOf(summary);
      expect(asks.map(a => a.id)).toEqual(['export-format', 'd-noask', '-bad id', 'd-evil']);
      expect(asks[0].options).toEqual([
        {label: 'JSON', recommended: true},
        {label: 'CSV', recommended: false},
      ]);
      expect(asks[0].boardUrl).toContain('/session/abc');
    });

    describe('a call reason in the fleet-policy format', () => {
      const asksFor = (reason: string, ask?: object) =>
        asksOf({
          generated_epoch: 1,
          decisions_open: [{id: 'c1', summary: 'Close the epic', reason, ask}],
        } as never);

      it('decodes opts into options, the rec first and recommended, and shows only the free reason', () => {
        const [ask] = asksFor(
          '[Tier 2 reversible] [P1 monday=2026-10-26] rec=keep opts: close=Close the epic; keep=Keep it open - All checks met'
        );
        expect(ask.options).toEqual([
          {label: 'Keep it open', recommended: true},
          {label: 'Close the epic', recommended: false},
        ]);
        expect(ask.reason).toBe('All checks met');
        expect(ask.owed).toBe(false);
        expect(ask.emergency).toBe(false);
      });

      it('turns a rec with no opts into one recommended option labelled with the rec text', () => {
        const [ask] = asksFor(
          '[Tier 2 reversible] [P1 monday=2026-10-26] rec=close the epic - Close devclaw epic 343 - all five finish checks are met'
        );
        expect(ask.options).toEqual([{label: 'close the epic', recommended: true}]);
        expect(ask.reason).toBe('Close devclaw epic 343 - all five finish checks are met');
      });

      it('drops a closing Board clause when the call has a board address, and keeps it otherwise', () => {
        const [withBoard] = asksFor('rec=go - Plan ready - Board https://lifekit-vps.ta…', {
          question: 'Approve?',
          link: 'https://dashboard-host.example.ts.net:4387/session/ab',
        });
        expect(withBoard.reason).toBe('Plan ready');
        expect(withBoard.boardUrl).toBe('https://dashboard-host.example.ts.net:4387/session/ab');
        const [noBoard] = asksFor('rec=go - Plan ready - Board https://lifekit-vps.ta…');
        expect(noBoard.boardUrl).toBeNull();
        expect(noBoard.reason).toBe('Plan ready - Board https://lifekit-vps.ta…');
      });

      it('hides the markers for a reserved emergency call and keeps it an emergency', () => {
        const [ask] = asksFor(
          '[Tier 2 reserved=spend] [P1 emergency=outage] rec=pay - Vendor down'
        );
        expect(ask.reason).toBe('Vendor down');
        expect(ask.emergency).toBe(true);
        expect(ask.options).toHaveLength(1);
      });

      it('leaves a reason with no rec as plain text and the call owed', () => {
        const [ask] = asksFor('[P1 monday=2026-10-26] Needs a decision');
        expect(ask.reason).toBe('Needs a decision');
        expect(ask.options).toEqual([]);
        expect(ask.owed).toBe(true);
      });

      it('prefers the publisher ask over the decoded reason', () => {
        const [ask] = asksFor('[P1 monday=2026-10-26] rec=x opts: x=Decoded; y=Other', {
          question: 'Q?',
          options: [{id: 'json', label: 'JSON', recommended: true}],
        });
        expect(ask.options).toEqual([{label: 'JSON', recommended: true}]);
      });

      it('carries the ask detail with its line breaks, and none when it is absent or blank', () => {
        const detail = '1. Rename the repo: rec yes\n2. Drop the old cron: rec no';
        const [withDetail] = asksFor('', {question: 'Q?', detail: `  ${detail}\n`});
        expect(withDetail.detail).toBe(detail);
        expect(asksFor('', {question: 'Q?'})[0].detail).toBeNull();
        expect(asksFor('', {question: 'Q?', detail: '  '})[0].detail).toBeNull();
        expect(asksFor('')[0].detail).toBeNull();
      });

      it('always carries ask.link as its own link, whatever board Open board opens', () => {
        const link = 'https://dashboard-host.example.ts.net:4387/session/ab';
        const [onlyLink] = asksFor('', {question: 'Q?', link});
        expect(onlyLink.boardUrl).toBe(link);
        expect(onlyLink.link).toBe(link);
        const [both] = asksOf({
          generated_epoch: 1,
          decisions_open: [
            {
              id: 'c1',
              summary: 'S',
              board_url: 'https://board.example/s/1',
              ask: {question: 'Q?', link},
            },
          ],
        } as never);
        expect(both.boardUrl).toBe('https://board.example/s/1');
        expect(both.link).toBe(link);
        expect(asksFor('', {question: 'Q?', link: 'javascript:alert(1)'})[0].link).toBeNull();
      });
    });

    it('asks the summary when there is no ask.question', () => {
      const ask = asksOf(summary)[1];
      expect(ask.question).toBe('Pick the logo');
      expect(ask.options).toEqual([]);
      expect(ask.boardUrl).toBeNull();
    });

    it('treats a summary without home_id as the single legacy home', () => {
      const [ask] = asksOf(summary);
      expect(ask).toMatchObject({homeId: null, home: null});
      expect(ask.key).toBe(itemKey(null, 'export-format'));
      expect(ask.meta).toBe('finance-sentry');
    });

    it('labels the row with the question without its address and report path, the card keeps both', () => {
      // The secrets-d1-store call's text, taken from the published home-summary.json of 2026-12-10.
      const question =
        'Which store is the single source of truth for secret values. Report data/scout-secrets-ssot/report.md section 7, issue https://github.com/lifekit-hq/lifekit-stack/issues/1009';
      const [ask] = asksOf({
        generated_epoch: 1,
        decisions_open: [
          {
            id: 'secrets-d1-store',
            home_id: 'fm-vps',
            summary: 'Secrets D1: the one store for secret values',
            ask: {question, options: [{id: 'a', label: 'Keep SOPS+age, add a registry'}]},
          },
        ],
      } as never);
      expect(ask.label).toBe(
        'Which store is the single source of truth for secret values. Report section 7, issue'
      );
      expect(ask.question).toBe(question);
    });

    it('labels a question that is only an address with the call title', () => {
      const [ask] = asksOf({
        generated_epoch: 1,
        decisions_open: [
          {
            id: 'a',
            summary: 'Pick the board wording',
            ask: {question: 'https://example.com/board data/glossary/report.md'},
          },
        ],
      } as never);
      expect(ask.label).toBe('Pick the board wording');
      expect(asksOf({generated_epoch: 1, decisions_open: [{id: 'b'}]})[0].label).toBe(
        'Needs your call'
      );
    });

    it('still counts an item that has neither ask nor summary', () => {
      const [ask] = asksOf({generated_epoch: 1, decisions_open: [{id: 'a'}]});
      expect(ask.question).toBe('Needs your call');
    });

    it('lists only working tasks, with no run id in the title', () => {
      const rows = workingOf(summary, 1_000_060);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({title: 'Edge IdP', project: 'lifekit-stack', age: '11m'});
      expect(rows[0].href).toBe('https://boards.example/scout-a');
    });

    it('links landed work to its PR or report, and nothing else', () => {
      const rows = landedOf(summary);
      expect(rows.map(r => r.href)).toEqual([
        'https://github.com/lifekit-hq/lifekit-dashboard/pull/1',
        '/api/reports/l2/report.md',
        null,
        null,
        null,
      ]);
      expect(rows[0].title).toBe('Add the thing');
    });

    it('fills Later from holds and the queued holds, never from a call or a plain queue item', () => {
      const later = laterOf(summary);
      expect(later.groups.map(g => [g.label, g.items.map(i => i.id)])).toEqual([
        ['Waiting on proposals', ['h1']],
        ['Waiting on your word', ['h2']],
        ['Blocked', ['q-blocked']],
        ['Waiting a while', ['q-external']],
      ]);
      expect(later.groups[2].items[0].note).toBe('waits on the theme sync');
      expect(later.groups[3].items[0]).toMatchObject({
        id: 'q-external',
        note: 'waiting on external system',
      });
    });

    it('counts the queued holds on top of the holds the publisher reports but did not list', () => {
      // counts.holds 5 with two listed: three unlisted holds plus the two queued holds (the dated
      // one is in Next).
      expect(laterOf(summary).total).toBe(7);
      expect(laterOf({...(summary as object), counts: {holds: 1}} as never).total).toBe(4);
    });

    it('does not count a hold that is also an ask, or a repeated hold, as unlisted', () => {
      const asked = {
        generated_epoch: 1,
        holds: [{id: 'x'}],
        decisions_open: [{id: 'x', summary: 'A call'}],
        counts: {holds: 1},
      };
      expect(laterOf(asked)).toEqual({total: 0, groups: []});
      const repeated = {generated_epoch: 1, holds: [{id: 'x'}, {id: 'x'}], counts: {holds: 2}};
      expect(laterOf(repeated).total).toBe(1);
    });

    it('parks a dated queued item that carries no date instead of dropping it', () => {
      const later = laterOf({
        generated_epoch: 1,
        queued: [{id: 'nodate', title: 'No date given', hold_bucket: 'dated'}],
      });
      expect(later.groups.map(g => [g.label, g.items.map(i => i.id)])).toEqual([
        ['Back on a date', ['nodate']],
      ]);
      expect(later.total).toBe(1);
    });

    it('falls back to holds alone when the summary has no queued list', () => {
      const later = laterOf({...(summary as object), queued: undefined} as never);
      expect(later.groups.flatMap(g => g.items.map(i => i.id))).toEqual(['h1', 'h2']);
    });

    it('counts stuck tasks', () => {
      expect(stalledCount(summary)).toBe(1);
    });

    it('adds the publisher stalled items without counting a blocked worker twice', () => {
      // ship-c is the one blocked worker; its backlog item is also stalled: still one.
      const keys = new Set(['/ship-c', '/some-issue', 'firstmate/silent-item']);
      expect(stalledCount(summary, keys)).toBe(3);
      expect(stalledCount(summary, new Set())).toBe(1);
    });
  });

  describe('healthOf', () => {
    const base = {generated_epoch: 1000};

    it('is one calm line when everything is fresh', () => {
      expect(healthOf(base, 1060, false, 0)).toEqual({
        tone: 'ok',
        text: 'Up to date, updated 1m ago.',
      });
    });

    it('says just now inside the first minute and counts weeks after a week', () => {
      expect(healthOf(base, 1030, false, 0).text).toBe('Up to date, updated just now.');
      expect(healthOf(base, 1000 + 15 * 86_400, true, 0).text).toContain(
        'showing the update from 2w ago'
      );
    });

    it('joins every problem in one line and never echoes the publisher reason', () => {
      const line = healthOf(
        {...base, valid: false, reason: 'child ship-x has no backlog'},
        4600,
        true,
        2
      );
      expect(line.tone).toBe('warn');
      expect(line.text).toContain('Offline');
      expect(line.text).toContain('incomplete');
      expect(line.text).toContain('2 tasks are stuck');
      expect(line.text).not.toContain('ship-x');
    });

    it('does not call a terminal_in_flight home incomplete, but keeps every other invalidity', () => {
      const inFlight = {kind: 'terminal_in_flight', ids: ['t1']};
      const homes = (a: object, b: object) => ({
        generated_epoch: 1000,
        valid: false,
        homes: [
          {id: 'firstmate', ...a},
          {id: 'fm-vps', ...b},
        ],
      });
      expect(
        healthOf(
          homes({valid: false, invalidity: inFlight}, {valid: false, invalidity: inFlight}),
          1060,
          false,
          0
        ).text
      ).toBe('Up to date, updated 1m ago.');
      expect(
        healthOf(
          homes(
            {valid: false, invalidity: inFlight},
            {valid: false, invalidity: {kind: 'x', ids: []}}
          ),
          1060,
          false,
          0
        ).text
      ).toBe('The vps home is incomplete, so some items may be missing.');
      expect(
        healthOf(homes({valid: false, invalidity: inFlight}, {valid: false}), 1060, false, 0).text
      ).toBe('The vps home is incomplete, so some items may be missing.');
    });

    it('stays fresh for 15 minutes and flags a summary nothing has refreshed', () => {
      expect(healthOf(base, 1000 + 14 * 60, false, 0).text).toContain('Up to date');
      expect(healthOf(base, 1000 + 16 * 60, false, 0).text).toBe('No update for 16m.');
      expect(healthOf(base, 4600, false, 0).text).toBe('No update for 1h.');
    });
  });

  describe('with two homes', () => {
    const summary = twoHomes as never;

    it('names firstmate main and fm-vps vps, and any other home by its id', () => {
      expect(homeLabel('firstmate')).toBe('main');
      expect(homeLabel('fm-vps')).toBe('vps');
      expect(homeLabel('fm-lab')).toBe('fm-lab');
      expect(homeLabel(undefined)).toBeNull();
    });

    it('keeps the same decision id in two homes as two asks', () => {
      const asks = asksOf(summary);
      expect(asks.map(a => [a.key, a.home])).toEqual([
        ['fm-vps/export-format', 'vps'],
        ['firstmate/export-format', 'main'],
        ['firstmate/rename', 'main'],
      ]);
      expect(asks.map(a => a.meta)).toEqual([
        'vps · finance-sentry',
        'main · lifekit-stack',
        'main',
      ]);
      expect(asks[1].question).toBe('Which format should the weekly report use?');
    });

    it('lists one entry per home and id in Later, and one ask per home and id', () => {
      const later = laterOf(summary);
      const items = later.groups.flatMap(g => g.items);
      expect(items.map(i => i.key)).toEqual(['fm-vps/h1', 'firstmate/h1']);
      expect(later.total).toBe(2);
      expect(asksOf(summary).map(a => a.key)).toEqual([
        'fm-vps/export-format',
        'firstmate/export-format',
        'firstmate/rename',
      ]);
    });

    it('labels working and landed rows with their home', () => {
      expect(workingOf(summary, 1_000_060).map(r => [r.key, r.meta])).toEqual([
        ['fm-vps/t1', 'vps · lifekit-stack'],
        ['firstmate/t1', 'main · finance-sentry'],
      ]);
      expect(landedOf(summary).map(r => [r.key, r.meta])).toEqual([
        ['fm-vps/l1', 'vps · lifekit-dashboard'],
        ['firstmate/l1', 'main'],
      ]);
    });

    it('names the incomplete home instead of the whole summary', () => {
      expect(healthOf(summary, 1_000_060, false, 0).text).toBe(
        'The main home is incomplete, so some items may be missing.'
      );
      const bothOut = {
        generated_epoch: 1000,
        valid: false,
        homes: [
          {id: 'firstmate', published: false, valid: false},
          {id: 'fm-vps', published: true, valid: false},
        ],
      };
      expect(healthOf(bothOut, 1060, false, 0).text).toContain(
        'The main and vps homes are incomplete'
      );
    });
  });

  describe('askVerb', () => {
    it('leads an emergency with its own word', () => {
      expect(askVerb({emergency: true})).toEqual({label: 'Emergency', variant: 'error'});
    });

    // Intent: the page's answer relay is retired, so no call asks to Choose or Reply here.
    it('says Review for every other call', () => {
      expect(askVerb({emergency: false})).toEqual({label: 'Review', variant: 'neutral'});
    });
  });

  describe('askWaited', () => {
    it('is a word for a row: Today, 1 day, N days, nothing when unknown', () => {
      expect(askWaited(null)).toBe('');
      expect(askWaited(0.4)).toBe('Today');
      expect(askWaited(1)).toBe('1 day');
      expect(askWaited(3.9)).toBe('3 days');
    });
  });
});
