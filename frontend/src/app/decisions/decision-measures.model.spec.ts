/* eslint-disable @typescript-eslint/naming-convention -- the publisher's fields are snake_case */
import {type FleetSummary} from '../fleet/fleet.model';
import statusPage from '../fleet/testing/fleet-summary-status-page.json';
import {type DecisionMeasures, decisionMeasuresOf} from './decision-measures.model';

const summary = (measures: unknown): FleetSummary =>
  ({
    generated_epoch: 1,
    status_page: {decision_measures: measures},
  }) as unknown as FleetSummary;

describe('decisionMeasuresOf', () => {
  it('words this week and last from the publisher key, with one cell per origin', () => {
    const view = decisionMeasuresOf(statusPage as unknown as FleetSummary);

    expect(view.published).toBe(true);
    expect(view.thisWeek).toMatchObject({
      period: '2026-W50, 7 Dec to 13 Dec, so far',
      reached: '7 / 10',
      picked: '3 of 4',
      reversed: '1',
      underTarget: true,
      gap: null,
    });
    expect(view.thisWeek.origins).toEqual([
      {group: 'Filed by', label: 'agent', count: 1},
      {group: 'Filed by', label: 'lifekit-vps', count: 6},
      {group: 'From', label: 'vps', count: 7},
    ]);
    expect(view.lastWeek).toMatchObject({
      period: '2026-W49, 30 Nov to 6 Dec',
      reached: '12 / 10',
      picked: '6 of 9',
      reversed: '2',
      underTarget: false,
    });
    expect(view.target).toBe('Target: under 10 calls a week by 21 Dec 2026 (decision 0017)');
    expect(view.reasons).toEqual([]);
  });

  it('is unknown, never 0, when the publisher sent no key', () => {
    for (const status_page of [undefined, null, {}, {decision_measures: null}]) {
      const view = decisionMeasuresOf({generated_epoch: 1, status_page} as FleetSummary);

      expect(view.published).toBe(false);
      expect(view.thisWeek).toMatchObject({
        reached: 'unknown',
        picked: 'unknown',
        reversed: 'unknown',
      });
      expect(view.thisWeek.gap).toContain('has not published the decision measures');
      expect(view.target).toBeNull();
    }
  });

  it('is unknown with the publisher reason for a week that was not read', () => {
    const view = decisionMeasuresOf(
      summary({
        read: false,
        reason: 'unread: last_week',
        target: {under_per_week: 10},
        this_week: {
          read: true,
          recorded: true,
          reached_him: 3,
          answered: 0,
          picked_recommendation: 0,
          reversals: 0,
        },
        last_week: {read: false, reason: 'fleet-policy register unreadable (TimeoutExpired)'},
      } satisfies DecisionMeasures)
    );

    expect(view.thisWeek).toMatchObject({reached: '3 / 10', picked: '0 of 0', reversed: '0'});
    expect(view.lastWeek).toMatchObject({reached: 'unknown', underTarget: null});
    expect(view.lastWeek.gap).toBe(
      'Last week is unknown: fleet-policy register unreadable (TimeoutExpired)'
    );
    expect(view.reasons).toEqual(['unread: last_week']);
  });

  it('keeps a week no record reaches back to unknown, not 0', () => {
    const view = decisionMeasuresOf(
      summary({
        read: true,
        target: {under_per_week: 10},
        this_week: {
          read: true,
          recorded: false,
          reached_him: null,
          answered: null,
          reversals: null,
        },
        last_week: {read: true, recorded: false},
      })
    );

    expect(view.thisWeek).toMatchObject({
      reached: 'unknown',
      picked: 'unknown',
      reversed: 'unknown',
    });
    expect(view.thisWeek.gap).toContain('no decision record reaches back');
  });

  it('treats a value of the wrong shape as unknown and shows the count alone with no target', () => {
    const view = decisionMeasuresOf(
      summary({
        read: true,
        this_week: {
          read: true,
          recorded: true,
          reached_him: 4,
          answered: 'x',
          picked_recommendation: 2,
          reversals: -1,
          reached_him_by_actor: {agent: 'many', bot: 2},
        },
        last_week: 'nope',
      })
    );

    expect(view.thisWeek).toMatchObject({reached: '4', picked: 'unknown', reversed: 'unknown'});
    expect(view.thisWeek.origins).toEqual([{group: 'Filed by', label: 'bot', count: 2}]);
    expect(view.lastWeek.reached).toBe('unknown');
  });

  it('calls a week at the target over it: under means below', () => {
    const view = decisionMeasuresOf(
      summary({
        read: true,
        target: {under_per_week: 10},
        this_week: {read: true, recorded: true, reached_him: 10},
      })
    );

    expect(view.thisWeek.underTarget).toBe(false);
  });
});
