import {durationText, NO_VALUE, pipelineOf, pipelineUnavailable} from './pipeline.model';
import {type StatusPage} from './status-page.model';
import fixture from './testing/fleet-summary-pipeline.json';

const page = fixture.status_page as unknown as StatusPage;

describe('pipelineOf', () => {
  it('groups the rows by the six stages in order, an empty stage with no rows', () => {
    const view = pipelineOf(page);

    expect(view?.stages.map(s => s.label)).toEqual([
      'Capture',
      'Evaluate',
      'Shape',
      'Build',
      'Deliver',
      'Learn',
    ]);
    expect(view?.stages.map(s => s.rows.length)).toEqual([3, 2, 0, 2, 0, 1]);
  });

  it('words a read row with count, oldest age, threshold and stalled count', () => {
    const scout = pipelineOf(page)?.stages[1].rows[0];

    expect(scout).toMatchObject({
      label: 'Scout finds',
      stores: 'scout',
      count: '12',
      oldest: '16d',
      threshold: '1d',
      stalled: '11',
      unread: null,
      flagged: true,
    });
  });

  it('shows a row read as empty as 0, and a missing figure as a dash', () => {
    const spool = pipelineOf(page)?.stages[0].rows[0];

    expect(spool).toMatchObject({count: '0', oldest: NO_VALUE, threshold: '6h', stalled: '0'});
  });

  it('shows an unread row as dashes with its reason, never 0', () => {
    const unread = pipelineOf(page)?.stages[0].rows[1];

    expect(unread).toMatchObject({
      count: NO_VALUE,
      oldest: NO_VALUE,
      stalled: NO_VALUE,
      unread: 'unrouted: no unrouted check run recorded',
      flagged: false,
    });
    expect(unread?.threshold).toBe('2d');
  });

  it('gives an unread row with no reason a plain line, and ignores numbers it carries', () => {
    const view = pipelineOf({
      pipeline: [{id: 'ask:learn', type: 'ask', stage: 'learn', read: false, count: 4, stalled: 2}],
    });

    expect(view?.stages[5].rows[0]).toMatchObject({
      count: NO_VALUE,
      stalled: NO_VALUE,
      unread: 'Not read, no reason published',
    });
    expect(view?.stalled).toBe(0);
  });

  it('totals the stalled items and the unread rows', () => {
    const view = pipelineOf(page);

    expect(view?.stalled).toBe(3 + 11 + 146 + 2);
    expect(view?.unread).toBe(2);
  });

  it('skips a row with no id or a stage outside the six, and falls back on the id for the type', () => {
    const view = pipelineOf({
      pipeline: [
        {id: '', type: 'ask', stage: 'build'},
        {id: 'x:retire', type: 'x', stage: 'retire'},
        {id: 'widget:build', stage: 'build', read: true, count: 1},
      ],
    });

    expect(view?.stages[3].rows.map(r => r.label)).toEqual(['Widget']);
    expect(view?.stages.reduce((n, s) => n + s.rows.length, 0)).toBe(1);
  });

  it('is null when there is no list or it is empty', () => {
    expect(pipelineOf(null)).toBeNull();
    expect(pipelineOf({})).toBeNull();
    expect(pipelineOf({pipeline: []})).toBeNull();
    expect(pipelineOf({pipeline: null})).toBeNull();
  });
});

describe('durationText', () => {
  it('is compact at each scale', () => {
    expect(durationText(30)).toBe('<1m');
    expect(durationText(900)).toBe('15m');
    expect(durationText(7200)).toBe('2h');
    expect(durationText(172_800)).toBe('2d');
  });
});

describe('pipelineUnavailable', () => {
  it('says whether the status page or only the list is missing', () => {
    expect(pipelineUnavailable(null)).toContain('status page');
    expect(pipelineUnavailable({})).toContain('queue list');
  });
});
