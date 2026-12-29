import {provideZonelessChangeDetection} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';

import {type AskView} from '../fleet/fleet.model';
import {AskRowComponent} from './ask-row.component';

const ASK: AskView = {
  id: 'export-format',
  key: 'fm-vps/export-format',
  homeId: 'fm-vps',
  home: 'vps',
  title: 'Pick the export format',
  project: 'finance-sentry',
  meta: 'vps · finance-sentry',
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
  boardUrl: null,
  link: null,
  ageDays: 2,
};

describe('AskRowComponent', () => {
  let view: ComponentFixture<AskRowComponent>;
  const root = (): HTMLElement => view.nativeElement as HTMLElement;

  async function mount(ask: AskView): Promise<void> {
    view = TestBed.createComponent(AskRowComponent);
    view.componentRef.setInput('ask', ask);
    await view.whenStable();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideRouter([])],
    });
  });

  it('is one link to the call page: the verb, the question and how long it has waited', async () => {
    await mount(ASK);

    const link = root().querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/decisions/fm-vps/export-format');
    expect(root().querySelectorAll('a')).toHaveLength(1);
    expect(root().querySelector('[data-testid=ask-verb]')?.textContent?.trim()).toBe('Review');
    expect(link.textContent).toContain('Which export format should the ledger use?');
    expect(link.textContent).toContain('vps · finance-sentry');
    expect(root().querySelector('[data-testid=ask-waited]')?.textContent?.trim()).toBe('2 days');
    // The row answers nothing: no options, no field, no Send answer.
    expect(root().querySelector('button, textarea, cmn-selectable-card')).toBeNull();
  });

  it('shows the label, never the raw question with its address', async () => {
    await mount({
      ...ASK,
      question: 'Which store? Report data/scout/report.md, issue https://example.com/issues/1',
      label: 'Which store? Report, issue',
    });

    const text = root().querySelector('a')?.textContent ?? '';
    expect(text).toContain('Which store? Report, issue');
    expect(text).not.toContain('https://');
    expect(text).not.toContain('report.md');
  });

  it('addresses a legacy call without a home by its id alone', async () => {
    await mount({...ASK, homeId: null, home: null});

    expect(root().querySelector('a')?.getAttribute('href')).toBe('/decisions/export-format');
  });

  it('says Emergency for an emergency and Review for any other call, with or without options', async () => {
    await mount({...ASK, emergency: true});
    expect(root().querySelector('[data-testid=ask-verb]')?.textContent?.trim()).toBe('Emergency');

    await mount({...ASK, options: [], owed: true});
    expect(root().querySelector('[data-testid=ask-verb]')?.textContent?.trim()).toBe('Review');

    await mount(ASK);
    expect(root().querySelector('[data-testid=ask-verb]')?.textContent?.trim()).toBe('Review');
  });

  it('shows no value for a call whose age is unknown, never an invented one', async () => {
    await mount({...ASK, ageDays: null});

    expect(root().querySelector('[data-testid=ask-waited]')).toBeNull();
  });
});
