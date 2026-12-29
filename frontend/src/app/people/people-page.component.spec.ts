import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {CmnDialogService, CmnPullRefreshService} from '@lifekit-hq/ui';
import {vi} from 'vitest';

import {InviteSheetComponent, type InviteSheetData} from './invite-sheet.component';
import {PeoplePageComponent} from './people-page.component';

const RIGHTS = {
  rights: [
    {id: 'finance-sentry', name: 'Finance Sentry', port: 4200},
    {id: 'backstage', name: 'Backstage', port: 7007},
  ],
};
const PEOPLE = {
  people: [
    {
      email: 'ana@example.com',
      name: 'Ana',
      roles: ['r'],
      rights: ['finance-sentry'],
      suspended: false,
      tailnet: 'member of group:fs',
      drift: ['not in the tailnet group'],
    },
    {
      email: 'bob@example.com',
      name: null,
      roles: [],
      rights: [],
      suspended: true,
      tailnet: null,
      drift: [],
    },
  ],
  tailnet_configured: true,
  tailnet_notes: [],
  drift: [],
};

describe('PeoplePageComponent', () => {
  let http: HttpTestingController;
  let view: ComponentFixture<PeoplePageComponent>;

  const root = (): HTMLElement => view.nativeElement as HTMLElement;
  const text = (): string => root().textContent ?? '';
  const button = (label: string, within: ParentNode = root()): HTMLButtonElement =>
    Array.from(within.querySelectorAll('button')).find(
      b => b.textContent?.trim() === label
    ) as HTMLButtonElement;

  async function show(
    rights: object | null = RIGHTS,
    people: object | null = PEOPLE
  ): Promise<void> {
    http.expectOne('/api/people/rights').flush(rights);
    http.expectOne('/api/people').flush(people);
    await view.whenStable();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    view = TestBed.createComponent(PeoplePageComponent);
  });

  afterEach(() => http.verify());

  it('says the service is not enabled, with the runbook, and nothing else', async () => {
    await show({status: 'not-enabled', problem: 'x'}, {status: 'not-enabled', problem: 'x'});
    expect(text()).toContain('People service not enabled');
    expect(text()).toContain('People serve');
    expect(root().querySelector('form')).toBeNull();
  });

  it('lists each person with rights, suspended, tailnet and drift markers', async () => {
    await show();
    const rows = Array.from(root().querySelectorAll('[data-testid=person]'));
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('ana@example.com');
    expect(rows[0].textContent).toContain('Finance Sentry');
    expect(rows[0].textContent).toContain('member of group:fs');
    expect(rows[0].textContent).toContain('not in the tailnet group');
    expect(rows[1].textContent).toContain('Suspended');
    expect(rows[1].textContent).toContain('No rights');
    // Nothing held, nothing to mail again.
    expect(button('Resend', rows[1]).disabled).toBe(true);
    expect(button('Resend', rows[0]).disabled).toBe(false);
  });

  it('opens the invite sheet from the Invite action, with the rights the service lists', async () => {
    const open = vi
      .spyOn(TestBed.inject(CmnDialogService), 'open')
      .mockReturnValue(undefined as never);
    await show();
    expect(root().querySelector('form')).toBeNull();

    button('Invite').click();

    expect(open).toHaveBeenCalledTimes(1);
    const [component, config] = open.mock.calls[0] as [
      unknown,
      {title: string; data: InviteSheetData},
    ];
    expect(component).toBe(InviteSheetComponent);
    expect(config.title).toBe('Invite');
    expect(config.data.rights.map(r => r.id)).toEqual(['finance-sentry', 'backstage']);
  });

  it('reads the list again once the sheet reports an invite', async () => {
    const open = vi
      .spyOn(TestBed.inject(CmnDialogService), 'open')
      .mockReturnValue(undefined as never);
    await show();
    button('Invite').click();
    const [, config] = open.mock.calls[0] as [unknown, {data: InviteSheetData}];

    config.data.invited();
    http.expectOne('/api/people').flush(PEOPLE);
    await view.whenStable();
  });

  it('leads an empty list with one next step, Invite someone, instead of a bare line', async () => {
    const open = vi
      .spyOn(TestBed.inject(CmnDialogService), 'open')
      .mockReturnValue(undefined as never);
    await show(RIGHTS, {...PEOPLE, people: []});

    expect(text()).toContain('Nobody here yet');
    // One Invite control on screen: the empty state's, not a second one in the header.
    expect(button('Invite')).toBeUndefined();
    button('Invite someone').click();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('resends with the rights the person holds and shows the output under them', async () => {
    await show();
    const row = root().querySelector('[data-testid=person]') as HTMLElement;
    button('Resend', row).click();
    const req = http.expectOne('/api/people/resend');
    expect(req.request.body).toEqual({email: 'ana@example.com', rights: ['finance-sentry']});
    req.flush({ok: true, email: 'ana@example.com', output: ['mailed ana']});
    await view.whenStable();

    expect(row.querySelector('[data-testid=resend-result]')?.textContent).toContain('mailed ana');
  });

  it('retries after a failed load', async () => {
    http.expectOne('/api/people/rights').flush('', {status: 500, statusText: 'Error'});
    http.expectOne('/api/people').flush('', {status: 500, statusText: 'Error'});
    await view.whenStable();
    expect(text()).toContain('unavailable');

    button('Retry').click();
    await show();
    expect(root().querySelectorAll('[data-testid=person]')).toHaveLength(2);
  });

  describe('pull to refresh', () => {
    const pull = (): void => void TestBed.inject(CmnPullRefreshService).refresh();

    it('keeps the list on screen while it reads again and takes the new one', async () => {
      await show();
      pull();
      view.detectChanges();
      expect(root().querySelectorAll('[data-testid=person]')).toHaveLength(2);
      expect(text()).not.toContain('Loading people');

      http.expectOne('/api/people/rights').flush(RIGHTS);
      http.expectOne('/api/people').flush({...PEOPLE, people: [PEOPLE.people[0]]});
      await view.whenStable();
      expect(root().querySelectorAll('[data-testid=person]')).toHaveLength(1);
    });

    it('keeps the last list and shows no error of its own when the read fails', async () => {
      await show();
      pull();
      http.expectOne('/api/people/rights').flush('', {status: 500, statusText: 'Error'});
      http.expectOne('/api/people').flush('', {status: 500, statusText: 'Error'});
      await view.whenStable();

      expect(root().querySelectorAll('[data-testid=person]')).toHaveLength(2);
      expect(text()).not.toContain('unavailable');
    });

    it('drops the read it replaces, so an older reply cannot land over a newer one', async () => {
      view.detectChanges();
      const first = [http.expectOne('/api/people/rights'), http.expectOne('/api/people')];
      pull();
      expect(first.every(req => req.cancelled)).toBe(true);

      http.expectOne('/api/people/rights').flush(RIGHTS);
      http.expectOne('/api/people').flush(PEOPLE);
      await view.whenStable();
      expect(root().querySelectorAll('[data-testid=person]')).toHaveLength(2);
    });
  });
});
