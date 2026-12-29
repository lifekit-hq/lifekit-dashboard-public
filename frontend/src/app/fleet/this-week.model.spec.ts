import {type FleetSummary} from './fleet.model';
import fixture from './testing/fleet-summary-status-page.json';
import {thisWeekOf} from './this-week.model';

const summary = fixture as unknown as FleetSummary;

function withList(goalOutcomes: unknown): FleetSummary {
  return {
    ...summary,
    status_page: {...summary.status_page, goal_outcomes: goalOutcomes},
  } as unknown as FleetSummary;
}

describe('thisWeekOf', () => {
  it('keeps the publisher rank order with each goal count and outcome lines', () => {
    const view = thisWeekOf(summary);

    expect(view?.since).toBe('since Sat 10 Oct');
    expect(view?.goals.map(g => [g.name, g.count])).toEqual([
      ['Focus area', '2'],
      ['Finance', '1'],
      ['Basket', '0'],
    ]);
    const [first] = view?.goals[0].outcomes ?? [];
    expect(first.text).toBe('Two review sessions done, with written feedback');
    expect(first.url).toBe('https://github.com/example-owner/focus-area/issues/41');
    expect(first.date).toBe('Thu 15 Oct');
  });

  it('keeps a goal with zero outcomes as a zero, never a dropped row', () => {
    const basket = thisWeekOf(summary)?.goals.find(g => g.name === 'Basket');

    expect(basket?.count).toBe('0');
    expect(basket?.outcomes).toEqual([]);
  });

  it('is null when the goal_outcomes key is missing or not a list', () => {
    const page: Record<string, unknown> = {...summary.status_page};
    delete page['goal_outcomes'];

    expect(thisWeekOf({...summary, status_page: page} as unknown as FleetSummary)).toBeNull();
    expect(thisWeekOf({...summary, status_page: null})).toBeNull();
    expect(thisWeekOf(withList(null))).toBeNull();
    expect(thisWeekOf(withList({goal: 'x'}))).toBeNull();
  });

  it('ignores a goal_outcomes list outside the status page', () => {
    const view = thisWeekOf({
      ...summary,
      status_page: null,
      goal_outcomes: [{goal: 'Gym', landed_count: 0, outcomes: []}],
    } as unknown as FleetSummary);

    expect(view).toBeNull();
  });

  it('shows the plain title of an outcome whose text carries an address, the link in its own field', () => {
    // Taken verbatim from the published home-summary.json of 2026-12-10.
    const view = thisWeekOf(
      withList([
        {
          goal: 'Focus area',
          landed_count: 1,
          outcomes: [
            {
              text: '`GLOSSARY.md` is at the repo root, moved with `git mv` so history follows; no `CONTEXT.md` remains, and nothing links to it. That includes `AGENTS.md` once https://github.com/example-owner/focus-area/pull/8 (harness exercise 1 of #7) has merged…',
              kind: 'pr',
              ref: 'https://github.com/example-owner/focus-area/pull/25',
              at: 1796857197,
            },
            {text: 'data/clip-scout/report.md', ref: 'https://youtu.be/PjkCGEQyzA0'},
          ],
        },
      ])
    );

    expect(view?.goals[0].outcomes.map(o => [o.text, o.url])).toEqual([
      [
        '`GLOSSARY.md` is at the repo root, moved with `git mv` so history follows; no `CONTEXT.md` remains, and nothing links to it. That includes `AGENTS.md` once (harness exercise 1 of #7) has',
        'https://github.com/example-owner/focus-area/pull/25',
      ],
      ['Untitled outcome', 'https://youtu.be/PjkCGEQyzA0'],
    ]);
  });

  it('links an outcome to the address in its text when its ref is not an address', () => {
    const view = thisWeekOf(
      withList([
        {
          goal: 'Focus area',
          outcomes: [
            {text: 'https://github.com/example-owner/focus-area/pull/57', ref: 'pr:57'},
            {text: 'Mock review notes https://github.com/example-owner/focus-area/pull/58.'},
            {text: 'Cut short https://github.com/example-owner/focus-area…', ref: 'pr:59'},
          ],
        },
      ])
    );

    expect(view?.goals[0].outcomes.map(o => [o.text, o.url])).toEqual([
      ['Untitled outcome', 'https://github.com/example-owner/focus-area/pull/57'],
      ['Mock review notes', 'https://github.com/example-owner/focus-area/pull/58'],
      ['Cut short', null],
    ]);
  });

  it('links only http(s) refs, and shows a gap for a missing count or time', () => {
    const view = thisWeekOf(
      withList([
        {
          goal: 'Shorts',
          outcomes: [
            {text: 'Clip published', ref: 'javascript:alert(1)', at: 'not a date'},
            {text: 'Second clip', ref: 'clip:42', at: 1_760_000_000},
            {text: '  ', ref: 'https://example.com'},
          ],
        },
        {goal: '', landed_count: 3},
        null,
      ])
    );

    expect(view?.goals.length).toBe(1);
    const [goal] = view?.goals ?? [];
    expect(goal.count).toBe('-');
    expect(goal.outcomes.map(o => [o.text, o.url, o.date])).toEqual([
      ['Clip published', null, null],
      ['Second clip', null, 'Thu 9 Oct'],
    ]);
    expect(view?.since).toBeNull();
  });
});
