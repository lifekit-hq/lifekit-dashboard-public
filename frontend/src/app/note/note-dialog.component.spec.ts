import {DialogRef} from '@angular/cdk/dialog';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideZonelessChangeDetection} from '@angular/core';
import {type ComponentFixture, TestBed} from '@angular/core/testing';
import {vi} from 'vitest';

import {NoteDialogComponent} from './note-dialog.component';

describe('NoteDialogComponent', () => {
  let http: HttpTestingController;
  let view: ComponentFixture<NoteDialogComponent>;
  const close = vi.fn();

  const root = (): HTMLElement => view.nativeElement as HTMLElement;
  const textarea = (): HTMLTextAreaElement =>
    root().querySelector('textarea') as HTMLTextAreaElement;
  const button = (label: string): HTMLButtonElement =>
    Array.from(root().querySelectorAll('button')).find(
      b => b.textContent?.trim() === label
    ) as HTMLButtonElement;
  const receipt = (): string | undefined =>
    root().querySelector('[role=status]')?.textContent?.trim();

  async function type(text: string): Promise<void> {
    // ngModel writes its first value a tick after the first render; type after it, as a person does.
    await view.whenStable();
    textarea().value = text;
    textarea().dispatchEvent(new Event('input'));
    await view.whenStable();
  }

  async function send(label: string, body: object, status = 200): Promise<void> {
    button(label).click();
    http.expectOne('/api/relay/note').flush(body, {status, statusText: String(status)});
    await view.whenStable();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        {provide: DialogRef, useValue: {close}},
      ],
    });
    http = TestBed.inject(HttpTestingController);
    view = TestBed.createComponent(NoteDialogComponent);
  });

  it('keeps both buttons disabled until there is text', async () => {
    await view.whenStable();
    expect(button('Task').disabled).toBe(true);
    expect(button('Proposal').disabled).toBe(true);

    await type('  ');
    expect(button('Task').disabled).toBe(true);

    await type('do it');
    expect(button('Task').disabled).toBe(false);
  });

  it.each([
    ['Task', 'task'],
    ['Proposal', 'proposal'],
  ])('the %s button posts kind %s and shows the saved receipt', async (label, kind) => {
    await type('rotate the keys');
    button(label).click();
    const req = http.expectOne('/api/relay/note');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({kind, text: 'rotate the keys'});
    req.flush({status: 'saved', id: 'n1', outcome: 'created'});
    await view.whenStable();

    expect(receipt()).toBe('Saved as note n1.');
    expect(textarea().value).toBe('');
  });

  it('says so when the note was a replay', async () => {
    await type('again');
    await send('Task', {status: 'saved', id: 'n1', outcome: 'replay'});

    expect(receipt()).toBe('Already saved today as note n1; not sent twice.');
  });

  // Intent: the relay's exit 75 (inbox closed, off, busy or unconfirmed) reads as "try again
  // later"; the body is the backend's own answer for it (RelayTests owns that mapping).
  it('says to try again later when the inbox did not take the note, and keeps the text', async () => {
    await type('Check why the nightly backup ran twice');
    await send(
      'Task',
      {status: 'try-later', problem: 'the inbox did not take the note right now; try again later'},
      503
    );

    expect(receipt()).toBe('the inbox did not take the note right now; try again later');
    expect(root().querySelector('textarea')?.value).toBe('Check why the nightly backup ran twice');
  });

  it('shows the relay-not-configured error and keeps the text', async () => {
    await type('keep me');
    await send('Proposal', {status: 'not-configured', problem: 'relay not configured'}, 503);

    expect(receipt()).toBe('relay not configured');
    expect(textarea().value).toBe('keep me');
  });

  it('falls back to the HTTP status when the error has no problem', async () => {
    await type('x');
    await send('Task', {}, 500);

    expect(receipt()).toBe('Not saved (HTTP 500).');
  });

  it('shows an error when the dashboard cannot be reached', async () => {
    await type('x');
    button('Task').click();
    http.expectOne('/api/relay/note').error(new ProgressEvent('error'));
    await view.whenStable();

    expect(receipt()).toBe('Not saved: the dashboard is unreachable.');
  });

  it('closes the dialog from Close', async () => {
    await view.whenStable();
    button('Close').click();

    expect(close).toHaveBeenCalled();
  });
});
