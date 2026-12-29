import {
  groupTaken,
  isTakenPayload,
  metaLine,
  outcomeText,
  ruleName,
  ruleText,
  staleText,
  type TakenAction,
} from './taken.model';

const NOW = 1_800_000_000;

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

describe('taken model', () => {
  it('recognises the feed shape and nothing else', () => {
    expect(isTakenPayload({schema: 'x', status: 'ok', generated_epoch: 1, items: []})).toBe(true);
    expect(isTakenPayload({status: 'ok'})).toBe(false);
    expect(isTakenPayload({items: []})).toBe(false);
    expect(isTakenPayload(null)).toBe(false);
    expect(isTakenPayload('x')).toBe(false);
  });

  it('reads a row’s facts in one line, leaving out what is missing', () => {
    expect(metaLine(action(), NOW)).toBe('merged · P8 · vps · 10 min ago');
    expect(metaLine(action({home_id: null, ts: NOW + 60}), NOW)).toBe('merged · P8');
    expect(metaLine(action({ts: NOW - 3 * 86_400}), NOW)).toContain('3 d ago');
  });

  it('calls the feed stale only past the publisher’s rhythm', () => {
    expect(staleText(NOW - 600, NOW)).toBeNull();
    expect(staleText(null, NOW)).toBeNull();
    expect(staleText(NOW - 3600, NOW)).toBe('Last updated 1 h ago; this list may be out of date.');
  });

  it('shows the rule by its short name and the outcome in plain words', () => {
    expect(ruleName('agent-behavior.md#P16')).toBe('P16');
    expect(ruleName('agent-behavior.md#P16.1')).toBe('P16.1');
    expect(ruleName('fleet-decisions.md#Tier 2')).toBe('Tier 2');
    expect(ruleName('self-answered')).toBe('self-answered');
    expect(outcomeText('blocked')).toBe('message held back');
    expect(outcomeText('merged')).toBe('merged');
    const blocked = action({outcome: 'blocked', ruling: 'agent-behavior.md#P16'});
    expect(metaLine(blocked, NOW)).toBe('message held back · P16 · vps · 10 min ago');
  });

  it('names a rule that is only a file by the file’s name, never its path', () => {
    expect(ruleName('system/decision-matrix.md')).toBe('decision-matrix');
    expect(ruleName('/srv/fleet/data/cycle3-mechanism-issues.md')).toBe('cycle3-mechanism-issues');
    expect(ruleName('system/decision-matrix.md#M4; intake reports/links/link-638751a…')).toBe('M4');
    expect(ruleName('agent-behavior.md#')).toBe('agent-behavior');
    expect(ruleName('P16.1')).toBe('P16.1');
    expect(ruleName('lifekit-hq/lifekit-stack#804 Q2')).toBe('lifekit-hq/lifekit-stack#804 Q2');
    expect(ruleName('T1 q0019-migrate-install 2026-12-03')).toBe(
      'T1 q0019-migrate-install 2026-12-03'
    );
  });

  it('puts every internal outcome word in plain words', () => {
    expect(outcomeText('thread-ask')).toBe('asked in the thread');
    expect(outcomeText('self-answered')).toBe('answered itself');
    expect(outcomeText('denied-channel')).toBe('channel refused');
    expect(outcomeText('refused-ruled')).toBe('refused under the rule');
    expect(outcomeText('refused-repeat')).toBe('repeat refused');
    expect(outcomeText('file-failed')).toBe('filing failed');
    expect(outcomeText('taken')).toBe('done');
    expect(outcomeText('self')).toBe('decided itself');
  });

  it('leaves out a rule that only repeats the outcome', () => {
    const own = action({outcome: 'self-answered', ruling: 'self-answered', home_id: null});
    expect(ruleText(own)).toBe('');
    expect(metaLine(own, NOW)).toBe('answered itself · 10 min ago');
    expect(ruleText(action({outcome: 'self-answered', ruling: 'Q2'}))).toBe('Q2');
  });

  it('folds one rule and outcome on one day into one group, and leaves the rest alone', () => {
    const held = (n: number, over: Partial<TakenAction> = {}): TakenAction =>
      action({
        id: `p16-${n}`,
        ts: NOW - n * 60,
        outcome: 'blocked',
        ruling: 'agent-behavior.md#P16',
        ...over,
      });
    const groups = groupTaken([
      held(1),
      action({id: 'p16-merge'}),
      held(2),
      held(3, {ruling: 'P16'}),
      held(4, {ts: NOW - 3 * 86_400}),
    ]);
    expect(groups.map(g => g.items.map(i => i.id))).toEqual([
      ['p16-1', 'p16-2', 'p16-3'],
      ['p16-merge'],
      ['p16-4'],
    ]);
  });
});
