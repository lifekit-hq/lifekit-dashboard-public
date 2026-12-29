import {DialogRef} from '@angular/cdk/dialog';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {CMN_DIALOG_DATA} from '@lifekit-hq/ui';
import {vi} from 'vitest';

import {InviteSheetComponent, type InviteSheetData} from './invite-sheet.component';

const RIGHTS = [
  {id: 'finance-sentry', name: 'Finance Sentry', port: 4200},
  {id: 'backstage', name: 'Backstage', port: 7007},
];

describe('InviteSheetComponent', () => {
  let http: HttpTestingController;
  let view: ComponentFixture<InviteSheetComponent>;
  const close = vi.fn();
  const invited = vi.fn();

  const root = (): HTMLElement => view.nativeElement as HTMLElement;
  const button = (label: string, within: ParentNode = root()): HTMLButtonElement =>
    Array.from(within.querySelectorAll('button')).find(
      b => b.textContent?.trim() === label
    ) as HTMLButtonElement;

  async function fill(email: string): Promise<void> {
    const input = root().querySelector('input[type=email]') as HTMLInputElement;
    input.value = email;
    input.dispatchEvent(new Event('input'));
    await view.whenStable();
  }

  async function pickRight(name: string): Promise<void> {
    (root().querySelector(`[role=checkbox][aria-label="${name}"]`) as HTMLElement).click();
    await view.whenStable();
  }

  beforeEach(async () => {
    close.mockClear();
    invited.mockClear();
    const data: InviteSheetData = {rights: RIGHTS, invited};
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        {provide: DialogRef, useValue: {close}},
        {provide: CMN_DIALOG_DATA, useValue: data},
      ],
    });
    http = TestBed.inject(HttpTestingController);
    view = TestBed.createComponent(InviteSheetComponent);
    await view.whenStable();
  });

  afterEach(() => http.verify());

  it('matches the keyboard to each field: email, then a url with a send key', () => {
    const [email, link] = Array.from(root().querySelectorAll('input'));

    expect(email.getAttribute('type')).toBe('email');
    expect(email.getAttribute('inputmode')).toBe('email');
    expect(email.getAttribute('enterkeyhint')).toBe('next');
    expect(link.getAttribute('inputmode')).toBe('url');
    expect(link.getAttribute('enterkeyhint')).toBe('send');
  });

  it('keeps Invite off until there is an email and a right', async () => {
    expect(button('Invite').disabled).toBe(true);
    await fill('new@example.com');
    expect(button('Invite').disabled).toBe(true);
    await pickRight('Backstage');
    expect(button('Invite').disabled).toBe(false);
    await fill('not-an-email');
    expect(button('Invite').disabled).toBe(true);
  });

  it('still tells the list to read again when the sheet closes mid-request', async () => {
    await fill('new@example.com');
    await pickRight('Backstage');
    button('Invite').click();
    const req = http.expectOne('/api/people/invite');

    view.destroy();
    req.flush({ok: true, email: 'new@example.com', output: []});

    expect(invited).toHaveBeenCalledTimes(1);
  });

  it('invites with the chosen rights and shows the draft with a copy button', async () => {
    const write = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {value: {writeText: write}, configurable: true});
    await fill('new@example.com');
    await pickRight('Backstage');
    button('Invite').click();

    const req = http.expectOne('/api/people/invite');
    expect(req.request.body).toEqual({email: 'new@example.com', rights: ['backstage']});
    req.flush({ok: true, email: 'new@example.com', output: ['created user', 'Subject: Welcome']});
    await view.whenStable();

    // The list behind the sheet is told to read again.
    expect(invited).toHaveBeenCalledTimes(1);
    const result = root().querySelector('[data-testid=invite-result]') as HTMLElement;
    expect(result.textContent).toContain('Subject: Welcome');
    button('Copy', result).click();
    expect(write).toHaveBeenCalledWith('created user\nSubject: Welcome');
    await view.whenStable();
    expect(button('Copied', result)).toBeTruthy();
  });

  it('sends the email and the pasted link when asked', async () => {
    await fill('new@example.com');
    await pickRight('Finance Sentry');
    (root().querySelector('[role=switch]') as HTMLElement).click();
    const link = root().querySelectorAll('input')[root().querySelectorAll('input').length - 1];
    link.value = 'https://login.tailscale.com/uinv/abc';
    link.dispatchEvent(new Event('input'));
    await view.whenStable();
    button('Invite and send').click();

    const req = http.expectOne('/api/people/invite');
    expect(req.request.body).toEqual({
      email: 'new@example.com',
      rights: ['finance-sentry'],
      send: true,
      invite_url: 'https://login.tailscale.com/uinv/abc',
    });
    req.flush({ok: true, output: ['mailed']});
    await view.whenStable();
  });

  it("shows the service's refusal and what completed, keeps what was typed and does not reload", async () => {
    await fill('new@example.com');
    await pickRight('Backstage');
    button('Invite').click();
    http.expectOne('/api/people/invite').flush(
      {
        ok: false,
        error: {code: 'failed', message: 'Tailscale refused', output: ['user created']},
      },
      {status: 502, statusText: 'Bad Gateway'}
    );
    await view.whenStable();

    const result = root().querySelector('[data-testid=invite-result]') as HTMLElement;
    expect(result.textContent).toContain('Tailscale refused');
    expect(result.textContent).toContain('user created');
    expect((root().querySelector('input[type=email]') as HTMLInputElement).value).toBe(
      'new@example.com'
    );
    expect(invited).not.toHaveBeenCalled();
  });

  it('closes the sheet from Close', () => {
    button('Close').click();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
