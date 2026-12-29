import {provideZonelessChangeDetection} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';

import {type AskView} from '../fleet/fleet.model';
import {AskCardComponent} from './ask-card.component';

const ASK: AskView = {
  id: 'export-format',
  key: '/export-format',
  homeId: null,
  home: null,
  title: 'Pick the export format',
  project: 'finance-sentry',
  meta: 'finance-sentry',
  question: 'Which export format should the ledger use?',
  label: 'Which export format should the ledger use?',
  options: [
    {label: 'JSON', recommended: true},
    {label: 'CSV', recommended: false},
  ],
  reason: null,
  detail: null,
  emergency: false,
  owed: false,
  boardUrl: 'http://board.example/s/1',
  link: null,
  ageDays: 2,
};

describe('AskCardComponent', () => {
  let view: ComponentFixture<AskCardComponent>;

  const root = (): HTMLElement => view.nativeElement as HTMLElement;
  const options = (): HTMLElement[] =>
    Array.from(root().querySelectorAll('[data-testid="ask-options"] li'));
  const elsewhere = (): string =>
    root().querySelector('[data-testid="answer-elsewhere"]')?.textContent?.replace(/\s+/g, ' ') ??
    '';

  async function mount(ask: AskView): Promise<void> {
    view = TestBed.createComponent(AskCardComponent);
    view.componentRef.setInput('ask', ask);
    await view.whenStable();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({providers: [provideZonelessChangeDetection()]});
  });

  it('shows the question, marks the recommended option and links the board', async () => {
    await mount(ASK);

    expect(root().textContent).toContain('Which export format should the ledger use?');
    expect(options().map(o => o.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'JSONRecommended',
      'CSV',
    ]);
    expect(root().querySelector('[data-testid="open-board"]')?.textContent).toContain('Open board');
  });

  describe('the board button', () => {
    const board = (): HTMLElement | null => root().querySelector('[data-testid="open-board"]');

    it('sits above the options, carries the full address as its title and opens it safely', async () => {
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      await mount(ASK);

      const button = board();
      expect(button?.getAttribute('title')).toBe('http://board.example/s/1');
      const group = root().querySelector('[data-testid="ask-options"]') as HTMLElement;
      expect(
        (button?.compareDocumentPosition(group) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(button?.querySelector('button')?.className).toContain(
        'border-cmn-btn-secondary-border'
      );

      (button?.querySelector('button') as HTMLButtonElement).click();
      expect(open).toHaveBeenCalledWith(
        'http://board.example/s/1',
        '_blank',
        'noopener,noreferrer'
      );
      open.mockRestore();
    });

    it('is absent when the call carries no address', async () => {
      await mount({...ASK, boardUrl: null});
      expect(board()).toBeNull();
    });
  });

  it('shows an address in the call text whole and as a link, never cut', async () => {
    const address = 'https://dashboard-host.example.ts.net:4387/session/0123456789abcdef';
    await mount({
      ...ASK,
      question: `Pick the vibes on the board ${address}, then answer.`,
      reason: `Also see ${address}.`,
    });

    const links = Array.from(root().querySelectorAll('a'));
    expect(links.map(a => a.getAttribute('href'))).toEqual([address, address]);
    expect(links.map(a => a.textContent)).toEqual([address, address]);
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
    expect(links[0].getAttribute('target')).toBe('_blank');
    expect(root().textContent).toContain(`${address}, then answer.`);
  });

  describe('the call in full', () => {
    const detail = (): HTMLElement | null => root().querySelector('[data-testid="ask-detail"]');
    const BUNDLE = '1. Rename the repo (rec: yes)\n2. Drop the old cron (rec: no)';

    it('shows ask.detail above the options with its line breaks kept', async () => {
      await mount({...ASK, detail: BUNDLE});

      const box = detail() as HTMLElement;
      expect(box.textContent).toBe(BUNDLE);
      expect(box.querySelector('lkd-linked-text')?.className).toContain('whitespace-pre-wrap');
      const group = root().querySelector('[data-testid="ask-options"]') as HTMLElement;
      expect(box.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('keeps a long detail in its own scrolling box, reachable by keyboard', async () => {
      const long = Array.from({length: 60}, (_, i) => `${i + 1}. Item ${i + 1} (rec: yes)`).join(
        '\n'
      );
      await mount({...ASK, detail: long});

      const box = detail() as HTMLElement;
      expect(box.textContent).toBe(long);
      expect(box.className).toContain('max-h-[40vh]');
      expect(box.className).toContain('overflow-y-auto');
      expect(box.getAttribute('tabindex')).toBe('0');
      expect(box.getAttribute('role')).toBe('region');
    });

    it('is absent without a detail, leaving the card as before', async () => {
      await mount(ASK);
      expect(detail()).toBeNull();
      expect(root().querySelector('[data-testid="ask-link"]')).toBeNull();
    });
  });

  it('shows ask.link as a link that opens in a new tab', async () => {
    const link = 'https://dashboard-host.example.ts.net:4387/session/ab';
    await mount({...ASK, link});

    const anchor = root().querySelector('[data-testid="ask-link"] a') as HTMLAnchorElement;
    expect(anchor.getAttribute('href')).toBe(link);
    expect(anchor.textContent).toBe(link);
    expect(anchor.getAttribute('target')).toBe('_blank');
    expect(anchor.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('shows a call with no address as before', async () => {
    await mount({...ASK, boardUrl: null});
    expect(root().querySelector('a')).toBeNull();
  });

  // Intent: the page's answer relay is retired; a call is read here and answered elsewhere.
  describe('answering', () => {
    it.each([
      ['a call with options', ASK],
      ['a call with no options', {...ASK, options: [], owed: true}],
    ])('offers nothing to pick, type or send for %s', async (_name, ask) => {
      await mount(ask);

      expect(root().querySelectorAll('textarea, input, cmn-selectable-card')).toHaveLength(0);
      expect(Array.from(root().querySelectorAll('button')).map(b => b.textContent?.trim())).toEqual(
        ['Open board']
      );
    });

    it('says to answer on the board when the call has one', async () => {
      await mount(ASK);
      expect(elsewhere()).toContain(
        'This page does not send answers, so answer this call on its board.'
      );
    });

    it('says to answer where the call was asked when it has no board', async () => {
      await mount({...ASK, boardUrl: null});
      expect(elsewhere()).toContain(
        'This page does not send answers, so answer this call where it was asked.'
      );
    });
  });

  it('shows the reason, the age and an emergency tag under the question', async () => {
    await mount({...ASK, reason: 'Waiting on the upstream pause', emergency: true, ageDays: 3});

    const text = root().textContent ?? '';
    expect(root().querySelector('[data-testid="ask-reason"]')?.textContent).toContain(
      'Waiting on the upstream pause'
    );
    expect(root().querySelector('[data-testid="ask-age"]')?.textContent).toContain('3 days');
    expect(text).toContain('Emergency');
  });

  it('marks a call with no options as one that needs words', async () => {
    await mount({...ASK, options: [], owed: true});
    expect(root().textContent).toContain('Needs your words');
  });
});
