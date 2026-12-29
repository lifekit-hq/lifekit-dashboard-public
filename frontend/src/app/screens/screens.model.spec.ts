import {
  imageUrl,
  isScreensPayload,
  metaLine,
  prRef,
  type ScreenChange,
  screenLabel,
  sinceText,
} from './screens.model';

const ITEM: ScreenChange = {
  id: 'ld-212',
  home_id: 'fm-vps',
  repo: 'lifekit-dashboard',
  pr: 212,
  title: 'Root every routed page on cmn-page',
  url: 'https://github.com/lifekit-hq/lifekit-dashboard/pull/212',
  ts: 1_000_000,
  screens: [
    {name: 'fleet-phone-light', status: 'changed', before: 'b.png', after: 'a.png'},
    {name: 'pace-desktop-dark', status: 'added', before: null, after: 'a2.png'},
  ],
};

describe('screens model', () => {
  it('names the pull request the way the captain says it', () => {
    expect(prRef(ITEM)).toBe('lifekit-dashboard#212');
  });

  it('builds an image address from the item and file, encoded', () => {
    expect(imageUrl('ld-212', 'before-fleet-phone-light.png')).toBe(
      '/api/fleet/screens/ld-212/before-fleet-phone-light.png'
    );
    expect(imageUrl('a/b', 'c d.png')).toBe('/api/fleet/screens/a%2Fb/c%20d.png');
  });

  it('spaces a baseline name', () => {
    expect(screenLabel('fleet-phone-light')).toBe('fleet phone light');
    expect(screenLabel('a__b')).toBe('a b');
  });

  it('says how long ago in minutes, hours and days, and nothing for the future', () => {
    expect(sinceText(1000, 1030)).toBe('1 min ago');
    expect(sinceText(1000, 1000 + 7 * 60)).toBe('7 min ago');
    expect(sinceText(1000, 1000 + 3 * 3600)).toBe('3 h ago');
    expect(sinceText(1000, 1000 + 2 * 86_400)).toBe('2 d ago');
    expect(sinceText(2000, 1000)).toBe('');
    expect(sinceText(Number.NaN, 1000)).toBe('');
  });

  it('writes a meta line with the home, the screen count and the age', () => {
    expect(metaLine(ITEM, 1_000_000 + 600)).toBe('vps · 2 screens · 10 min ago');
    expect(metaLine({...ITEM, screens: [ITEM.screens[0]], home_id: 'firstmate'}, 1_000_000)).toBe(
      'main · 1 screen · 1 min ago'
    );
  });

  it('says merged, with the time it merged, for a merged item', () => {
    expect(
      metaLine({...ITEM, state: 'merged', merged_epoch: 1_000_000 + 7200}, 1_000_000 + 7200 + 3600)
    ).toBe('vps · 2 screens · merged 1 h ago');
    expect(metaLine({...ITEM, state: 'merged', merged_epoch: null}, 1_000_000 + 600)).toBe(
      'vps · 2 screens · 10 min ago'
    );
  });

  it('accepts only a body with an items list and a status', () => {
    expect(isScreensPayload({schema: 'fleet-screens.v1', status: 'empty', items: []})).toBe(true);
    expect(isScreensPayload({status: 'ok'})).toBe(false);
    expect(isScreensPayload(null)).toBe(false);
    expect(isScreensPayload('x')).toBe(false);
  });
});
